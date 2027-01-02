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

Every push to master deploys to GitHub Pages (`.github/workflows/deploy.yml`) if the tests and the build pass, and is live about two minutes later. Pushing a tag matching `*.*.*` and starting the workflow by hand do the same. `npm run release` (release-it) is only for a new version number: it creates the version tag and GitHub release.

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

### Selection and groups (`core/group.ts`)
- The store keeps `selectedIds`. Use `onlySelected`/`useSelectedObject` for what works on a single object (handles, panels, points): they give nothing when several are selected. `toMove`/`useToMove` give what is moved and scaled together: the selected objects without the hidden ones, unless all are hidden.
- Several objects are moved and scaled by `moveTogether` and `scaleTogether`, applied with `store.placeSelected`. Both split them by plane (`byPlane`): the ones on one wall, floor or ceiling keep their places on it as if it were one surface, whatever their `scale` says about their distance. On different planes one object of each leads, and goes where the canvas takes it. When one can't go on (`carry` gives null) all of them stop at the furthest part of the way that works.
- Scaling several objects changes `scale` and position, never the shape, so that outlines, modifiers and effects follow. It is the same in all directions, because a rotated object can't be stretched along the canvas.
- `groupFrame` is the box with the handles: on the shared plane (`spot`), or on the canvas for mixed planes and when a corner would come too close to the viewer.

### Modifier stack
- `evaluateStack(shape, modifiers)` (`core/evaluate.ts`) runs enabled modifiers top to bottom; unknown types are skipped. Output is in the object's **local** space; the object's `x`/`y`/`rotation` are applied afterwards as an SVG `transform` (`objectMatrix`, `objectTransformAttr`).
- A modifier is a `ModifierDef` built with `defineModifier` (`modifiers/types.ts`): `defaults(bbox)`, a pure `apply(geometry, params)`, a declarative `fields` list from which the properties panel UI is generated, and optionally a `gizmo` (draggable on-canvas handle in local coordinates) and a `depthHandle` (see Perspective).
- Adding a modifier: new file in `src/modifiers/`, add it to `MODIFIERS` in `modifiers/index.ts`, optionally an icon in `src/ui/icons.tsx`. Persisted params are validated against `fields` (min/max/integer/options) in `parseModifier`, so every persisted param must be declared as a field.
- Duplicating modifiers must stay within `MAX_PIECES` and `MAX_POINTS` so stacked arrays or long texts can't freeze the tab: size the count with `safeCount(count, geometry)` and build copies with `addCopies`, which also stops at the point limit when numbered copies grow ("1" → "19999").
- **Numbering** (`#` in a text): `apply` gets a third argument, `copy(i)`, the modifier's input as copy number i would see it. A duplicating modifier must fill copy i from `copy(i)` but measure all placement (bounds, centres) from `geometry` (copy 0), so wider numbers land on the same slots. For numbered text, `evaluateStack` re-runs the stack above the duplicator per copy and continues the count through nested duplicators in output order; for everything else `copy` just returns the input, so there is no extra cost. Mirror deliberately does not count.
- "Apply" (`store.applyModifier`) bakes the stack up to and including that modifier into a `path` shape; disabled modifiers above it are kept.

