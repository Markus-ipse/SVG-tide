# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

SVG Tide is a browser-only SVG editor (React 18 + Vite + zustand/immer + Tailwind) built around a non-destructive, Blender-style **modifier stack**. There is no backend. See README.md for the user-facing feature list.

## Commands

```sh
npm run dev                        # Vite dev server (served under /SVG-tide/, see vite.config.ts base)
npm test                           # vitest run (all tests live in src/core/core.test.ts)
npx vitest run -t "mirror"         # run tests whose name matches
npm run lint                       # eslint, --max-warnings 0
npm run ts-check                   # type-check only
npm run build                      # tsc -b && vite build
npm run prettier                   # format src/
```

Deploys to GitHub Pages run when a tag matching `*.*.*` is pushed, or when the workflow is started by hand (`.github/workflows/deploy.yml`); `npm run release` (release-it) creates the version tag and GitHub release. Pushing to master does not deploy.

## Git workflow

In this repo, commit directly to master: no feature branches or PRs. This overrides any global branch-and-PR rule. The pre-commit review, tests, lint and build still run before every commit.

## Architecture

`src/core` and `src/modifiers` must stay React-free. They depend on each other: modifiers use core geometry, and core looks modifiers up in the registry (`getModifier`) to evaluate stacks and parse documents.

- `src/ui` — React components; reads/writes the store.
- `src/state/store.ts` — single zustand store: document, selection, tool, view, undo history, autosave.
- `src/modifiers` — one file per modifier + registry (`index.ts`).
- `src/effects` — one file per effect + registry; React-free like `core` and `modifiers`.
- `src/core` — geometry, base shapes, stack evaluation, document parsing, SVG export.

### Geometry model (`src/core/geometry.ts`)
Everything modifiers touch is plain path data: `Geometry = Piece[]`, `Piece = Subpath[]`, a `Subpath` is a start point plus `L`/`C` segments. A **Piece renders as one `<path>`** (so holes inside a piece work); duplicating modifiers append new pieces rather than merging subpaths, so overlapping copies don't cancel each other's fill. Base shapes (`rect`, `ellipse`, `polygon`, `path`, `spline`, `text` in `shapes.ts`) are converted via `shapeToGeometry` before the stack runs. `path` is frozen geometry (from "Apply" or old documents); the Pen and Curve tools make an editable `spline` (`core/spline.ts`: centripetal Catmull-Rom through its points, per-point `corner`, `smoothness` 0–2), whose points are dragged via `data-point` handles in `SelectionOverlay`, with the selected point in the store's `selectedPoint`.

