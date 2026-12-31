// The map loops of maps.ts, compiled from rust/. Instantiated synchronously,
// so call it from a worker only.
import { type drawEdgeLight, type drawRefraction, pullCurve } from "./maps.js";
import { WASM_BASE64 } from "./wasm-binary.js";

type Exports = {
  memory: WebAssembly.Memory;
  curve(): number;
  draw_refraction(...shape: number[]): number;
  draw_edge_light(...shapeAndLight: number[]): number;
};

export type MapDrawers = {
  drawRefraction: typeof drawRefraction;
  drawEdgeLight: typeof drawEdgeLight;
};

/** `null` where WebAssembly is missing or blocked, e.g. by a content security policy. */
export function wasmDrawers(): MapDrawers | null {
  let wasm: Exports;
  try {
    const bytes = Uint8Array.from(atob(WASM_BASE64), (c) => c.charCodeAt(0));
    const module = new WebAssembly.Module(bytes);
    wasm = new WebAssembly.Instance(module).exports as Exports;
  } catch {
    return null;
  }

  // A copy: the next call reuses the buffer, and may move the memory.
  const bitmap = (at: number, slice: number, density: number) => {
    const size = Math.round((slice * 2 + 2) * density);
    const data = new Uint8ClampedArray(wasm.memory.buffer, at, size * size * 4).slice();
    return { size, data };
  };

  return {
    drawRefraction(slice, radius, bezel, density, profile) {
      const pull = pullCurve(profile);
      new Float64Array(wasm.memory.buffer, wasm.curve(), pull.length).set(pull);
      const at = wasm.draw_refraction(slice, radius, bezel, density);
      return bitmap(at, slice, density);
    },
    drawEdgeLight(slice, radius, bezel, density, { ior, thickness, power, light }) {
      const at = wasm.draw_edge_light(
        slice, radius, bezel, density, ior, thickness, power,
        light.angle, light.key, light.fill, light.focus,
        light.ambient, light.glare, light.spread,
      );
      return bitmap(at, slice, density);
    },
  };
}
