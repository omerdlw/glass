import { CHANNEL, lift, set, SVG_NS } from "./filter.js";
import { channelSpread } from "./maps.js";
import { type Material, reachOf } from "./material.js";
import type { MergeFrame } from "./merge-map.js";

let count = 0;

const EDGE = "0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0";

export function mergeFilter(
  material: Material,
  strongest: number,
  vars: { glint: string; tint: string },
) {
  const id = `liquid-merge-${++count}`;
  const defs = document.createElementNS(SVG_NS, "svg");
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.style.position = "absolute";
  defs.style.pointerEvents = "none";
  const filter = set(defs, "filter", {
    id,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  const map = set(filter, "feImage", {
    preserveAspectRatio: "none",
    result: "map",
  });
  const shape = set(filter, "feImage", {
    preserveAspectRatio: "none",
    result: "shape",
  });
  const scale = 2 * reachOf(material) * strongest;
  const bend = (factor: number, result: string) =>
    set(filter, "feDisplacementMap", {
      in: "SourceGraphic",
      in2: "map",
      scale: (scale * factor).toFixed(2),
      xChannelSelector: "R",
      yChannelSelector: "G",
      result,
    });
  // Never turned off by size, unlike the lenses of single surfaces: that would
  // change the colour of the edges mid-move.
  if (material.abbe > 0) {
    channelSpread(material.ior, material.abbe).forEach((factor, channel) => {
      bend(factor, `bent${channel}`);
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
    bend(1, "bent");
  }
  set(filter, "feColorMatrix", {
    in: "map",
    type: "matrix",
    values: EDGE,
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
  const glint = set(filter, "feFlood", { result: "glint-light" });
  glint.setAttribute("style", `flood-color: var(${vars.glint})`);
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
  const tint = set(filter, "feFlood", { result: "tint" });
  tint.setAttribute("style", `flood-color: var(${vars.tint})`);
  set(filter, "feComposite", {
    in: "tint",
    in2: "lit",
    operator: "over",
    result: "tinted",
  });
  set(filter, "feComposite", { in: "tinted", in2: "shape", operator: "in" });
  document.body.append(defs);
  let ready = false;
  return {
    id,
    get ready() {
      return ready;
    },
    show(
      mapUrl: string,
      shapeUrl: string,
      { height, left, top, width }: MergeFrame,
    ) {
      ready = true;
      for (const node of [filter, map, shape]) {
        node.setAttribute("x", String(left));
        node.setAttribute("y", String(top));
        node.setAttribute("width", String(width));
        node.setAttribute("height", String(height));
      }
      map.setAttribute("href", mapUrl);
      shape.setAttribute("href", shapeUrl);
    },
    close: () => defs.remove(),
  };
}
