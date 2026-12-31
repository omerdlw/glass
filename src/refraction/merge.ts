import { refracts } from "./filter.js";
import type { Material } from "./material.js";
import {
  drawMergeMap,
  mergeCurves,
  type MergeFrame,
  mergeStrength,
} from "./merge-map.js";
import { mergeFilter } from "./merge-filter.js";
import {
  type MergeBlob,
  mergePath,
  type MergePoint,
  traceMerge,
} from "./merge-shape.js";
import { rgbPngDataUrl } from "./png.js";

export type MergeOptions = {
  material: Material;
  /** The strongest `bend` a blob will ask for. */
  bend?: number;
  vars: { glint: string; lens: string; tint: string; tone: string };
  /** Runs with every new shape, in the frame it is shown. */
  onShow?(
    loops: readonly MergePoint[][],
    blobs: readonly MergeBlob[],
    frame: MergeFrame,
  ): void;
};

const ROOM = 4;
const STEP = 32;

function frameOf(blobs: readonly MergeBlob[]): MergeFrame {
  const room = ROOM + Math.max(...blobs.map(({ reach }) => reach)) / 4;
  const down = (value: number) => Math.floor((value - room) / STEP) * STEP;
  const up = (value: number) => Math.ceil((value + room) / STEP) * STEP;
  const left = down(Math.min(...blobs.map(({ x }) => x)));
  const top = down(Math.min(...blobs.map(({ y }) => y)));
  return {
    height: up(Math.max(...blobs.map((blob) => blob.y + blob.height))) - top,
    left,
    top,
    width: up(Math.max(...blobs.map((blob) => blob.x + blob.width))) - left,
  };
}

// The filter cuts the glass to this shape. A `clip-path` on an element with a
// backdrop filter would do, but its soft edge changes from repaint to repaint.
const shapeUrl = (loops: readonly MergePoint[][], frame: MergeFrame) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="${frame.left} ${frame.top} ${frame.width} ${frame.height}"><path d="${mergePath(loops)}"/></svg>`,
  )}`;

const signature = (blobs: readonly MergeBlob[]) =>
  blobs
    .map((blob) =>
      [blob.x, blob.y, blob.width, blob.height, blob.radius, blob.reach]
        .map((value) => value.toFixed(2))
        .concat(String(blob.bend ?? 1))
        .join(),
    )
    .join(";");

const LEAP = 64;
const PAUSE = 100;
const FRAME = 1000 / 60;

const frameTime = () =>
  Number(document.timeline?.currentTime ?? performance.now());

// A new shape is on screen one frame after it was measured, so it is drawn
// where the surfaces are about to be. Still surfaces stay exactly in place.
function ahead(
  blobs: readonly MergeBlob[],
  before: readonly MergeBlob[] | null,
  share: number,
): readonly MergeBlob[] {
  if (before?.length !== blobs.length) return blobs;
  return blobs.map((blob, index) => {
    const last = before[index]!;
    const next = {
      height: blob.height + (blob.height - last.height) * share,
      width: blob.width + (blob.width - last.width) * share,
      x: blob.x + (blob.x - last.x) * share,
      y: blob.y + (blob.y - last.y) * share,
    };
    const leaps =
      Math.max(
        Math.abs(next.x - blob.x),
        Math.abs(next.y - blob.y),
        Math.abs(next.width - blob.width),
        Math.abs(next.height - blob.height),
      ) > LEAP;
    return leaps || next.width < 1 || next.height < 1
      ? blob
      : { ...blob, ...next };
  });
}

/**
 * One lens for several surfaces. `show` takes where they are now and draws them
 * as a single piece of glass on `layer`, an element behind them that is fixed
 * over the whole viewport and carries the material's CSS. It never moves or
 * resizes: the browser would round its edges to new pixels and still glass
 * would flicker. Outline, refraction and edge light change together, in one
 * frame. Without refraction only the outline changes.
 *
 * Made for clear materials: `frost`, `magnify` and `absorb` are not drawn.
 */
export function mountMerge(layer: HTMLElement, options: MergeOptions) {
  const { material, vars } = options;
  const strongest = mergeStrength(material, options.bend ?? 1);
  const lens = refracts() ? mergeFilter(material, strongest, vars) : null;
  const curves = lens ? mergeCurves(material) : null;
  let shown = "";
  let before: readonly MergeBlob[] | null = null;
  let measured = 0;
  let pace = FRAME;
  let waiting: readonly MergeBlob[] | null = null;
  let busy = false;
  let closed = false;
  // Keeps the decoded pictures alive for as long as the filter shows them.
  let pictures: HTMLImageElement[] = [];
  if (lens) layer.style.backgroundColor = "transparent";

  function put(
    blobs: readonly MergeBlob[],
    loops: readonly MergePoint[][],
    frame: MergeFrame,
  ) {
    if (lens) {
      const first = !lens.ready;
      lens.show(pictures[0]!.src, pictures[1]!.src, frame);
      const right = window.innerWidth - frame.left - frame.width;
      const bottom = window.innerHeight - frame.top - frame.height;
      layer.style.clipPath = `inset(${[frame.top, right, bottom, frame.left]
        .map((side) => `${Math.max(side, 0)}px`)
        .join(" ")})`;
      if (first)
        layer.style.setProperty(vars.lens, `var(${vars.tone}) url(#${lens.id})`);
    } else {
      layer.style.clipPath = `path("${mergePath(loops)}")`;
    }
    options.onShow?.(loops, blobs, frame);
  }

  async function run() {
    busy = true;
    while (waiting && !closed) {
      const blobs = waiting;
      waiting = null;
      const frame = frameOf(blobs);
      const loops = traceMerge(blobs);
      if (curves) {
        const rows = drawMergeMap(blobs, frame, material, curves, strongest);
        const next = [
          rgbPngDataUrl(frame.width, frame.height, rows),
          shapeUrl(loops, frame),
        ].map((url) => {
          const image = new Image();
          image.src = url;
          return image;
        });
        await Promise.all(next.map((image) => image.decode().catch(() => {})));
        if (closed) return;
        pictures = next;
      }
      put(blobs, loops, frame);
    }
    busy = false;
  }

  return {
    /**
     * Call it every frame while things move, with the surfaces in the same
     * order. Returns whether the shape changed since the last call.
     */
    show(blobs: readonly MergeBlob[]): boolean {
      if (closed || !blobs.length) return false;
      const now = frameTime();
      const passed = now - measured;
      measured = now;
      // After a dropped frame the surfaces have moved twice as far; the next
      // frame will most likely be a normal one again.
      if (passed > 0 && passed < PAUSE)
        pace = passed < pace ? passed : pace + (passed - pace) * 0.1;
      const next = ahead(blobs, before, passed > pace ? pace / passed : 1);
      before = blobs;
      const key = signature(next);
      if (key === shown) return false;
      shown = key;
      waiting = next;
      if (!busy) void run();
      return true;
    },
    close() {
      closed = true;
      waiting = null;
      pictures = [];
      lens?.close();
      layer.style.removeProperty(vars.lens);
      layer.style.removeProperty("background-color");
      layer.style.removeProperty("clip-path");
    },
  };
}
