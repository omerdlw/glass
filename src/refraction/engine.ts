import { createMapSource } from "./map-source.js";
import {
  channelSpread,
  drawEdgeLight,
  drawRefraction,
  fold,
  layout,
  type Piece,
  PIECES,
  type Pieces,
  type Profile,
  fresnel,
  profileKey,
  pullCurve,
  snellCurve,
} from "./maps.js";
import {
  bezelExact,
  bezelFor,
  disperses,
  frostFor,
  LIGHT,
  type Material,
  profileOf,
  reachOf,
  rimFrost,
  rimFrostFor,
  widestBezel,
} from "./material.js";
import { CHANNEL, lift, refracts, set, SVG_NS } from "./filter.js";
import type { GlassHoldMode, GlassOptions } from "../options.js";
import { compactPng, pngDataUrl } from "./png.js";
import { WASM_HASH } from "./wasm-hash.js";

const MIN_SIDE = 16;
const EDGE_REACH = 12;
const HYDRATION_RETRY_MS = 250;
const RETIRE_MS = 1000;
const SETTLE_MS = 140;
const CSS_FROST_STEP = 0.25;

let count = 0;
const densityNow = () => Math.min(window.devicePixelRatio || 1, 2);

const hydrated = (element: Element, live: string) =>
  element.hasAttribute(live) ||
  Object.keys(element).some((key) => key.startsWith("__reactFiber$"));

const shapeKey = (
  slice: number,
  radius: number,
  bezel: number,
  profile: Profile,
) => `${slice}r${radius}b${bezel}${profileKey(profile)}`;

const PROBE: Profile = {
  ior: 1.5,
  thickness: 1,
  power: 4,
  light: {
    angle: -45,
    key: 1,
    fill: 0.5,
    focus: 1.5,
    ambient: 0.35,
    glare: 0.4,
    spread: 0.45,
  },
};

