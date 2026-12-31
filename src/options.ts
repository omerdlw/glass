import type { Material } from "./refraction/material.js";
import type { Feel } from "./spring.js";

export type GlassHoldMode = "track" | "frost";

export interface GlassOptions {
  selector: string;
  materials: Record<string, Material>;
  material(element: HTMLElement): string | null;
  skip: string;
  lazy: string;
  wake: string;
  active: string;
  live: string;
  attributes: readonly string[];
  hold?: { attribute: string; mode?: GlassHoldMode };
  /** Attribute holding how much of its bend a surface shows, from 0 to 1. */
  gain?: string;
  store: string;
  lit?: string;
  light?: {
    source: { x: number; y: number };
    range: [number, number];
    step: number;
  };
  vars: {
    lens: string;
    tone: string;
    bend: string;
    bezel: string;
    bezelShare: string;
    stain: string;
    paper: string;
    lightTurn?: string;
    lightX?: string;
    lightY?: string;
    glint(name: string | undefined): string;
  };
}

export interface TouchOptions {
  selector: string;
  field: string;
  off: string;
  surface?: { root: string; target: string };
  feel: { press: Feel; hover: Feel };
  grow: { hover: number; press: number };
  glow: { flag: string; x: string; y: string; r: string; a: string; wash: string };
}
