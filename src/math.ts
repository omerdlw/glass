export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

type Tone = { stiffness: number; damping: number };

export function oscillate(
  x: number,
  v: number,
  to: number,
  { stiffness, damping }: Tone,
  dt: number,
): [x: number, v: number] {
  const e = x - to;
  const omega = Math.sqrt(stiffness);
  const zeta = damping / (2 * omega);

  if (Math.abs(zeta - 1) < 1e-6) {
    const decay = Math.exp(-omega * dt);
    const lift = v + omega * e;
    return [to + (e + lift * dt) * decay, (v - omega * lift * dt) * decay];
  }

  if (zeta < 1) {
    const a = zeta * omega;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-a * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    return [
      to + decay * (e * cos + ((v + a * e) / wd) * sin),
      decay * (v * cos - ((a * v + stiffness * e) / wd) * sin),
    ];
  }

  const root = omega * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * omega + root;
  const r2 = -zeta * omega - root;
  const A = (v - r2 * e) / (r1 - r2);
  const B = e - A;
  const e1 = Math.exp(r1 * dt);
  const e2 = Math.exp(r2 * dt);
  return [to + A * e1 + B * e2, A * r1 * e1 + B * r2 * e2];
}
