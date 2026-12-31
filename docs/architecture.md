# Architecture

```text
src/
├── refraction/   lenses: fitting, filters, map generation, joined surfaces
├── touch.ts      press, hover, stretch and glow
├── spring.ts     the springs touch runs on
├── options.ts    the options of both engines
└── react.ts      the React components
rust/             the map generator that is compiled to WebAssembly
```

## From element to lens

1. The engine watches the page for elements that match `selector` and reads size, corner radius and variables.
2. It chooses a map for that geometry and material. Maps are cached in memory and in `localStorage`.
3. A missing map is drawn in a worker.
4. The map goes into an SVG filter, and the filter's address is written to the element.

A resize moves the geometry of the lens; a new map is drawn only when the geometry of the rim changes. A change of display density draws the maps again.

## Map generation

The maps are drawn in a worker by WebAssembly built from `rust/`. Where
WebAssembly is blocked (a content security policy without `'wasm-unsafe-eval'`)
or there is no worker, the TypeScript in `src/refraction/maps.ts` draws them, so
a change to the optics goes into both. The pull's curve is the exception: TypeScript works
it out and hands it over.

The binary is committed, embedded in `src/refraction/wasm-binary.ts`: building
and using the package needs no Rust. After changing `rust/`, run
`npm run build:wasm` (needs `rustup target add wasm32-unknown-unknown`), then
`npm run test:maps`, which fails if the two versions drift apart.
