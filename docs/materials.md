# Materials

A material is the optical description of a kind of glass. `defineMaterials` returns the object it is given and keeps its names as types.

| Field | Meaning |
| --- | --- |
| `ior` | Index of refraction |
| `abbe` | Chromatic spread; 0 turns it off |
| `bezel` | Width of the rim: `share` of the shorter side, between `min` and `max` px. `grow: { from, share, max }` widens it on surfaces whose shorter side is over `from` |
| `reach` | The pull of the rim, in rims |
| `bend` | Multiplies the refraction |
| `frost` | Blur in px: `small` for a shorter side of 48 px or less, `large` from 160 px, blended between; `rim` multiplies it at the edge |
| `edge` | `gain` and `blur` of the edge light |
| `toned` | `false` leaves out your tone filter |
| `profile`, `light`, `absorb`, `magnify`, `dispersion` | Described below |

## Optics

Each material may set `profile` (`thickness` as a share of the rim, `power` of
the squircle height profile; default 1 and 4) and `light` (`angle` in degrees,
0 = from the top, clockwise; `key`, `fill` (opposite side), `focus` (lobe
exponent), `ambient`, `glare` (soft wash from the lit edges), `spread` (its reach in rims);
default −45, 1.45, 0.8, 2, 0.15, 0 (off), 0.8). The rim's pull comes
from Snell's law through that profile at the material's `ior`; the edge light
is Schlick Fresnel at the same tilt times the two directional lobes.

`profile.pull` replaces that curve. `"round"` is a quarter circle,
`1 - sqrt(1 - (1 - t)²)`: strongest at the very rim, where Snell's curve pulls
nothing. A list
of numbers is a curve of your own, evenly spaced from the rim to where the glass
lies flat: 1 looks inwards, -1 outwards, which shows the scene smaller. With
either, `reach` defaults to 1 rim.

`reach` (the rim's pull in rims) is optional: left out, it is the physical peak of
that Snell curve (`thickness` × the curve's maximum), so `ior` and `thickness`
alone set the pull. `absorb` (0..1, default 0) darkens the glass where it pulls,
as thicker glass absorbs more (Beer–Lambert, with the pull as the thickness);
frosted materials only.

`magnify` (default 0) zooms the scene under the glass about its centre by that
fraction (a second, size-independent displacement from one gradient image).
`dispersion: { area }` keeps the three-channel chromatic split only while the
surface is smaller than `area` px² (10% hysteresis): on very large surfaces three
full-area displacement passes cost frames.

Frosted materials frost harder at the rim: a second blur (`frost.rim` × σ,
default 1.5, at most 6px) is laid in where the refraction pulls, so the middle
keeps its clarity.

## Light

`options.light` (`source` as viewport fractions, `range` and `step` in degrees)
turns the light per surface: each is lit from the source point at fit time, and
the engine writes `vars.lightTurn` (degrees from the default angle),
`vars.lightX` and `vars.lightY` (shadow direction, unit) on the element so CSS
can follow.

## Helpers

| Function | Returns |
| --- | --- |
| `bezelFor(material, width, height)` | The width of the rim at a size, in whole px |
| `widestBezel(material)` | The widest rim the material can have |
| `frostFor(material, width, height)` | The blur at a size, in px |