### Text and fonts (`core/text.ts`, `core/fonts.ts`)
- Text is a `text` shape that `shapeToGeometry` turns into glyph outlines (opentype.js), always **one piece** per text. `x`/`y` is an anchor: the alignment point horizontally, the middle of the cap height vertically, so numbers centre on it.
- Fonts are bundled WOFF files from `@fontsource/*` imported with `?url` (so the URL includes Vite's `/SVG-tide/` base). `main.tsx` awaits `loadFonts()` before the first render because all geometry code is synchronous; a font that fails to load gives empty text rather than an error. Tests register the same files from `node_modules` in `beforeAll`.
- Selection bounds for text come from `textBounds` (glyphs plus line boxes), not the glyphs alone, so the box stays stable while typing.

### Modifier stack
- `evaluateStack(shape, modifiers)` (`core/evaluate.ts`) runs enabled modifiers top to bottom; unknown types are skipped. Output is in the object's **local** space; the object's `x`/`y`/`rotation` are applied afterwards as an SVG `transform` (`objectMatrix`, `objectTransformAttr`).
- A modifier is a `ModifierDef` built with `defineModifier` (`modifiers/types.ts`): `defaults(bbox)`, a pure `apply(geometry, params)`, a declarative `fields` list from which the properties panel UI is generated, and optionally a `gizmo` (draggable on-canvas handle in local coordinates) and a `depthHandle` (see Perspective).
- Adding a modifier: new file in `src/modifiers/`, add it to `MODIFIERS` in `modifiers/index.ts`, optionally an icon in `src/ui/icons.tsx`. Persisted params are validated against `fields` (min/max/integer/options) in `parseModifier`, so every persisted param must be declared as a field.
- Duplicating modifiers must stay within `MAX_PIECES` and `MAX_POINTS` so stacked arrays or long texts can't freeze the tab: size the count with `safeCount(count, geometry)` and build copies with `addCopies`, which also stops at the point limit when numbered copies grow ("1" → "19999").
- **Numbering** (`#` in a text): `apply` gets a third argument, `copy(i)`, the modifier's input as copy number i would see it. A duplicating modifier must fill copy i from `copy(i)` but measure all placement (bounds, centres) from `geometry` (copy 0), so wider numbers land on the same slots. For numbered text, `evaluateStack` re-runs the stack above the duplicator per copy and continues the count through nested duplicators in output order; for everything else `copy` just returns the input, so there is no extra cost. Mirror deliberately does not count.
- "Apply" (`store.applyModifier`) bakes the stack up to and including that modifier into a `path` shape; disabled modifiers above it are kept.

### Perspective (`core/perspective.ts`, `core/project.ts`, `core/projective.ts`)
- `doc.perspective` is shared by the whole document: `points: 1` uses `x`/`y` and a view distance, `points: 2` uses `left` and `right` on the horizon `y` (`y` is shared; the rest each kind keeps for itself). `enabled` controls the guides, snapping and which fields and handles are offered; shapes are drawn in perspective either way.
- With two points an object stands on a `plane`: `"page"` (flat), or a wall that runs to the `"left"` or `"right"` point while its depth goes to the other one. Its origin is always seen at `x`/`y`, and `scale` says how much smaller it is there. So change position with `slide`, `drag`, `nudge` or `moveTo`, not by assigning `x`/`y`: along a wall the scale changes too. Objects with depth can't be flat on the page, so `store.change` puts them on a wall (`putOnWalls`). `moveToPlane` turns shapes but keeps the looks of drawn paths (of a smooth spline only its points).
- `poseOf(perspective, object)` converts between local, drawn and canvas coordinates. The canvas and the overlay must use it for pointers and handles: an object's SVG transform alone is not enough on a wall.
- Modifiers never see the perspective. Extrude and Array's `offsetDepth` only set `depth` (`near`, `far`, shading) on the pieces with `withDepth`; outlines stay at the size they have on the page. Modifiers that rebuild subpaths must keep it (`{ ...sub, … }`).
- `projectGeometry` applies perspective as the last step, after the whole stack, so depth and any other modifier combine in any order. `drawnGeometry(o, doc.perspective)` is the stack plus this step: use it for what the viewer sees, and `evaluateStack` for what modifiers work on. "Apply" bakes the unprojected pieces, so they keep following the vanishing point.
- A wall is first projected as if seen straight on, which is the one-point case (`projectFacing`), and then mapped onto the page as a whole by `mapProjective` (`core/projective.ts`), which also cuts off what is beside or behind the viewer. Visibility and painting order therefore only know one kind of perspective.
- `projectFacing` splits outlines at corners, silhouettes and self-crossings into walls, drops the ones facing away, and paints everything back to front. `compareFaces` must only order faces that overlap on the page: an order made up for others can contradict the real ones. Sides count towards `MAX_PIECES` and `MAX_POINTS`; the nearest shapes get theirs first and the rest stay flat. Its output carries `side` (shading amount and light) and `strokeScale`, which `piecePaint` turns into fill and stroke width for canvas and export.
- `snapToPerspective` is where drawing snaps; `guidesThrough` lists the directions edges can have at a point, and `vanishingPoints` the points themselves.
- A modifier with a `depthHandle` gets an on-canvas handle that slides towards the vanishing point (`ui/depthHandles.ts`, `data-handle="depth"`, `store.setDepth`). Without an Extrude there is one that adds it.

### Effects (`src/effects`)
- An object's `effects` list (same item shape as a modifier, `EffectInstance`) never touches geometry: `buildFilter` (`effects/filter.ts`) chains each enabled effect's SVG filter primitives (`fx0`, `fx1`, … each reading the previous result) into one `<filter>` on the object's inner `<g>`. `objectFilter` (`core/evaluate.ts`) is shared by the canvas and `exportSvg`, so both render the same filter.
- The filter region is in the object's local units (`userSpaceOnUse`) and padded by each effect's `extent`, because SVG clips filters to a box that would cut off large blurs and far shadows. A new effect must report how far it can paint.
- Adding an effect: new file with `defineEffect`, add it to `EFFECTS` in `effects/index.ts`, icon in `EFFECT_ICONS`. Params are validated against `fields` like modifiers; `color` fields must be `#rrggbb`.
- The modifier and effect lists share one panel component (`ui/ModifierStack.tsx`, configured per list) and the store's `updateItem`/`removeItem`/`duplicateItem`/`moveItem`, which take the list name.

### State and persistence (`src/state/store.ts`)
- All document edits go through `change(recipe, key?)` (immer `produce`). Pass a `key` to coalesce edits into one undo step: keys starting with `drag:` always merge with the previous edit of the same key; other keys merge only within `COALESCE_MS`. Don't mutate `doc` any other way or undo/autosave break.
- Autosave writes the doc to `localStorage` (`svg-tide:document:v1`) 300 ms after changes; on load it falls back to `demoDoc()`.
- Anything loaded from storage or a project file goes through `parseDoc` (`core/document.ts`), which treats input as untrusted: clamps numbers, caps object/modifier counts, regenerates ids, drops malformed parts. Extend it when adding document fields.

### Tests
`src/core/core.test.ts` covers geometry, shapes, every modifier, `parseDoc` and `exportSvg`; some tests iterate over `MODIFIERS`, so a new modifier is exercised automatically.
