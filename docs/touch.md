# Touch

`mountTouch(options)` makes surfaces answer the pointer: they swell on hover, press, stretch after the finger and glow under it. It returns a function that removes the listeners and everything written.

```ts
import { feel, mountTouch } from "@omerdlw/glass";

const stop = mountTouch({
  selector: ".glass-button",
  field: "input, textarea",
  off: ":disabled",
  feel: { press: feel(700, 0.8), hover: feel(300, 1) },
  grow: { hover: 1, press: 2 },
  glow: {
    flag: "data-glow",
    x: "--glow-x",
    y: "--glow-y",
    r: "--glow-r",
    a: "--glow-a",
    wash: "--glow-wash",
  },
});
```

In React, render `<LiquidTouch options={options} />` from `@omerdlw/glass/react`, with a stable `options` object.

## Options

| Option | Meaning |
| --- | --- |
| `selector` | Which elements respond |
| `field` | Elements that press but do not stretch after the pointer |
| `off` | Elements that do not respond |
| `surface` | `{ root, target }`: inside `root`, elements matching `target` respond too |
| `feel` | Springs for a mouse or pen press and for hover |
| `grow` | Pixels added on each side on hover and on press |
| `glow` | The attribute and variables the glow is written to |

A finger uses springs and sizes of the engine's own, chosen by the size of the element. Space and Enter press the focused element from its middle, without a glow. An element inside a clipping parent does not grow past it.

## Drawing the glow

While an element glows it has the `flag` attribute, and the engine writes its centre (`x`, `y`), radius (`r`), opacity (`a`) and the strength of an even wash (`wash`). Drawing it is up to your CSS:

```css
.glass-button[data-glow]::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  opacity: var(--glow-a);
  background: radial-gradient(circle var(--glow-r) at var(--glow-x) var(--glow-y), white, transparent);
}
```

An element that has a `background-image` does not glow. When the user prefers reduced motion, nothing moves or glows.

## Springs

| Export | Meaning |
| --- | --- |
| `feel(stiffness, ratio)` | A spring's stiffness and damping, from its damping ratio; 1 does not overshoot |
| `spring(x)` | The state of a spring at rest at `x` |
| `drive(goals, draw, instant)` | Runs springs until they rest; returns `wake` and `stop` |
| `oscillate(x, v, to, feel, dt)` | One exact step of a spring, as `[x, v]` |
| `reducedMotion()` | The media query for reduced motion |
| `clamp(value, min, max)` | `value` within the limits |