### Perspective (`core/perspective.ts`, `core/project.ts`, `core/projective.ts`)
- `doc.perspective` is shared by the whole document: `points: 1` uses `x`/`y` and a view distance, `points: 2` uses `left` and `right` on the horizon `y` (`y` is shared; the rest each kind keeps for itself). `enabled` controls the guides, snapping and which fields and handles are offered; shapes are drawn in perspective either way.
- An object is on a `plane`: `"page"` (faces the viewer), `"floor"` (a floor below the horizon, a ceiling above it; depth goes straight up or down), with one point `"side"` (a wall along the view: the left one to the left of the vanishing point, otherwise the right one; depth goes straight out from it, into the room), or with two points a wall that runs to the `"left"` or `"right"` point while its depth goes to the other one. With one point `"left"` and `"right"` are kept but count as the page, and with two `"side"` counts as `"left"`, so ask `planeIn(perspective, plane)` and not `o.plane` when it matters. `planeAt` works all of them out from three directions in the viewer's coordinates (`axesOf`); a new kind of plane belongs there.
- Floors and side walls are the same thing, turned a quarter: `roomAxis(plane)` gives the axis on which the horizon or the vanishing point is their edge. Which one it is (floor or ceiling, left or right) depends on what side of the edge the object is. Use it instead of asking for `"floor"`.
- The origin of an object is always seen at `x`/`y`, and `scale` says how much smaller it is there. So change position with `slide`, `drag`, `nudge` or `moveTo`, not by assigning `x`/`y`: along a wall or floor the scale changes too. With two points objects with depth can't be flat on the page, so `store.change` puts them on a wall (`putOnWalls`). On a floor or ceiling the horizon is the end of the plane, and on a wall the line straight through its vanishing point: `canMoveTo` says if a position is on this side of it, and `clearOfEdge` moves the start of something new away from it, or a shape that `moveToPlane` would turn into a line. `moveToPlane` turns shapes but keeps the looks of drawn paths (of a smooth spline only its points).
- `poseOf(perspective, object)` converts between local, drawn and canvas coordinates. The canvas and the overlay must use it for pointers and handles: an object's SVG transform alone is not enough on a wall or floor. When dragging, move the spot that `heldAt` gives and not the one under the pointer: what is seen behind something tall can be far away on its plane.
- New shapes come from `shapeOnPlane` (`ui/drawnShape.ts`). It puts the origin of a shape that reaches far into the distance closer to its nearest corner, because everything much nearer than the origin is cut off.
- What is drawn point by point (Pen, Curve, Line) is placed by `placeOn`: the points stay where they are seen on the canvas and are only converted to the plane at the end, so the preview is the same `drawnPath`. While drawing, `afterOthers` keeps each next point on the plane of the others and `startOn` lets the second one decide on which side of the horizon the first one is. The origin is in the middle of what is seen and the scale is 1 there, so it is the same as something drawn on the page that `moveToPlane` put there later.
- An outline is as thick all around, as `thicknessOf` says: as things are halfway between its nearest and furthest point as they are seen (the average distance would make it disappear when one end is far away), but at most as thick as on the page, or as its average distance gives when that is more, because one end can come very close or be behind the viewer. Every piece is measured on its own, also the sides and copies. Don't lower `Scene.scale` for that: all pieces share it, so the ones further away would lose their outline.
- `aim` gets `on` for a point that has to stay on a plane; `snapToPerspective` then only offers the two directions of that plane.
- Modifiers never see the perspective. Extrude and Array's `offsetDepth` only set `depth` (`near`, `far`, shading) on the pieces with `withDepth`; outlines stay at the size they have on the page. Modifiers that rebuild subpaths must keep it (`{ ...sub, … }`).
- **Sides** (`core/sides.ts`): a side of an extruded shape is known by the edge of the base shape that it stands on. `shapeToGeometry` numbers the edges in `Subpath.edges` (one number per segment, the closing line included; 2.5 is the rounded corner after edge 2; without numbers all of it is edge 0, as for text and ellipses). Modifiers that rebuild subpaths must pass them on (`resample` does). Extrude's `sides` param says which ones are hidden or have their own fill, and ends up in `depth.sides`. Add and remove the points of a path with `addPoint` and `dropPoint`, which renumber it.
- Picking sides on the canvas is UI state in the store (`sidePick`, read it with `sidePickOf`). `SidePicker` draws them with the `sideOf` argument of `projectGeometry`, which gives every side as a piece with its key.
- `projectGeometry` applies perspective as the last step, after the whole stack, so depth and any other modifier combine in any order. `drawnGeometry(o, doc.perspective)` is the stack plus this step: use it for what the viewer sees, and `evaluateStack` for what modifiers work on. "Apply" bakes the unprojected pieces, so they keep following the vanishing point.
- What is visible and what covers what is worked out in the object's own plane, which is the same for every kind: only the spot straight in front of the viewer (`Scene.vanishing`) and their distance to the plane matter. That distance is below 0 on a floor or side wall, whose depth comes towards the viewer's eyes, and a face can go past them, so `Face` keeps signed heights (`from`, `to`) next to distances (`near`, `far`).
- Points are placed on the page last: facing the viewer by shrinking towards the vanishing point, otherwise as `Lifted` points that keep their weight (`liftTo`, `seePiece` in `core/projective.ts`), which also cuts off what is beside or behind the viewer.
- `projectGeometry` splits outlines at corners, silhouettes and self-crossings into walls, drops the ones facing away (unless a hidden side shows the inside), and paints everything back to front. `compareFaces` must only order faces that overlap on the page: an order made up for others can contradict the real ones. It does order faces at different depths without checking that, which is quick; only when the orders go round in a ring does `sortGroup` drop the ones between faces that don't overlap (`overlaps`). Sides count towards `MAX_PIECES` and `MAX_POINTS`; the nearest shapes get theirs first and the rest stay flat. Its output carries `side` (shading amount and light) and `strokeScale`, which `piecePaint` turns into fill and stroke width for canvas and export.
- Points that are drawn or dragged, and the corners of shapes, go through `aim` in `Canvas`: corners of other objects first (`core/corners.ts`, with or without perspective; found in the object's own plane, because a right angle on a floor can look almost straight), then edges and the guides. `snapToPerspective` is where they snap to those; `guidesThrough` lists the directions edges can have at a point, and `vanishingPoints` the points themselves.
- A dragged object snaps with `moveAgainst` (`core/edges.ts`): first `moveToCorner` (`core/corners.ts`), its own corners, near and far, against those of the objects that stay, then `moveToEdge`, the corners of one on the straight edges of the other. Neither the spot that touches nor the one under the pointer moves further than the reach, because far off on a floor a few pixels can be a long way.
- `slideOnto` slides an object along its plane until two of its points, at some depth, are each seen on a line. That is linear on every plane, so all snapping of objects goes through it: a corner on a corner (`bringTo`) is one point on two lines, and an edge that slides keeps running to the same vanishing point.
- Points land on edges with `landOnEdge`, also from `aim`, which weighs it against the guides. Edges catch from less far than corners (`EDGE_REACH`), because they are everywhere. What is lit on the canvas are the `Mark`s that all of these return.
- A modifier with a `depthHandle` gets an on-canvas handle that slides the way depth goes (`DepthLine`: towards the vanishing point, or straight up, down or sideways without an end; `ui/depthHandles.ts`, `data-handle="depth"`, `store.setDepth`). Without an Extrude there is one that adds it, and a drawing flat on the page gets one for each plane it can move to. `placeDepthHandles` places them all together, so that they don't cover each other.

### Effects (`src/effects`)
- An object's `effects` list (same item shape as a modifier, `EffectInstance`) never touches geometry: `buildFilter` (`effects/filter.ts`) chains each enabled effect's SVG filter primitives (`fx0`, `fx1`, … each reading the previous result) into one `<filter>` on the object's inner `<g>`. `objectFilter` (`core/evaluate.ts`) is shared by the canvas and `exportSvg`, so both render the same filter.
- Number fields with the suffix `px` are lengths: `buildFilter` multiplies them by the object's `scale`, so an effect's `build` and `extent` get them as they are seen.
- The filter region is in the object's local units (`userSpaceOnUse`) and padded by each effect's `extent`, because SVG clips filters to a box that would cut off large blurs and far shadows. A new effect must report how far it can paint.
- Adding an effect: new file with `defineEffect`, add it to `EFFECTS` in `effects/index.ts`, icon in `EFFECT_ICONS`. Params are validated against `fields` like modifiers; `color` fields must be `#rrggbb`.
- The modifier and effect lists share one panel component (`ui/ModifierStack.tsx`, configured per list) and the store's `updateItem`/`removeItem`/`duplicateItem`/`moveItem`, which take the list name.

### Touch and small screens
- `useFingers` (`ui/useFingers.ts`) turns fingers on the canvas into the same press, move and release as the mouse (`onPointerDown` and so on in `Canvas`, which get a copy of the event). A finger does nothing until it has moved a bit or is lifted, because a second one can follow for zooming; `interrupt` takes back what the first one started by then. With the Pen, Curve and Text tools the press comes when the finger is lifted.
- What a finger gets hold of is decided in `reach` (`handleNear`, `objectNear`), not by what is under it. Everything that can be dragged on its own needs to be in the `HANDLES` selector. The whole drag is moved by the distance to the handle, so that it doesn't jump.
- Nothing on the canvas may need a key, a double-click or hovering only: `TouchBar` has buttons for those, and `ui/actions.ts` what they share with the shortcuts. `store.picksMore` is the Shift key of a finger.
- Tailwind variants in `tailwind.config.js`: `coarse:` (used with a finger: bigger targets), `compact:` (a phone: the panel in tabs, `store.panel` is the open one), `tall:` (a phone held upright) and `stacked:` (top bar in two rows). Text that mentions keys or clicks goes in a `Hint`, or a `coarse:hidden` part. Text fields need at least 16 px on touch, or an iPhone zooms in on them.
- A tap also clicks what has come under the finger by the time it is lifted, so the canvas cancels its `touchstart`. That also takes away the double-click of a stylus, which has touch events but otherwise goes the way of the mouse, so `useFingers` finds the double taps of both; for a double tap the `TouchBar` ignores taps shortly after one on the canvas.
- `setViewport` keeps the whole artboard in sight when the canvas changes size, if it was before, and otherwise what is selected.

### State and persistence (`src/state/store.ts`)
- All document edits go through `change(recipe, key?)` (immer `produce`). Pass a `key` to coalesce edits into one undo step: keys starting with `drag:` always merge with the previous edit of the same key; other keys merge only within `COALESCE_MS`. Don't mutate `doc` any other way or undo/autosave break.
- `startHold`/`endHold` go around an edit that can take a while or be cancelled, like dragging or typing in a `NumberField`: edits with the same key are one undo step until it ends, and `endHold(false)` puts everything back.
- Autosave writes the doc to `localStorage` (`svg-tide:document:v1`) 300 ms after changes; on load it falls back to `demoDoc()`.
- Anything loaded from storage or a project file goes through `parseDoc` (`core/document.ts`), which treats input as untrusted: clamps numbers, caps object/modifier counts, regenerates ids, drops malformed parts. Extend it when adding document fields.

### Tests
`src/core/core.test.ts` covers geometry, shapes, every modifier, `parseDoc` and `exportSvg`; some tests iterate over `MODIFIERS`, so a new modifier is exercised automatically.
