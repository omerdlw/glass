import { pngDataUrl } from "./png.js";

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);

export type Light = {
  angle: number;
  key: number;
  fill: number;
  focus: number;
  ambient: number;
  glare: number;
  spread: number;
};

export type Profile = {
  ior: number;
  thickness: number;
  power: number;
  light: Light;
  pull?: Pull;
};

/**
 * How the pull runs from the rim inwards. `snell` bends as the height profile
 * does: nothing at the very rim, most just inside it. `round` is a quarter
 * circle, strongest at the rim itself, as Apple draws its glass. A list is a
 * curve of your own, evenly spaced from rim to middle, in shares of `reach`:
 * 1 looks inwards, -1 outwards, which shows the scene smaller.
 */
export type Pull = "round" | "snell" | readonly number[];

export const profileKey = ({ ior, thickness, power, light, pull }: Profile) =>
  `i${ior}t${thickness}p${power}${pull ? `u${pull}` : ""}l${light.angle},${light.key},${light.fill},${light.focus},${light.ambient},${light.glare},${light.spread}`;

function tiltAt(thickness: number, power: number, t: number) {
  const s = 1 - Math.min(Math.max(t, 0), 1);
  const base = 1 - s ** power;
  const slope = base > 0 ? s ** (power - 1) * base ** (1 / power - 1) : Infinity;
  return Math.atan(thickness * slope);
}

export function fresnel(ior: number, cosine: number) {
  const f0 = ((ior - 1) / (ior + 1)) ** 2;
  return f0 + (1 - f0) * (1 - Math.min(Math.max(cosine, 0), 1)) ** 5;
}

export const STEPS = 512;

export function snellCurve({ ior, thickness, power }: Profile) {
  const curve = new Float64Array(STEPS + 1);
  let most = 0;
  for (let i = 0; i <= STEPS; i++) {
    const s = 1 - i / STEPS;
    const base = 1 - s ** power;
    const height = base ** (1 / power);
    const slope =
      base > 0 ? s ** (power - 1) * base ** (1 / power - 1) : Infinity;
    const incidence = Math.atan(thickness * slope);
    const inside = Math.asin(Math.sin(incidence) / Math.max(ior, 1));
    const shift = height * Math.tan(incidence - inside);
    curve[i] = shift;
    most = Math.max(most, shift);
  }
  if (most > 0) for (let i = 0; i <= STEPS; i++) curve[i]! /= most;
  return curve;
}

/** The pull at every step from the rim to where the glass lies flat. */
export function pullCurve(profile: Profile) {
  const { pull = "snell" } = profile;
  if (pull === "snell") return snellCurve(profile);
  return Float64Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    if (pull === "round") return 1 - Math.sqrt(1 - (1 - t) ** 2);
    const at = t * (pull.length - 1);
    const low = Math.floor(at);
    const from = pull[low] ?? 0;
    return from + ((pull[low + 1] ?? from) - from) * (at - low);
  });
}

const curves = new Map<string, Float64Array>();

export function shiftAt(profile: Profile, t: number) {
  const key = profileKey(profile);
  let curve = curves.get(key);
  if (!curve) {
    curve = pullCurve(profile);
    curves.set(key, curve);
  }
  const at = clamp01(t) * STEPS;
  const low = Math.floor(at);
  const high = Math.min(low + 1, STEPS);
  return curve[low]! + (curve[high]! - curve[low]!) * (at - low);
}

function channelIndices(ior: number, abbe: number): [number, number, number] {
  const spread = (ior - 1) / Math.max(abbe, 1);
  return [ior - spread * 0.3, ior, ior + spread * 0.7];
}

export function channelSpread(
  ior: number,
  abbe: number,
): [number, number, number] {
  if (ior <= 1) return [1, 1, 1];
  const [red, green, blue] = channelIndices(ior, abbe);
  return [(red - 1) / (green - 1), 1, (blue - 1) / (green - 1)];
}

const RIM_SAMPLES = 4;

type Bitmap = { size: number; data: Uint8ClampedArray };

type Probe = (px: number, py: number, out: Float64Array) => void;

