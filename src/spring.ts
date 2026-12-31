import { oscillate } from "./math.js";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export interface Spring {
  v: number;
  x: number;
}

export interface Feel {
  damping: number;
  stiffness: number;
}

export type Goal = readonly [spring: Spring, to: number, feel: Feel];

export const spring = (x = 0): Spring => ({ v: 0, x });

export const feel = (stiffness: number, ratio: number): Feel => ({
  damping: 2 * ratio * Math.sqrt(stiffness),
  stiffness,
});

export const reducedMotion = () => matchMedia(REDUCED_MOTION_QUERY);

const MOST = 1 / 20;
const STILL = 0.001;

export function drive(
  goals: () => readonly Goal[],
  draw: (dt: number) => void,
  instant: () => boolean,
) {
  let raf = 0;
  let last = 0;

  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, MOST);
    last = now;
    const list = goals();
    if (instant()) {
      for (const [state, to] of list) {
        state.x = to;
        state.v = 0;
      }
    } else {
      for (const [state, to, tone] of list)
        [state.x, state.v] = oscillate(state.x, state.v, to, tone, dt);
    }
    const resting = list.every(
      ([state, to]) => Math.abs(state.v) < STILL && Math.abs(state.x - to) < STILL,
    );
    if (resting) {
      for (const [state, to] of list) {
        state.x = to;
        state.v = 0;
      }
    }
    draw(dt);
    raf = resting ? 0 : requestAnimationFrame(frame);
  };

  return {
    stop: () => cancelAnimationFrame(raf),
    wake: () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
  };
}
