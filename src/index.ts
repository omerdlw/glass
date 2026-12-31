export type { GlassHoldMode, GlassOptions, TouchOptions } from "./options.js";
export { mountGlass } from "./refraction/engine.js";
export { type MergeOptions, mountMerge } from "./refraction/merge.js";
export {
  boxDistance,
  type MergeBlob,
  mergeDistance,
  type MergePoint,
  traceMerge,
} from "./refraction/merge-shape.js";
export type { MergeFrame } from "./refraction/merge-map.js";
export {
  bezelFor,
  defineMaterials,
  frostFor,
  type Material,
  widestBezel,
} from "./refraction/material.js";
export {
  drive,
  type Feel,
  feel,
  type Goal,
  reducedMotion,
  type Spring,
  spring,
} from "./spring.js";
export { clamp, oscillate } from "./math.js";
export { mountTouch } from "./touch.js";
