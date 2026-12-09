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
- `src/core` — geometry, base shapes, stack evaluation, document parsing, SVG export.

### Geometry model (`src/core/geometry.ts`)
Everything modifiers touch is plain path data: `Geometry = Piece[]`, `Piece = Subpath[]`, a `Subpath` is a start point plus `L`/`C` segments. A **Piece renders as one `<path>`** (so holes inside a piece work); duplicating modifiers append new pieces rather than merging subpaths, so overlapping copies don't cancel each other's fill. Base shapes (`rect`, `ellipse`, `polygon`, `path` in `shapes.ts`) are converted via `shapeToGeometry` before the stack runs.

### Modifier stack
- `evaluateStack(shape, modifiers)` (`core/evaluate.ts`) runs enabled modifiers top to bottom; unknown types are skipped. Output is in the object's **local** space; the object's `x`/`y`/`rotation` are applied afterwards as an SVG `transform` (`objectMatrix`, `objectTransformAttr`).
- A modifier is a `ModifierDef` built with `defineModifier` (`modifiers/types.ts`): `defaults(bbox)`, a pure `apply(geometry, params)`, a declarative `fields` list from which the properties panel UI is generated, and an optional `gizmo` (draggable on-canvas handle in local coordinates).
- Adding a modifier: new file in `src/modifiers/`, add it to `MODIFIERS` in `modifiers/index.ts`, optionally an icon in `src/ui/icons.tsx`. Persisted params are validated against `fields` (min/max/integer/options) in `parseModifier`, so every persisted param must be declared as a field.
- Duplicating modifiers must respect `MAX_PIECES` / `safeCount` so stacked arrays can't freeze the tab.
- "Apply" (`store.applyModifier`) bakes the stack up to and including that modifier into a `path` shape; disabled modifiers above it are kept.

### State and persistence (`src/state/store.ts`)
- All document edits go through `change(recipe, key?)` (immer `produce`). Pass a `key` to coalesce edits into one undo step: keys starting with `drag:` always merge with the previous edit of the same key; other keys merge only within `COALESCE_MS`. Don't mutate `doc` any other way or undo/autosave break.
- Autosave writes the doc to `localStorage` (`svg-tide:document:v1`) 300 ms after changes; on load it falls back to `demoDoc()`.
- Anything loaded from storage or a project file goes through `parseDoc` (`core/document.ts`), which treats input as untrusted: clamps numbers, caps object/modifier counts, regenerates ids, drops malformed parts. Extend it when adding document fields.

### Tests
`src/core/core.test.ts` covers geometry, shapes, every modifier, `parseDoc` and `exportSvg`; some tests iterate over `MODIFIERS`, so a new modifier is exercised automatically.
