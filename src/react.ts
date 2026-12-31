"use client";

import { useEffect } from "react";
import { mountGlass, mountTouch } from "./index.js";
import type { GlassOptions, TouchOptions } from "./options.js";

export function GlassEngine({ options }: { options: GlassOptions }): null {
  useEffect(() => mountGlass(options), [options]);
  return null;
}

export function LiquidTouch({ options }: { options: TouchOptions }): null {
  useEffect(() => mountTouch(options), [options]);
  return null;
}