function prober(
  width: number,
  height: number,
  radius: number,
): Probe {
  const hx = width / 2;
  const hy = height / 2;
  const r = Math.min(radius, hx, hy);
  return (px, py, out) => {
    const qx = Math.abs(px) - (hx - r);
    const qy = Math.abs(py) - (hy - r);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    const outside = Math.hypot(ox, oy);
    const depth = r - outside - Math.min(Math.max(qx, qy), 0);
    let nx: number;
    let ny: number;
    if (ox > 0 && oy > 0) {
      nx = ox / outside;
      ny = oy / outside;
    } else if (qx > qy) {
      nx = 1;
      ny = 0;
    } else {
      nx = 0;
      ny = 1;
    }
    out[0] = depth;
    out[1] = nx * (Math.sign(px) || 1);
    out[2] = ny * (Math.sign(py) || 1);
  };
}

const sideOf = (slice: number) => slice * 2 + 2;

function drawMask(
  slice: number,
  radius: number,
  density: number,
  shade: (depth: number, nx: number, ny: number) => number,
): Bitmap {
  const side = sideOf(slice);
  const size = Math.round(side * density);
  const probe = prober(side, side, radius);
  const at = new Float64Array(3);
  const data = new Uint8ClampedArray(size * size * 4);
  const half = side / 2;
  const shaded = (px: number, py: number) => {
    probe(px, py, at);
    if (at[0]! <= 0) return 0;
    return Math.min(1, Math.max(0, shade(at[0]!, at[1]!, at[2]!)));
  };
  const step = 1 / (density * RIM_SAMPLES);
  for (let y = 0; y < size; y++) {
    const cy = (y + 0.5) / density - half;
    for (let x = 0; x < size; x++) {
      const cx = (x + 0.5) / density - half;
      probe(cx, cy, at);
      const depth = at[0]!;
      let lit: number;
      if (Math.abs(depth) < 1) {
        let sum = 0;
        for (let j = 0; j < RIM_SAMPLES; j++) {
          const py = y / density + (j + 0.5) * step - half;
          for (let i = 0; i < RIM_SAMPLES; i++) {
            sum += shaded(x / density + (i + 0.5) * step - half, py);
          }
        }
        lit = sum / (RIM_SAMPLES * RIM_SAMPLES);
      } else {
        lit = depth > 0 ? shaded(cx, cy) : 0;
      }
      const value = Math.round(Math.fround(lit) * 255);
      const index = (y * size + x) * 4;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  }
  return { size, data };
}

/** The edge light's Fresnel rim and ambient tilt by depth, before direction. */
export function edgeCurves({ ior, thickness, power, light }: Profile, steps: number) {
  const f0 = fresnel(ior, 1);
  const rim = new Float64Array(steps + 1);
  const ambient = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const tilt = tiltAt(thickness, power, i / steps);
    rim[i] = (fresnel(ior, Math.cos(tilt)) - f0) / (1 - f0);
    ambient[i] = Math.sin(tilt) * light.ambient * 0.25 * (1 - i / steps);
  }
  return { ambient, rim };
}

export function drawEdgeLight(
  slice: number,
  radius: number,
  bezel: number,
  density: number,
  { ior, thickness, power, light }: Profile,
) {
  const turn = (light.angle * Math.PI) / 180;
  const lx = Math.sin(turn);
  const ly = -Math.cos(turn);
  return drawMask(slice, radius, density, (depth, nx, ny) => {
    const tilt = tiltAt(thickness, power, depth / Math.max(bezel, 1));
    const f0 = fresnel(ior, 1);
    const rim = (fresnel(ior, Math.cos(tilt)) - f0) / (1 - f0);
    const facing = nx * lx + ny * ly;
    const key = Math.max(facing, 0) ** light.focus;
    const fill = Math.max(-facing, 0) ** light.focus;
    const fade = Math.max(1 - depth / Math.max(slice - 1, 1), 0) ** 1.5;
    const band =
      Math.exp(-depth / Math.max(bezel * light.spread, 0.5)) * fade;
    const glow = Math.max(facing, 0) ** (light.focus * 0.5);
    const wash = Math.max(-facing, 0) ** (light.focus * 0.5);
    return (
      rim * (light.key * key + light.fill * fill + light.ambient) +
      light.glare * band * (glow + 0.35 * wash) +
      Math.sin(tilt) *
        light.ambient *
        0.25 *
        Math.max(1 - depth / Math.max(bezel, 1), 0)
    );
  });
}

