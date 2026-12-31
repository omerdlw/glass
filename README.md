# @omerdlw/glass

Liquid glass for the DOM: refraction lenses fitted to live elements.

[![npm](https://img.shields.io/npm/v/@omerdlw/glass.svg)](https://www.npmjs.com/package/@omerdlw/glass)
[![CI](https://github.com/omerdlw/glass/actions/workflows/ci.yml/badge.svg)](https://github.com/omerdlw/glass/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Documentation](#documentation) · [Changelog](CHANGELOG.md) · [npm](https://www.npmjs.com/package/@omerdlw/glass)

## Features

- **Refraction from optics.** Snell's law, chromatic spread, edge light and frost, set per material.
- **Fitted to live elements.** Lenses follow size and attribute changes; their maps are drawn in a WebAssembly worker and cached.
- **Surfaces that join.** Several surfaces can flow into one another like drops.
- **Touch.** Spring-driven press, hover, stretch and glow.
- **No design inside.** No CSS, colours, class names or materials; the app passes all of them.

## Installation

```bash
npm install @omerdlw/glass
```

React 19 is an optional peer dependency, needed only for `@omerdlw/glass/react`.

Refraction needs a Chromium browser, which supports SVG filters in `backdrop-filter`. Elsewhere your CSS fallback shows.

## Usage

```ts
import { defineMaterials, mountGlass } from "@omerdlw/glass";

const stop = mountGlass({
  selector: ".glass",
  materials: defineMaterials({
    base: {
      ior: 1.52,
      abbe: 28,
      bezel: { share: 0.25, min: 4, max: 20 },
      reach: 2,
      bend: 1,
      frost: { small: 2, large: 4 },
      edge: { gain: 1.45, blur: 1.5 },
    },
  }),
  material: (element) => (element.classList.contains("glass") ? "base" : null),
  skip: ".glass-off",
  lazy: "[data-glass-lazy]",
  wake: "[data-glass-wake]",
  active: "data-active",
  live: "data-glass-live",
  attributes: ["class", "data-glass"],
  store: "app:glass-maps",
  vars: {
    lens: "--glass-lens",
    tone: "--glass-tone",
    bend: "--glass-bend",
    bezel: "--glass-bezel",
    bezelShare: "--glass-bezel-share",
    stain: "--glass-stain",
    paper: "--page",
    glint: (name) => (name ? `--glass-glint-${name}` : "--glass-glint"),
  },
});
```

The engine writes the filter to `vars.lens` on each element, with your tone filter in front. Your CSS applies it:

```css
.glass {
  --glass-tone: saturate(1.4);
  background: rgb(255 255 255 / 0.2); /* the fallback outside Chromium */
  backdrop-filter: var(--glass-lens, blur(12px));
}
```

Elements that React does not render also need the `live` attribute, here `data-glass-live`. In React, use `<GlassEngine options={options} />` from `@omerdlw/glass/react`.

## Documentation

| Document | Covers |
| --- | --- |
| [Lenses](docs/lenses.md) | `mountGlass`, its options and CSS variables |
| [Materials](docs/materials.md) | Optics, frost and light |
| [Joined surfaces](docs/joined-surfaces.md) | `mountMerge` |
| [Touch](docs/touch.md) | `mountTouch` and springs |
| [Architecture](docs/architecture.md) | How lenses are made, WebAssembly and the fallback |

## Development

```bash
npm install
npm run verify
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the workflow and releases.

## Ecosystem

These projects are developed together and share their tools and release process.

| Project | Role |
| --- | --- |
| [`@omerdlw/core`](https://github.com/omerdlw/core) | Microkernel and declarative UI modules for React apps |
| [`@omerdlw/ui-sdk`](https://github.com/omerdlw/ui-sdk) | React components with an open look and motion |
| [`@omerdlw/glass`](https://github.com/omerdlw/glass) | Liquid glass refraction for the DOM |
| [`@omerdlw/motion`](https://github.com/omerdlw/motion) | Animation library for the web |
| [Guffin](https://github.com/omerdlw/guffin) | Film and series diary, built on the packages |
| [EQuakes](https://github.com/omerdlw/equakes) | Live earthquake map and archive, built on the packages |

## License

[MIT](LICENSE) © Ömer Deliavcı
