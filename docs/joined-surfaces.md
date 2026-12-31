# Joined surfaces

One lens for several surfaces, so they can flow into each other like drops:

```ts
import { mountMerge } from "@omerdlw/glass";

const merge = mountMerge(layer, {
  material,
  bend: 1.25,
  vars: {
    lens: "--glass-lens",
    tone: "--glass-tone",
    tint: "--glass-tint",
    glint: "--glass-glint",
  },
});

merge.show([
  { x: 100, y: 0, width: 520, height: 72, radius: 32, reach: 0 },
  { x: 20, y: 0, width: 72, height: 72, radius: 32, reach: 40 },
]);
```

`layer` is an element behind the surfaces, fixed over the whole viewport (it
never moves, so its pixels never shift); it carries the material's CSS
and the surfaces themselves draw no glass. Call `show` with viewport boxes in
every frame something moves, after the animations have written that frame (with
`@omerdlw/motion`, in `frame("render", task)`), or the glass trails behind; it does nothing when nothing did. `reach` is how
far a surface stretches towards its neighbours: ease it to 0 as the surface
comes to rest and the neck thins and snaps. Keep the lens on at rest too:
swapping it for lenses of their own makes the edges flicker.

The outline, the refraction and the edge light are drawn from the same joined
distance field and change in the same frame. Only the pixels along the rim are
computed. `abbe` is the costly part: its seven extra passes run over the whole
area at any size, so many surfaces around a tall one can drop frames. A shape is on
screen one frame after it was measured, so it is drawn one frame ahead; keep
the surfaces in the same order. Outside Chromium the outline still joins. For
clear materials: `frost`, `magnify` and `absorb` are not drawn.
`onShow` hands over the outlines, for a rim of your own.

`merge.close()` removes the lens and the styles it wrote.

## Options

| Option | Meaning |
| --- | --- |
| `material` | The [material](materials.md) of the joined glass |
| `bend` | The strongest `bend` a surface will ask for, default 1 |
| `vars` | Names of the `lens`, `tone`, `tint` and `glint` variables |
| `onShow(loops, blobs, frame)` | Runs with every new shape, in the frame it is shown |

## Surfaces

| Field | Meaning |
| --- | --- |
| `x`, `y`, `width`, `height` | The box, in viewport pixels |
| `radius` | Corner radius |
| `reach` | How far it reaches for its neighbours, in px; 0 never joins |
| `bend` | Multiplies the material's bend for this surface |

`show` returns whether the shape changed since the last call.

## Geometry

The functions behind the outline are exported for drawing or hit testing of your own.

| Function | Returns |
| --- | --- |
| `boxDistance(blob, x, y)` | Signed distance from a point to one rounded box, negative inside |
| `mergeDistance(blobs, x, y)` | Signed distance to the joined shape |
| `traceMerge(blobs)` | The outline, as closed loops of points |
