import {
  drawEdgeLight,
  drawRefraction,
  fold,
  type Profile,
  profileKey,
} from "./maps.js";
import { wasmDrawers } from "./wasm-maps.js";

export type MapJob = {
  id: number;
  slice: number;
  radius: number;
  bezel: number;
  density: number;
  profile: Profile;
};

const typescript = { drawEdgeLight, drawRefraction };
let draw = wasmDrawers() ?? typescript;

const edges = new Map<string, ReturnType<typeof drawEdgeLight>>();

function drawMap({ slice, radius, bezel, density, profile }: MapJob) {
  const shape = `${slice}r${radius}b${bezel}@${density}${profileKey(profile)}`;
  let edge = edges.get(shape);
  if (!edge) {
    edge = draw.drawEdgeLight(slice, radius, bezel, density, profile);
    edges.set(shape, edge);
  }
  return fold(draw.drawRefraction(slice, radius, bezel, density, profile), edge, slice);
}

self.onmessage = ({ data }: MessageEvent<MapJob>) => {
  let map: ReturnType<typeof drawMap>;
  try {
    map = drawMap(data);
  } catch (error) {
    if (draw === typescript) throw error;
    draw = typescript;
    map = drawMap(data);
  }
  self.postMessage({ id: data.id, map });
};
