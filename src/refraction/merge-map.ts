import { edgeCurves, ign, r1, shiftAt } from "./maps.js";
import { bezelExact, LIGHT, type Material, profileOf } from "./material.js";
import {
  byReach,
  createSample,
  type MergeBlob,
  pickNear,
  sampleMerge,
} from "./merge-shape.js";

export type MergeFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const STEPS = 512;
const TILE = 12;
const SPAN = (TILE * Math.SQRT2) / 2;
const FLAT = 128;

type Curves = { shift: Float64Array; rim: Float64Array; ambient: Float64Array };

/** The pull and edge light of one material by depth, ready to look up. */
export function mergeCurves(material: Material): Curves {
  const profile = profileOf(material);
  const shift = new Float64Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) shift[i] = shiftAt(profile, i / STEPS);
  return { shift, ...edgeCurves(profile, STEPS) };
}

/** The most any merged surface of this material can pull, in rims × bend. */
export const mergeStrength = (material: Material, bend: number) =>
  Math.max(material.bezel.max, material.bezel.grow?.max ?? 0) * bend;

// Tied to the page, not to the frame: the frame grows and shrinks while things
// move, and noise that moved with it would make still edges shimmer. Straight
// edges get one value along their whole length, so lines under them stay lines.
function ditherAt(x: number, y: number, nx: number, ny: number) {
  if (Math.abs(nx) < 1e-3) return r1(y);
  if (Math.abs(ny) < 1e-3) return r1(x);
  return ign(x, y);
}

/**
 * Fills `rows` (PNG scanlines, 8-bit RGB with a leading filter byte) with the
 * displacement (red, green) and edge light (blue) of the joined blobs.
 */
export function drawMergeMap(
  blobs: readonly MergeBlob[],
  frame: MergeFrame,
  material: Material,
  curves: Curves,
  strongest: number,
): Uint8Array {
  const { height, left, top, width } = frame;
  const stride = width * 3 + 1;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const from = y * stride + 1;
    for (let at = from; at < from + width * 3; at += 3) {
      rows[at] = FLAT;
      rows[at + 1] = FLAT;
    }
  }
  if (!blobs.length) return rows;
  const sorted = byReach(blobs);
  const sample = createSample(sorted.length);
  const light = material.light ?? LIGHT;
  const turn = (light.angle * Math.PI) / 180;
  const lx = Math.sin(turn);
  const ly = -Math.cos(turn);
  const looks = sorted.map((blob) => {
    const bezel = bezelExact(material, blob.width, blob.height);
    return { bezel, pull: (bezel * (blob.bend ?? 1)) / strongest };
  });
  const widest = Math.max(...looks.map(({ bezel }) => bezel));
  for (let tileY = 0; tileY < height; tileY += TILE) {
    for (let tileX = 0; tileX < width; tileX += TILE) {
      const middleX = left + tileX + TILE / 2;
      const middleY = top + tileY + TILE / 2;
      const picked = pickNear(sorted, middleX, middleY, SPAN);
      sampleMerge(sorted, picked, middleX, middleY, sample);
      if (sample.distance > SPAN + 1 || sample.distance < -widest - SPAN)
        continue;
      const lastY = Math.min(tileY + TILE, height);
      const lastX = Math.min(tileX + TILE, width);
      for (let y = tileY; y < lastY; y++) {
        for (let x = tileX; x < lastX; x++) {
          sampleMerge(sorted, picked, left + x + 0.5, top + y + 0.5, sample);
          const depth = -sample.distance;
          if (depth <= -1 || depth >= widest) continue;
          let bezel = 0;
          let pull = 0;
          for (const index of picked) {
            const share = sample.shares[index]!;
            const look = looks[index]!;
            bezel += look.bezel * share;
            pull += look.pull * share;
          }
          if (depth >= bezel) continue;
          const step = Math.round((Math.max(depth, 0) / bezel) * STEPS);
          const shift = curves.shift[step]! * pull * 127;
          const facing = sample.nx * lx + sample.ny * ly;
          const lit =
            curves.rim[step]! *
              ((facing > 0 ? light.key : light.fill) *
                Math.abs(facing) ** light.focus +
                light.ambient) +
            curves.ambient[step]!;
          const covered = Math.min(Math.max(depth + 0.5, 0), 1);
          const noise = ditherAt(left + x, top + y, sample.nx, sample.ny);
          const at = y * stride + 1 + x * 3;
          rows[at] = Math.floor(FLAT - sample.nx * shift + noise);
          rows[at + 1] = Math.floor(FLAT - sample.ny * shift + noise);
          rows[at + 2] = Math.min(Math.round(lit * covered * 255), 255);
        }
      }
    }
  }
  return rows;
}
