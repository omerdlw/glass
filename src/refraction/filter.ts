export const SVG_NS = "http://www.w3.org/2000/svg";

export function refracts() {
  const data = (
    navigator as Navigator & {
      userAgentData?: { brands: { brand: string }[] };
    }
  ).userAgentData;
  return Boolean(data?.brands.some(({ brand }) => brand === "Chromium"));
}

export function set(
  element: Element,
  name: string,
  attributes: Record<string, string | number>,
) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  element.append(node);
  return node;
}

const SATURATION = 1.35;
const LIFT = 0.02;

export function lift(gain: number) {
  const s = SATURATION;
  const r = [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s];
  const g = [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s];
  const b = [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
  const row = (v: number[]) =>
    [...v.map((x) => (x * gain).toFixed(5)), "0", LIFT.toFixed(2)].join(" ");
  return `${row(r)}  ${row(g)}  ${row(b)}  0 0 0 1 0`;
}

export const CHANNEL = [
  "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
  "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
  "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
];
