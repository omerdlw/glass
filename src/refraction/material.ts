import type { Pull } from "./maps.js";

export type Material = {
  ior: number;
  abbe: number;
  bezel: {
    share: number;
    min: number;
    max: number;
    grow?: { from: number; share: number; max: number };
  };
  reach?: number;
  absorb?: number;
  magnify?: number;
  dispersion?: { area: number };
  bend: number;
  frost: { small: number; large: number; rim?: number };
  edge: { gain: number; blur: number };
  toned?: boolean;
  profile?: { thickness?: number; power?: number; pull?: Pull };
  light?: {
    angle: number;
    key: number;
    fill: number;
    focus: number;
    ambient: number;
    glare: number;
    spread: number;
  };
};

export const LIGHT = {
  angle: -45,
  key: 1.45,
  fill: 0.8,
  focus: 2,
  ambient: 0.15,
  glare: 0,
  spread: 0.8,
};

export const profileOf = (material: Material) => ({
  ior: material.ior,
  thickness: material.profile?.thickness ?? 1,
  power: material.profile?.power ?? 4,
  pull: material.profile?.pull,
  light: material.light ?? LIGHT,
});

const peaks = new Map<string, number>();

export function peakPull(material: Material) {
  const { ior, thickness, power } = profileOf(material);
  const key = `${ior}/${thickness}/${power}`;
  let peak = peaks.get(key);
  if (peak === undefined) {
    peak = 0;
    for (let i = 0; i <= 512; i++) {
      const s = 1 - i / 512;
      const base = 1 - s ** power;
      const height = base ** (1 / power);
      const slope =
        base > 0 ? s ** (power - 1) * base ** (1 / power - 1) : Infinity;
      const incidence = Math.atan(thickness * slope);
      const inside = Math.asin(Math.sin(incidence) / Math.max(ior, 1));
      peak = Math.max(peak, thickness * height * Math.tan(incidence - inside));
    }
    peaks.set(key, peak);
  }
  return peak;
}

/** A pull drawn by hand is already in rims, so nothing scales it. */
export const reachOf = (material: Material) =>
  material.reach ??
  ((material.profile?.pull ?? "snell") === "snell" ? peakPull(material) : 1);

export const defineMaterials = <M extends string>(
  materials: Record<M, Material>,
) => materials;

export function bezelExact(
  material: Material,
  width: number,
  height: number,
) {
  const short = Math.min(width, height);
  const { share, min, max, grow } = material.bezel;
  let wanted = Math.min(Math.max(short * share, min), max);
  if (grow && short > grow.from) {
    wanted = Math.min(wanted + (short - grow.from) * grow.share, grow.max);
  }
  return Math.max(1, Math.min(wanted, short / 2));
}

export function bezelFor(material: Material, width: number, height: number) {
  const short = Math.min(width, height);
  const wanted = bezelExact(material, width, height);
  return Math.max(1, Math.floor(Math.min(Math.round(wanted), short / 2)));
}

export const widestBezel = ({ bezel }: Material) =>
  bezel.grow ? Math.max(bezel.max, bezel.grow.max) : bezel.max;

const FROST_STEP = 0.05;
const FROST_SMALL = 48;
const FROST_LARGE = 160;

export function frostFor(material: Material, width: number, height: number) {
  const { small, large } = material.frost;
  const t = Math.min(
    Math.max(
      (Math.min(width, height) - FROST_SMALL) / (FROST_LARGE - FROST_SMALL),
      0,
    ),
    1,
  );
  return Math.round((small + (large - small) * t) / FROST_STEP) * FROST_STEP;
}

const RIM_FROST_MOST = 6;

export const rimFrost = (material: Material, sigma: number) =>
  Math.min(sigma * (material.frost.rim ?? 1.5), RIM_FROST_MOST);

export const rimFrostFor = (material: Material, width: number, height: number) =>
  Math.round(
    rimFrost(material, frostFor(material, width, height)) / FROST_STEP,
  ) * FROST_STEP;

export function disperses(
  material: Material,
  width: number,
  height: number,
  was?: boolean,
) {
  if (material.abbe <= 0) return false;
  if (!material.dispersion) return true;
  const area = width * height;
  const limit = material.dispersion.area * (was === false ? 0.9 : 1.1);
  return was === undefined ? area <= material.dispersion.area : area <= limit;
}
