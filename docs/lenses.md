# Lenses

`mountGlass(options)` fits a refraction lens to every element that matches `selector`, keeps it fitted as the page changes, and returns a function that removes everything.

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

In React, render `<GlassEngine options={options} />` from `@omerdlw/glass/react`. Keep `options` the same object between renders: a new one mounts the engine again.

## Options

| Option | Meaning |
| --- | --- |
| `selector` | Which elements are glass |
| `materials` | Named [materials](materials.md) |
| `material(element)` | The name of the element's material, or `null` for no lens |
| `skip` | Selector for elements the engine leaves alone |
| `lazy` | Selector for elements that get no lens until they are woken |
| `wake` | Selector for a host whose lazy elements are woken when the pointer enters it |
| `active` | Attribute that also wakes the lazy elements inside the element that has it |
| `live` | Attribute that marks an element as ready, see [Ready elements](#ready-elements) |
| `attributes` | Attributes whose change makes the engine read an element again |
| `hold` | Pauses the full fit during a resize, described below |
| `gain` | Attribute holding how much of its bend a surface shows, from 0 to 1 |
| `store` | `localStorage` key under which up to 64 finished maps are kept |
| `lit` | Attribute the engine sets on an element while it has a lens |
| `light` | Turns the light per surface, see [Light](materials.md#light) |
| `vars` | The names of the CSS variables, described below |

Elements smaller than 16 px on either side get no lens.

## Ready elements

The engine writes to an element only once it is ready, so that it never changes server-rendered HTML before React takes it over. An element rendered by React is ready when React has attached to it. Any other element is ready when it has the `live` attribute, so without React add it in your HTML:

```html
<div class="glass" data-glass-live>…</div>
```

## Variables

| Name | Direction | Meaning |
| --- | --- | --- |
| `lens` | Written | The value for `backdrop-filter` |
| `tone` | Read by CSS | Your own filter functions, placed before the lens |
| `bend` | Read | Replaces the material's `bend` for this element |
| `bezel` | Read | Replaces the width of the rim, in px |
| `bezelShare` | Read | Limits `bezel` to this share of the element's shorter side |
| `stain` | Read | Strength of the stain, from 0 to 1 |
| `paper` | Read by the filter | Colour of the stain |
| `glint(name)` | Read by the filter | Colour of the edge light; `name` is the element's `data-glint` |
| `lightTurn`, `lightX`, `lightY` | Written | Direction of the light, see [Light](materials.md#light) |

## Holding a lens while its element animates

`hold: { attribute: "data-resizing", mode: "track" }` lets the app pause the
full fit while an element is being resized frame by frame. While the attribute
sits on the element or any ancestor, a resize only moves the lens geometry to
the new size: no style or layout reads, no new maps, no lens rebuild. When the
attribute goes away the element gets one full fit. `mode: "frost"` drops the
lens to your CSS fallback for the duration instead. The attribute's own value,
`"track"` or `"frost"`, overrides `mode` for that element.

## Browser support

Refraction needs a Chromium browser, which supports SVG filters in `backdrop-filter`. Elsewhere the engine writes no lens and your CSS fallback shows.