export const ign = (x: number, y: number) => {
  const f = 0.06711056 * x + 0.00583715 * y;
  const g = 52.9829189 * (f - Math.floor(f));
  return g - Math.floor(g);
};

export const r1 = (n: number) => {
  const f = 0.5 + 0.6180339887 * n;
  return f - Math.floor(f);
};

function ditherFor(size: number, corner: number) {
  const far = size - corner;
  return (x: number, y: number) => {
    const middleX = x >= corner && x < far;
    const middleY = y >= corner && y < far;
    if (middleX && !middleY) return r1(y);
    if (middleY && !middleX) return r1(x);
    return ign(x, y);
  };
}

export function drawRefraction(
  slice: number,
  radius: number,
  bezel: number,
  density: number,
  profile: Profile,
): Bitmap {
  const side = sideOf(slice);
  const size = Math.round(side * density);
  const probe = prober(side, side, radius);
  const at = new Float64Array(3);
  const data = new Uint8ClampedArray(size * size * 4);
  const dither = ditherFor(size, Math.round(slice * (size / side)));
  for (let y = 0; y < size; y++) {
    const py = (y + 0.5) / density - side / 2;
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      let sx = 0;
      let sy = 0;
      probe((x + 0.5) / density - side / 2, py, at);
      const depth = at[0]!;
      if (depth > -0.5 / density && depth < bezel) {
        const magnitude = shiftAt(profile, Math.max(depth, 0) / bezel);
        sx = Math.fround(-at[1]! * magnitude);
        sy = Math.fround(-at[2]! * magnitude);
      }
      const noise = dither(x, y);
      data[index] = Math.floor(128 + sx * 127 + noise);
      data[index + 1] = Math.floor(128 + sy * 127 + noise);
      data[index + 2] = 128;
      data[index + 3] = 255;
    }
  }
  return { size, data };
}

export const PIECES = ["t", "b", "l", "r", "tl", "tr", "bl", "br"] as const;
export type Piece = (typeof PIECES)[number];
export type Pieces = Record<Piece, string>;

function cut({ size, data }: Bitmap, slice: number): Pieces {
  const k = size / sideOf(slice);
  const corner = Math.round(slice * k);
  const run = size - corner * 2;
  const far = size - corner;
  const boxes: Record<Piece, [number, number, number, number]> = {
    t: [corner, 0, run, corner],
    b: [corner, far, run, corner],
    l: [0, corner, corner, run],
    r: [far, corner, corner, run],
    tl: [0, 0, corner, corner],
    tr: [far, 0, corner, corner],
    bl: [0, far, corner, corner],
    br: [far, far, corner, corner],
  };
  const pieces = {} as Pieces;
  for (const piece of PIECES) {
    const [x, y, w, h] = boxes[piece];
    const part = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const from = ((y + row) * size + x) * 4;
      part.set(data.subarray(from, from + w * 4), row * w * 4);
    }
    pieces[piece] = pngDataUrl(w, h, part);
  }
  return pieces;
}

export function fold(
  refraction: Bitmap,
  edge: Bitmap | null,
  slice: number,
): Pieces {
  const data = refraction.data;
  const glow = edge?.data;
  for (let at = 0; at < data.length; at += 4) {
    data[at + 2] = glow ? glow[at]! : 0;
  }
  return cut(refraction, slice);
}

export function layout(slice: number, width: number, height: number) {
  const s = slice;
  const across = Math.max(width - s * 2 + 2, 0);
  const down = Math.max(height - s * 2 + 2, 0);
  const boxes: Record<Piece, [number, number, number, number]> = {
    t: [s - 1, 0, across, s],
    b: [s - 1, height - s, across, s],
    l: [0, s - 1, s, down],
    r: [width - s, s - 1, s, down],
    tl: [0, 0, s, s],
    tr: [width - s, 0, s, s],
    bl: [0, height - s, s, s],
    br: [width - s, height - s, s, s],
  };
  return boxes;
}
