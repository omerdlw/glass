export type MergeBlob = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  /** How far it reaches for its neighbours, in px. 0 never joins. */
  reach: number;
  /** Times the material's bend. */
  bend?: number;
};

export type MergePoint = [x: number, y: number];

export type Sample = {
  distance: number;
  nx: number;
  ny: number;
  /** Share of each blob at this point, in the order they were given. */
  shares: Float64Array;
};

const CELL = 6;
const BLOCK = 6;
const BLOCK_SPAN = (CELL * BLOCK * Math.SQRT2) / 2 + 1;

export function boxDistance(blob: MergeBlob, x: number, y: number) {
  const hx = blob.width / 2;
  const hy = blob.height / 2;
  const radius = Math.min(blob.radius, hx, hy);
  const qx = Math.abs(x - blob.x - hx) - hx + radius;
  const qy = Math.abs(y - blob.y - hy) - hy + radius;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

/** Blobs that reach furthest join last, so the order given never matters. */
export const byReach = <B extends MergeBlob>(blobs: readonly B[]): B[] =>
  [...blobs].sort((a, b) => a.reach - b.reach);

function join(sorted: readonly MergeBlob[], x: number, y: number) {
  let joined = Infinity;
  for (const blob of sorted) {
    const own = boxDistance(blob, x, y);
    const overlap = blob.reach - Math.abs(own - joined);
    joined = Math.min(own, joined);
    if (overlap > 0) joined -= (overlap * overlap) / (4 * blob.reach);
  }
  return joined;
}

export const mergeDistance = (
  blobs: readonly MergeBlob[],
  x: number,
  y: number,
) => join(byReach(blobs), x, y);

export const createSample = (count: number): Sample => ({
  distance: 0,
  nx: 0,
  ny: 0,
  shares: new Float64Array(count),
});

/** `sorted` must come from `byReach`; `picked` are the indices worth reading. */
export function sampleMerge(
  sorted: readonly MergeBlob[],
  picked: readonly number[],
  x: number,
  y: number,
  out: Sample,
) {
  let joined = Infinity;
  let nx = 0;
  let ny = 0;
  const { shares } = out;
  for (let at = 0; at < picked.length; at++) {
    const index = picked[at]!;
    const blob = sorted[index]!;
    const hx = blob.width / 2;
    const hy = blob.height / 2;
    const radius = Math.min(blob.radius, hx, hy);
    const px = x - blob.x - hx;
    const py = y - blob.y - hy;
    const qx = Math.abs(px) - hx + radius;
    const qy = Math.abs(py) - hy + radius;
    let own: number;
    let ownX = 0;
    let ownY = 0;
    if (qx > 0 && qy > 0) {
      const length = Math.sqrt(qx * qx + qy * qy);
      own = length - radius;
      ownX = qx / length;
      ownY = qy / length;
    } else if (qx > qy) {
      own = qx - radius;
      ownX = 1;
    } else {
      own = qy - radius;
      ownY = 1;
    }
    if (px < 0) ownX = -ownX;
    if (py < 0) ownY = -ownY;
    const gap = own - joined;
    const overlap = blob.reach - Math.abs(gap);
    let share = gap < 0 ? 1 : 0;
    joined = Math.min(own, joined);
    if (overlap > 0) {
      const half = overlap / blob.reach / 2;
      share = gap < 0 ? 1 - half : half;
      joined -= (overlap * overlap) / (4 * blob.reach);
    }
    nx = nx * (1 - share) + ownX * share;
    ny = ny * (1 - share) + ownY * share;
    for (let before = 0; before < at; before++)
      shares[picked[before]!]! *= 1 - share;
    shares[index] = share;
  }
  out.distance = joined;
  out.nx = nx;
  out.ny = ny;
}

export function pickNear(
  sorted: readonly MergeBlob[],
  x: number,
  y: number,
  span: number,
): number[] {
  const distances = sorted.map((blob) => boxDistance(blob, x, y));
  const nearest = Math.min(...distances);
  const most = sorted.at(-1)?.reach ?? 0;
  const picked: number[] = [];
  distances.forEach((distance, index) => {
    if (distance <= nearest + span * 2 + most * 1.5) picked.push(index);
  });
  return picked;
}

type Edge = 0 | 1 | 2 | 3;
const TOP = 0;
const RIGHT = 1;
const BOTTOM = 2;
const LEFT = 3;
const SEGMENTS: readonly (readonly [Edge, Edge][])[] = [
  [],
  [[TOP, LEFT]],
  [[RIGHT, TOP]],
  [[RIGHT, LEFT]],
  [[BOTTOM, RIGHT]],
  [[TOP, LEFT], [BOTTOM, RIGHT]],
  [[BOTTOM, TOP]],
  [[BOTTOM, LEFT]],
  [[LEFT, BOTTOM]],
  [[TOP, BOTTOM]],
  [[RIGHT, TOP], [LEFT, BOTTOM]],
  [[RIGHT, BOTTOM]],
  [[LEFT, RIGHT]],
  [[TOP, RIGHT]],
  [[LEFT, TOP]],
  [],
];

/** The closed outlines of the joined blobs, clockwise. */
export function traceMerge(blobs: readonly MergeBlob[]): MergePoint[][] {
  if (!blobs.length) return [];
  const sorted = byReach(blobs);
  const margin = sorted.at(-1)!.reach / 2 + CELL * 2;
  // Whole cells of the page, so a still edge is traced the same in every frame.
  const snap = (value: number) => Math.floor(value / CELL) * CELL;
  const left = snap(Math.min(...blobs.map(({ x }) => x)) - margin);
  const top = snap(Math.min(...blobs.map(({ y }) => y)) - margin);
  const right = Math.max(...blobs.map(({ x, width }) => x + width)) + margin;
  const bottom = Math.max(...blobs.map(({ y, height }) => y + height)) + margin;
  const columns = Math.ceil((right - left) / CELL) + 1;
  const rows = Math.ceil((bottom - top) / CELL) + 1;
  const field = new Float64Array(columns * rows).fill(NaN);
  const next = new Map<number, number>();
  const points = new Map<number, MergePoint>();

  const at = (column: number, row: number) => {
    const index = row * columns + column;
    const known = field[index]!;
    if (!Number.isNaN(known)) return known;
    const value = join(sorted, left + column * CELL, top + row * CELL);
    field[index] = value;
    return value;
  };

  const cross = (column: number, row: number, edge: Edge) => {
    const c = edge === RIGHT ? column + 1 : column;
    const r = edge === BOTTOM ? row + 1 : row;
    const down = edge === LEFT || edge === RIGHT;
    const key = (r * columns + c) * 2 + Number(down);
    if (!points.has(key)) {
      const from = at(c, r);
      const to = down ? at(c, r + 1) : at(c + 1, r);
      const share = (from / (from - to)) * CELL;
      points.set(key, [
        left + c * CELL + (down ? 0 : share),
        top + r * CELL + (down ? share : 0),
      ]);
    }
    return key;
  };

  const visit = (column: number, row: number) => {
    const shape =
      Number(at(column, row) < 0) |
      (Number(at(column + 1, row) < 0) << 1) |
      (Number(at(column + 1, row + 1) < 0) << 2) |
      (Number(at(column, row + 1) < 0) << 3);
    for (const [from, to] of SEGMENTS[shape]!)
      next.set(cross(column, row, from), cross(column, row, to));
  };

  for (let row = 0; row < rows - 1; row += BLOCK) {
    for (let column = 0; column < columns - 1; column += BLOCK) {
      const middle = join(
        sorted,
        left + (column + BLOCK / 2) * CELL,
        top + (row + BLOCK / 2) * CELL,
      );
      if (Math.abs(middle) > BLOCK_SPAN) continue;
      const lastRow = Math.min(row + BLOCK, rows - 1);
      const lastColumn = Math.min(column + BLOCK, columns - 1);
      for (let r = row; r < lastRow; r++)
        for (let c = column; c < lastColumn; c++) visit(c, r);
    }
  }

  const loops: MergePoint[][] = [];
  for (const start of [...next.keys()]) {
    const loop: MergePoint[] = [];
    let key: number | undefined = start;
    while (key !== undefined && next.has(key)) {
      loop.push(points.get(key)!);
      const following: number = next.get(key)!;
      next.delete(key);
      key = following;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

export const mergePath = (loops: readonly MergePoint[][]) =>
  loops
    .map(
      (loop) =>
        `M${loop.map(([px, py]) => `${px.toFixed(2)} ${py.toFixed(2)}`).join("L")}Z`,
    )
    .join("");
