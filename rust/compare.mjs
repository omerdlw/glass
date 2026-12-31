// Compares the shipped WebAssembly maps with the TypeScript ones: output and
// time. Fails if they drift apart. Run with `npm run test:maps`.
import { drawEdgeLight, drawRefraction } from "../dist/refraction/maps.js";
import { wasmDrawers } from "../dist/refraction/wasm-maps.js";

const wasm = wasmDrawers();
if (!wasm) throw new Error("WebAssembly maps did not load");

const light = { angle: -45, key: 1.45, fill: 0.8, focus: 2, ambient: 0.15, glare: 0.3, spread: 0.8 };
const glass = { ior: 1.52, thickness: 1, power: 4, light };
const profiles = [glass, { ...glass, pull: "round" }, { ...glass, pull: [-0.2, -1, -0.5, 0] }];
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];

function time(run) {
  const times = [];
  for (let i = 0; i < 15; i++) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return median(times);
}

let total = 0;
let differ = 0;
let worst = 0;
const rows = [];
for (const profile of profiles)
  for (const density of [1, 2])
    for (const [slice, radius, bezel] of [[20, 12, 10], [31, 20, 14], [49, 32, 20], [74, 48, 20]]) {
      const args = [slice, radius, bezel, density, profile];
      let js = 0;
      let rust = 0;
      for (const [fromJs, fromWasm] of [
        [drawRefraction, wasm.drawRefraction],
        [drawEdgeLight, wasm.drawEdgeLight],
      ]) {
        const { data } = fromJs(...args);
        const other = fromWasm(...args).data;
        for (let i = 0; i < data.length; i++) {
          const gap = Math.abs(data[i] - other[i]);
          total++;
          if (gap) differ++;
          worst = Math.max(worst, gap);
        }
        js += time(() => fromJs(...args));
        rust += time(() => fromWasm(...args));
      }
      rows.push({
        pull: String(profile.pull ?? "snell"),
        dpr: density,
        radius,
        "js ms": +js.toFixed(1),
        "wasm ms": +rust.toFixed(1),
        speedup: +(js / rust).toFixed(2),
      });
    }

console.table(rows);
console.log({ values: total, differ, worst });
if (worst > 2) {
  console.error(`WebAssembly and TypeScript maps differ by up to ${worst}`);
  process.exit(1);
}
