# CLAUDE.md

Project rules. See `README.md` for the file layout, controls and the full list of debug URL options.

## Browser support

We support browser versions up to one year old. Web APIs available in every major browser (Chrome, Edge, Firefox, Safari, including iOS) for at least a year can be used without a fallback or polyfill. Don't add workarounds for older versions, or flag their absence in code review.

## Setup and deploy

- Use Node.js 22 or newer.
- Three.js is an npm dependency, pinned in `package.json` (r170).
- Pushes to `main` deploy automatically to Cloudflare.

## Look and sound

- All surfaces are matte: diffuse-only `MeshLambertMaterial`, no reflections. (Goob is the exception: it's glossy, see `src/goob/goobMaterial.js`.)
- Surface textures and bump maps are generated in code, in `src/render/surfaces.js`.
- Sound is all synthesized, in `src/core/sound.js`.

## Testing

- Headless tests should use `?quality=low`.
- Run `?perf` in real time, not with a virtual-time budget.