function domeUrl(rx: number, ry: number) {
  const level = (share: number, channel: 0 | 1, end: 0 | 1) => {
    const v = Math.round((0.5 + (end ? -0.5 : 0.5) * share) * 255);
    return channel === 0 ? `rgb(${v},0,0)` : `rgb(0,${v},0)`;
  };
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none">` +
    `<defs><linearGradient id="x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${level(rx, 0, 0)}"/><stop offset="1" stop-color="${level(rx, 0, 1)}"/></linearGradient>` +
    `<linearGradient id="y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${level(ry, 1, 0)}"/><stop offset="1" stop-color="${level(ry, 1, 1)}"/></linearGradient></defs>` +
    `<rect width="1" height="1" fill="url(#x)"/>` +
    `<rect width="1" height="1" fill="url(#y)" style="mix-blend-mode:plus-lighter"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type LensMaps = { slice: number; map: Pieces };

type Bend = { node: SVGElement; factor: number };

type Lens = {
  key: string;
  onReady: (() => void) | null;
  filter: SVGFilterElement;
  slice: number;
  bezel: number;
  shape: string;
  wanted: string;
  bends: Bend[];
  split: boolean;
  strength: number;
  gain: number;
  next: (() => void) | null;
  margin: number;
  map: Record<Piece, SVGElement>;
  flat: SVGElement;
  paper: SVGElement | null;
  glint: SVGElement;
  frost: number;
  rim: SVGElement | null;
  domeImage: SVGElement | null;
  domeNode: SVGElement | null;
  domeKey: string;
  domeTimer: number;
  material: Material;
  width: number;
  height: number;
};

type Reading = {
  width: number;
  height: number;
  radius: number;
  name: string;
  material: Material;
  bezel: number | null;
  stain: number;
  glint: string;
  angle: number | null;
};

function lightAngle(
  o: GlassOptions,
  element: HTMLElement,
  width: number,
  height: number,
) {
  const light = o.light;
  if (!light) return null;
  const box = element.getBoundingClientRect();
  const dx = light.source.x * window.innerWidth - (box.left + width / 2);
  const dy = light.source.y * window.innerHeight - (box.top + height / 2);
  const raw = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const [low, high] = light.range;
  const clamped = Math.min(Math.max(raw, low), high);
  return Math.round(clamped / light.step) * light.step;
}

function readSurface(
  o: GlassOptions,
  element: HTMLElement,
  name: string,
  width: number,
  height: number,
): Reading {
  const base = o.materials[name] as Material;
  const style = getComputedStyle(element);
  const corner = parseFloat(style.borderTopLeftRadius);
  const bend = parseFloat(style.getPropertyValue(o.vars.bend));
  const asked = parseFloat(style.getPropertyValue(o.vars.bezel));
  const share = parseFloat(style.getPropertyValue(o.vars.bezelShare));
  const bezel =
    Number.isFinite(share) && share > 0
      ? Math.min(
          asked,
          Math.max(4, Math.round(Math.min(width, height) * share)),
        )
      : asked;
  const stain = parseFloat(style.getPropertyValue(o.vars.stain));
  const named = element.dataset.glint;
  return {
    width,
    height,
    radius:
      Math.round(
        Math.min(
          Number.isFinite(corner) ? corner : 0,
          width / 2,
          height / 2,
        ) * 2,
      ) / 2,
    name,
    material:
      Number.isFinite(bend) && bend > 0
        ? { ...base, bend }
        : (base as Material),
    bezel: Number.isFinite(bezel) && bezel > 0 ? bezel : null,
    stain:
      Number.isFinite(stain) && stain > 0
        ? Math.round(Math.min(stain, 1) * 100) / 100
        : 0,
    glint: o.vars.glint(named),
    angle: lightAngle(o, element, width, height),
  };
}

const STORE_LIMIT = 64;

function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function mapsVersion(density: number) {
  const probe = fold(
    drawRefraction(12, 8, 6, density, PROBE),
    drawEdgeLight(12, 8, 6, density, PROBE),
    12,
  );
  return hash(
    [drawRefraction, drawEdgeLight, fold, pngDataUrl, pullCurve, snellCurve, fresnel]
      .join("\n")
      .concat(...PIECES.map((piece) => probe[piece])),
  );
}

type Stored = { version: string; maps: Record<string, LensMaps> };

function loadMaps(store: string, version: string): Map<string, LensMaps> {
  try {
    const stored = JSON.parse(
      localStorage.getItem(store) ?? "null",
    ) as Stored | null;
    if (stored?.version === version && stored.maps) {
      for (const { map } of Object.values(stored.maps)) {
        for (const piece of PIECES) compacted.set(map[piece], map[piece]);
      }
      return new Map(Object.entries(stored.maps));
    }
  } catch {}
  return new Map();
}

const compacted = new Map<string, string>();

async function saveMaps(store: string, version: string, maps: Map<string, LensMaps>) {
  const kept: Record<string, LensMaps> = {};
  for (const [key, value] of [...maps].slice(-STORE_LIMIT)) {
    const map = {} as Pieces;
    for (const piece of PIECES) {
      const url = value.map[piece];
      let small = compacted.get(url);
      if (!small) {
        small = await compactPng(url);
        compacted.set(url, small);
      }
      map[piece] = small;
    }
    kept[key] = { slice: value.slice, map };
  }
  try {
    localStorage.setItem(
      store,
      JSON.stringify({ version, maps: kept } satisfies Stored),
    );
  } catch {}
}

const idle = (task: () => void) => {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(task, { timeout: 2000 });
  } else setTimeout(task, 200);
};

function startGlass(o: GlassOptions, lensing: boolean, density: number) {
  const store = o.store;
  const defs = document.createElementNS(SVG_NS, "svg");
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.style.position = "absolute";
  defs.style.pointerEvents = "none";
  document.body.append(defs);

  const version = lensing ? `${mapsVersion(density)}.${WASM_HASH}@${density}` : "";
  const maps = lensing ? loadMaps(store, version) : new Map<string, LensMaps>();
  let saving = false;
  function remember() {
    if (saving) return;
    saving = true;
    idle(() => {
      saving = false;
      void saveMaps(store, version, maps);
    });
  }
  const lenses = new Map<Element, Lens>();
  const pending = new Map<Element, Lens>();
  const sizes = new WeakMap<Element, { width: number; height: number }>();
  const timers = new Map<Element, number>();
  const holdAttribute = o.hold?.attribute ?? null;
  const frosted = new Set<HTMLElement>();

  const wantedBy = (key: string) => {
    for (const lens of lenses.values()) if (lens.wanted === key) return true;
    for (const lens of pending.values()) if (lens.wanted === key) return true;
    return false;
  };
  const source = createMapSource(density, wantedBy);

  const decoded = new Map<string, HTMLImageElement>();
  function whenDecoded(map: Pieces, then: () => void) {
    const missing = PIECES.map((piece) => map[piece]).filter(
      (url) => !decoded.has(url),
    );
    if (!missing.length) return then();
    void Promise.all(
      missing.map((url) => {
        const image = new Image();
        image.src = url;
        return image.decode().then(
          () => void decoded.set(url, image),
          () => void decoded.set(url, image),
        );
      }),
    ).then(then);
  }

  function whenReady(
    slice: number,
    radius: number,
    bezel: number,
    profile: Profile,
    then: (found: LensMaps) => void,
  ) {
    const key = shapeKey(slice, radius, bezel, profile);
    const known = maps.get(key);
    if (known) {
      maps.delete(key);
      maps.set(key, known);
      return whenDecoded(known.map, () => then(known));
    }
    source.request(key, { slice, radius, bezel, profile }, (map) => {
      const value = maps.get(key) ?? { slice, map };
      maps.set(key, value);
      remember();
      whenDecoded(value.map, () => then(value));
    });
  }

  function buildLens(
    slice: number,
    material: Material,
    split: boolean,
    radius: number,
    bezel: number,
    stain: number,
    glintToken: string,
    key: string,
  ): Lens {
    const id = `liquid-lens-${++count}`;
    const clear = material.frost.large === 0;
    const rimDeviation = clear ? 0 : rimFrost(material, material.frost.large);
    const margin = Math.max(
      Math.ceil(Math.max(material.frost.large, rimDeviation) * 3),
      4,
    );
    const filter = set(defs, "filter", {
      id,
      filterUnits: "userSpaceOnUse",
      primitiveUnits: "userSpaceOnUse",
      x: -margin,
      y: -margin,
      "color-interpolation-filters": "sRGB",
    }) as SVGFilterElement;
    const flat = set(filter, "feFlood", {
      "flood-color": "rgb(128 128 0)",
      "flood-opacity": 1,
      x: -margin,
      y: -margin,
      result: "flat",
    });
    const map = {} as Record<Piece, SVGElement>;
    for (const piece of PIECES) {
      map[piece] = set(filter, "feImage", {
        preserveAspectRatio: "none",
        result: `map-${piece}`,
      });
    }
    const merged = set(filter, "feMerge", { result: "map" });
    set(merged, "feMergeNode", { in: "flat" });
    for (const piece of PIECES) {
      set(merged, "feMergeNode", { in: `map-${piece}` });
    }

    let input = "SourceGraphic";
    let domeImage: SVGElement | null = null;
    let domeNode: SVGElement | null = null;
    if ((material.magnify ?? 0) > 0) {
      domeImage = set(filter, "feImage", {
        preserveAspectRatio: "none",
        result: "dome-art",
      });
      const dome = set(filter, "feMerge", { result: "dome-map" });
      set(dome, "feMergeNode", { in: "flat" });
      set(dome, "feMergeNode", { in: "dome-art" });
      domeNode = set(filter, "feDisplacementMap", {
        in: "SourceGraphic",
        in2: "dome-map",
        scale: 0,
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: "domed",
      });
      input = "domed";
    }
    const scale = 2 * reachOf(material) * bezel * material.bend;
    const bends: Bend[] = [];
    if (split) {
      const spread = channelSpread(material.ior, material.abbe);
      spread.forEach((factor, channel) => {
        const node = set(filter, "feDisplacementMap", {
          in: input,
          in2: "map",
          scale: (scale * factor).toFixed(2),
          xChannelSelector: "R",
          yChannelSelector: "G",
          result: `bent${channel}`,
        });
        bends.push({ node, factor });
        set(filter, "feColorMatrix", {
          in: `bent${channel}`,
          type: "matrix",
          values: CHANNEL[channel]!,
          result: `channel${channel}`,
        });
      });
      set(filter, "feBlend", {
        in: "channel0",
        in2: "channel1",
        mode: "screen",
        result: "rg",
      });
      set(filter, "feBlend", {
        in: "rg",
        in2: "channel2",
        mode: "screen",
        result: "bent",
      });
    } else {
      const node = set(filter, "feDisplacementMap", {
        in: input,
        in2: "map",
        scale: scale.toFixed(2),
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: "bent",
      });
      bends.push({ node, factor: 1 });
    }
    let rim: SVGElement | null = null;
    if (!clear && rimDeviation > 0) {
      rim = set(filter, "feGaussianBlur", {
        in: "bent",
        stdDeviation: rimDeviation,
        edgeMode: "duplicate",
        result: "rim-frost",
      });
      const pull = set(filter, "feComponentTransfer", {
        in: "map",
        result: "pull",
      });
      set(pull, "feFuncR", { type: "table", tableValues: "1 0 1" });
      set(pull, "feFuncG", { type: "table", tableValues: "1 0 1" });
      set(filter, "feColorMatrix", {
        in: "pull",
        type: "matrix",
        values: "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.6 1.6 0 0 0",
        result: "band",
      });
      set(filter, "feComposite", {
        in: "rim-frost",
        in2: "band",
        operator: "in",
        result: "rim-only",
      });
      set(filter, "feComposite", {
        in: "rim-only",
        in2: "bent",
        operator: "over",
        result: "bent",
      });
    }
    const absorb = material.absorb ?? 0;
    if (!clear && absorb > 0) {
      const thick = set(filter, "feComponentTransfer", {
        in: "map",
        result: "thick-pull",
      });
      set(thick, "feFuncR", { type: "table", tableValues: "1 0 1" });
      set(thick, "feFuncG", { type: "table", tableValues: "1 0 1" });
      set(filter, "feColorMatrix", {
        in: "thick-pull",
        type: "matrix",
        values: `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${absorb} ${absorb} 0 0 0`,
        result: "shade",
      });
      set(filter, "feComposite", {
        in: "shade",
        in2: "bent",
        operator: "atop",
        result: "bent",
      });
    }
    set(filter, "feColorMatrix", {
      in: "map",
      type: "matrix",
      values: "0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0",
      result: "edge",
    });
    if (material.edge.blur > 0) {
      set(filter, "feGaussianBlur", {
        in: "bent",
        stdDeviation: material.edge.blur,
        edgeMode: "duplicate",
        result: "softened",
      });
    }
    set(filter, "feComposite", {
      in: material.edge.blur > 0 ? "softened" : "bent",
      in2: "edge",
      operator: "in",
      result: "caught",
    });
    set(filter, "feColorMatrix", {
      in: "caught",
      type: "matrix",
      values: lift(material.edge.gain),
      result: "glow",
    });
    set(filter, "feComposite", {
      in: "glow",
      in2: "bent",
      operator: "over",
      result: "glass",
    });
    const glint = set(filter, "feFlood", {
      x: -margin,
      y: -margin,
      result: "glint-light",
    });
    glint.setAttribute("style", `flood-color: var(${glintToken})`);
    set(filter, "feComposite", {
      in: "glint-light",
      in2: "edge",
      operator: "in",
      result: "glint",
    });
    set(filter, "feBlend", {
      in: "glint",
      in2: "glass",
      mode: "screen",
      result: "lit",
    });
    let paper: SVGElement | null = null;
    if (stain > 0 && !clear) {
      paper = set(filter, "feFlood", {
        x: -margin,
        y: -margin,
        result: "paper",
      });
      paper.setAttribute("style", `flood-color: var(${o.vars.paper})`);
      set(filter, "feBlend", {
        in: "paper",
        in2: "lit",
        mode: "color",
        result: "stained",
      });
      set(filter, "feComposite", {
        in: "stained",
        in2: "lit",
        operator: "arithmetic",
        k1: 0,
        k2: stain,
        k3: 1 - stain,
        k4: 0,
      });
    }
    return {
      key,
      onReady: null,
      filter,
      slice,
      bezel,
      shape: "",
      wanted: "",
      bends,
      split,
      strength: bezel,
      gain: 1,
      next: null,
      margin,
      map,
      flat,
      paper,
      glint,
      frost: 0,
      rim,
      domeImage,
      domeNode,
      domeKey: "",
      domeTimer: 0,
      material,
      width: -1,
      height: -1,
    };
  }

  function place(lens: Lens, width: number, height: number) {
    if (lens.width === width && lens.height === height) return;
    lens.width = width;
    lens.height = height;
    const outer = [
      String(width + lens.margin * 2),
      String(height + lens.margin * 2),
    ];
    lens.filter.setAttribute("width", outer[0]!);
    lens.filter.setAttribute("height", outer[1]!);
    lens.flat.setAttribute("width", outer[0]!);
    lens.flat.setAttribute("height", outer[1]!);
    lens.paper?.setAttribute("width", outer[0]!);
    lens.paper?.setAttribute("height", outer[1]!);
    lens.glint.setAttribute("width", outer[0]!);
    lens.glint.setAttribute("height", outer[1]!);
    if (lens.rim) {
      const deviation = String(rimFrostFor(lens.material, width, height));
      if (lens.rim.getAttribute("stdDeviation") !== deviation) {
        lens.rim.setAttribute("stdDeviation", deviation);
      }
    }
    if (lens.domeImage) {
      lens.domeImage.setAttribute("x", "0");
      lens.domeImage.setAttribute("y", "0");
      lens.domeImage.setAttribute("width", String(width));
      lens.domeImage.setAttribute("height", String(height));
      domeFit(lens);
    }
    const boxes = layout(lens.slice, width, height);
    for (const piece of PIECES) {
      const [x, y, w, h] = boxes[piece];
      const node = lens.map[piece];
      node.setAttribute("x", String(x));
      node.setAttribute("y", String(y));
      node.setAttribute("width", String(w));
      node.setAttribute("height", String(h));
    }
  }

  function domeFit(lens: Lens) {
    const { domeImage, domeNode, width, height } = lens;
    if (!domeImage || !domeNode) return;
    const longest = Math.max(width, height, 1);
    const scale = (lens.material.magnify ?? 0) * longest;
    domeNode.setAttribute("scale", scale.toFixed(3));
    const key = `${(width / longest).toFixed(2)}x${(height / longest).toFixed(2)}`;
    if (lens.domeKey === key) return;
    window.clearTimeout(lens.domeTimer);
    const run = () => {
      lens.domeKey = key;
      domeImage.setAttribute(
        "href",
        domeUrl(width / longest, height / longest),
      );
    };
    if (lens.domeKey) lens.domeTimer = window.setTimeout(run, SETTLE_MS);
    else run();
  }

  function strengthen(lens: Lens, exact: number) {
    const strength = Math.round(exact * 100) / 100;
    if (lens.strength === strength) return;
    lens.strength = strength;
    paintBend(lens);
  }

  function paintBend(lens: Lens) {
    const scale =
      2 *
      reachOf(lens.material) *
      lens.strength *
      lens.material.bend *
      lens.gain;
    for (const { node, factor } of lens.bends) {
      node.setAttribute("scale", (scale * factor).toFixed(2));
    }
  }

  function regain(element: Element, lens: Lens) {
    const asked = o.gain ? element.getAttribute(o.gain) : null;
    const gain = asked === null ? 1 : Math.min(Math.max(Number(asked), 0), 1);
    if (Number.isNaN(gain) || lens.gain === gain) return;
    lens.gain = gain;
    paintBend(lens);
  }

  function reshape(
    lens: Lens,
    slice: number,
    radius: number,
    bezel: number,
    exact: number,
  ) {
    strengthen(lens, exact);
    const profile = profileOf(lens.material);
    const shape = shapeKey(slice, radius, bezel, profile);
    if (lens.wanted === shape) {
      lens.next = null;
      return;
    }
    const ask = () =>
      request(lens, slice, radius, bezel, profile, shape);
    // One map request in flight per lens; while it runs, only the latest
    // shape waits. A resize animation then tracks its maps a worker trip
    // behind instead of keeping stale maps until the motion has stopped.
    if (lens.wanted && lens.wanted !== lens.shape) lens.next = ask;
    else ask();
  }

  function request(
    lens: Lens,
    slice: number,
    radius: number,
    bezel: number,
    profile: Profile,
    shape: string,
  ) {
    lens.wanted = shape;
    whenReady(slice, radius, bezel, profile, (found) => {
      if (lens.wanted !== shape) return;
      const next = lens.next;
      lens.next = null;
      if (lens.shape !== shape) {
        lens.shape = shape;
        for (const piece of PIECES) {
          lens.map[piece].setAttribute("href", found.map[piece]);
        }
        lens.bezel = bezel;
        if (lens.slice !== found.slice) {
          lens.slice = found.slice;
          const { width, height } = lens;
          lens.width = -1;
          place(lens, width, height);
        }
      }
      const ready = lens.onReady;
      lens.onReady = null;
      ready?.();
      next?.();
    });
  }

  function holdOf(element: Element): GlassHoldMode | null {
    if (!holdAttribute) return null;
    const holder = element.closest(`[${holdAttribute}]`);
    if (!holder) return null;
    const asked = holder.getAttribute(holdAttribute);
    if (asked === "track" || asked === "frost") return asked;
    return o.hold?.mode ?? "track";
  }

  function follow(element: HTMLElement, mode: GlassHoldMode) {
    const lens = lenses.get(element);
    if (!lens) return;
    if (mode === "frost") {
      if (frosted.has(element)) return;
      frosted.add(element);
      element.style.removeProperty(o.vars.lens);
      return;
    }
    const size = sizes.get(element);
    if (size) place(lens, size.width, size.height);
  }

  function thaw(element: HTMLElement) {
    if (!frosted.delete(element)) return;
    const lens = lenses.get(element);
    if (lens) element.style.setProperty(o.vars.lens, lensValue(lens));
  }

  function glassWithin(root: Element) {
    const found = root.matches(o.selector) ? [root] : [];
    found.push(...root.querySelectorAll(o.selector));
    return found.filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && watched.has(element),
    );
  }

  function forget(element: Element) {
    if (element instanceof HTMLElement) frosted.delete(element);
    const waiting = pending.get(element);
    if (waiting) {
      waiting.next = null;
      window.clearTimeout(waiting.domeTimer);
      waiting.filter.remove();
      pending.delete(element);
    }
    const lens = lenses.get(element);
    if (lens) {
      lens.next = null;
      window.clearTimeout(lens.domeTimer);
      lens.filter.remove();
      lenses.delete(element);
    }
  }

  function dropLens(element: HTMLElement) {
    if (!lenses.has(element) && !pending.has(element)) return;
    forget(element);
    element.style.removeProperty(o.vars.lens);
    if (o.lit) element.removeAttribute(o.lit);
  }

  const awake = new WeakSet<Element>();
  function wake(host: Element) {
    const sleeping: HTMLElement[] = [];
    for (const lens of host.querySelectorAll<HTMLElement>(o.lazy)) {
      if (awake.has(lens)) continue;
      awake.add(lens);
      sleeping.push(lens);
    }
    if (sleeping.length) fit(sleeping);
  }
  const onOver = (event: PointerEvent) => {
    const host = (event.target as Element | null)?.closest?.(o.wake);
    if (host) wake(host);
  };
  document.addEventListener("pointerover", onOver, {
    capture: true,
    passive: true,
  });

  function read(element: HTMLElement): Reading | "drop" | "skip" {
    if (!hydrated(element, o.live)) {
      window.clearTimeout(timers.get(element));
      timers.set(
        element,
        window.setTimeout(() => {
          timers.delete(element);
          if (element.isConnected) refit(element);
        }, HYDRATION_RETRY_MS),
      );
      return "skip";
    }
    if (element.matches(o.skip)) return "skip";
    if (!awake.has(element) && element.matches(o.lazy)) {
      if (!element.closest(`[${o.active}]`)) return "skip";
      awake.add(element);
    }
    const size = sizes.get(element);
    if (!size) return "skip";
    const { width, height } = size;
    if (width < MIN_SIDE || height < MIN_SIDE) return "skip";
    const name = o.material(element);
    if (!lensing || !name) return "drop";
    return readSurface(o, element, name, width, height);
  }

  function cssFrost(lens: Lens, width: number, height: number) {
    if (lens.material.frost.large === 0) return 0;
    const sigma = frostFor(lens.material, width, height);
    return Math.round(sigma / CSS_FROST_STEP) * CSS_FROST_STEP;
  }

  function lensValue(lens: Lens) {
    const frost = lens.frost > 0 ? ` blur(${lens.frost}px)` : "";
    const tone =
      lens.material.toned === false ? "" : `var(${o.vars.tone})`;
    return `${tone}${frost} url(#${lens.filter.id})`.trim();
  }

  function frostLive(element: HTMLElement, lens: Lens) {
    const frost = cssFrost(lens, lens.width, lens.height);
    if (frost === lens.frost) return;
    lens.frost = frost;
    element.style.setProperty(o.vars.lens, lensValue(lens));
  }

  const painted = new WeakMap<Element, number>();
  function paintLight(element: HTMLElement, angle: number) {
    const { lightTurn, lightX, lightY } = o.vars;
    if (!lightTurn || painted.get(element) === angle) return;
    painted.set(element, angle);
    const radians = (angle * Math.PI) / 180;
    element.style.setProperty(lightTurn, `${angle - LIGHT.angle}deg`);
    if (lightX) element.style.setProperty(lightX, (-Math.sin(radians)).toFixed(2));
    if (lightY) element.style.setProperty(lightY, Math.cos(radians).toFixed(2));
  }

  function apply(element: HTMLElement, reading: Reading) {
    const { width, height, radius, name, stain, glint, angle } =
      reading;
    const material =
      angle === null
        ? reading.material
        : {
            ...reading.material,
            light: { ...(reading.material.light ?? LIGHT), angle },
          };
    if (angle !== null) paintLight(element, angle);
    const asked = reading.bezel;
    const short = Math.min(width, height);
    const exact = asked
      ? Math.min(asked, short / 2)
      : bezelExact(material, width, height);
    const bezel = Math.round(
      asked ? Math.min(asked, short / 2) : bezelFor(material, width, height),
    );
    const slice = Math.max(
      Math.min(
        Math.ceil(
          Math.max(
            radius,
            asked ?? widestBezel(material),
            EDGE_REACH,
          ),
        ),
        Math.floor(short / 2),
      ),
      Math.ceil(radius),
    );
    const waitingNow = pending.get(element);
    const split = disperses(
      material,
      width,
      height,
      (waitingNow ?? lenses.get(element))?.split,
    );
    const key = `${name}:x${material.bend}s${stain}${glint}c${Number(split)}`;
    const live = lenses.get(element);
    if (live?.key === key) {
      live.material = material;
      pending.get(element)?.filter.remove();
      pending.delete(element);
      place(live, width, height);
      frostLive(element, live);
      regain(element, live);
      reshape(live, slice, radius, bezel, exact);
      return;
    }
    if (live) {
      place(live, width, height);
      frostLive(element, live);
    }
    const waiting = pending.get(element);
    if (waiting?.key === key) {
      waiting.material = material;
      place(waiting, width, height);
      reshape(waiting, slice, radius, bezel, exact);
      return;
    }
    waiting?.filter.remove();
    const next = buildLens(
      slice,
      material,
      split,
      radius,
      bezel,
      stain,
      glint,
      key,
    );
    pending.set(element, next);
    regain(element, next);
    place(next, width, height);
    next.onReady = () => {
      if (pending.get(element) !== next) return;
      pending.delete(element);
      lenses.get(element)?.filter.remove();
      lenses.set(element, next);
      next.frost = cssFrost(next, next.width, next.height);
      element.style.setProperty(o.vars.lens, lensValue(next));
      if (o.lit) element.setAttribute(o.lit, "");
    };
    reshape(next, slice, radius, bezel, exact);
  }

  function fit(elements: Iterable<HTMLElement>) {
    const readings: [HTMLElement, Reading | "drop"][] = [];
    for (const element of elements) {
      const reading = read(element);
      if (reading !== "skip") readings.push([element, reading]);
    }
    for (const [element, reading] of readings) {
      if (reading === "drop") dropLens(element);
      else apply(element, reading);
    }
  }

  const observer = new ResizeObserver((entries) => {
    const resized: HTMLElement[] = [];
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const box = entry.borderBoxSize[0];
      sizes.set(element, {
        width: box ? box.inlineSize : element.offsetWidth,
        height: box ? box.blockSize : element.offsetHeight,
      });
      const mode = holdOf(element);
      if (mode) follow(element, mode);
      else resized.push(element);
    }
    fit(resized);
  });

  function refit(element: Element) {
    if (!watched.has(element)) return;
    observer.unobserve(element);
    observer.observe(element, { box: "border-box" });
  }

  const watched = new WeakSet<Element>();
  function observe(element: Element) {
    if (watched.has(element)) return;
    watched.add(element);
    observer.observe(element, { box: "border-box" });
  }
  function watch(root: ParentNode) {
    if (root instanceof Element && root.matches(o.selector)) observe(root);
    for (const element of root.querySelectorAll(o.selector)) observe(element);
  }
  function release(root: Element) {
    const gone = root.matches(o.selector) ? [root] : [];
    gone.push(...root.querySelectorAll(o.selector));
    for (const element of gone) {
      if (element.isConnected) continue;
      observer.unobserve(element);
      watched.delete(element);
      forget(element);
    }
  }

  watch(document);
  const additions = new MutationObserver((records) => {
    const changed = new Set<Element>();
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node instanceof Element) release(node);
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) watch(node);
      }
      const { target } = record;
      if (record.type === "attributes" && target instanceof HTMLElement) {
        if (holdAttribute && record.attributeName === holdAttribute) {
          for (const element of glassWithin(target)) {
            const mode = holdOf(element);
            if (mode) follow(element, mode);
            else {
              thaw(element);
              changed.add(element);
            }
          }
          continue;
        }
        if (o.gain && record.attributeName === o.gain) {
          for (const lens of [lenses.get(target), pending.get(target)]) {
            if (lens) regain(target, lens);
          }
          continue;
        }
        if (record.attributeName === o.active) {
          if (target.hasAttribute(o.active)) wake(target);
          continue;
        }
        if (target.matches(o.selector)) {
          observe(target);
          changed.add(target);
        }
      }
    }
    for (const element of changed) refit(element);
  });
  additions.observe(document.body, {
    attributeFilter: [
      ...new Set([
        o.active,
        ...o.attributes,
        ...(holdAttribute ? [holdAttribute] : []),
        ...(o.gain ? [o.gain] : []),
      ]),
    ],
    attributes: true,
    childList: true,
    subtree: true,
  });

  return (linger = 0) => {
    additions.disconnect();
    observer.disconnect();
    source.close();
    document.removeEventListener("pointerover", onOver, { capture: true });
    timers.forEach((timer) => window.clearTimeout(timer));
    timers.clear();
    for (const lens of [...lenses.values(), ...pending.values()]) {
      lens.next = null;
    }
    if (linger) window.setTimeout(() => defs.remove(), linger);
    else defs.remove();
  };
}

export function mountGlass(options: GlassOptions) {
  {
    const lensing = refracts();
    let density = densityNow();
    let stop = startGlass(options, lensing, density);
    let query: MediaQueryList | undefined;
    function check() {
      query?.removeEventListener("change", check);
      query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener("change", check);
      const next = densityNow();
      if (next === density) return;
      density = next;
      const retire = stop;
      stop = startGlass(options, lensing, density);
      retire(RETIRE_MS);
    }
    check();
    window.addEventListener("resize", check);
    return () => {
      query?.removeEventListener("change", check);
      window.removeEventListener("resize", check);
      stop();
    };
  }
}
