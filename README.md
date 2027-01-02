# SVG Tide

A browser-based SVG editor with a non-destructive **modifier stack**, in the spirit of Blender's modifiers.

Draw a shape, then stack modifiers on it. The original shape stays editable; the modifiers are re-evaluated top to bottom on every change, so order matters and nothing is baked in until you choose to apply it.

Live: https://markus-ipse.github.io/SVG-tide/

## Modifiers

| Modifier | What it does |
| --- | --- |
| Mirror | Reflect across the X and/or Y axis; drag the axis on the canvas |
| Array | Repeat along a relative and/or fixed offset, also into the page in perspective, with per-copy rotation and scale |
| Radial Array | Repeat around a center point; drag the center on the canvas |
| Transform | Move, rotate and scale everything above it in the stack |
| Extrude | Give the shape depth towards the document's vanishing point, or height on a floor, with shaded sides; "Open front" shows the inside, like a room, and single sides can be hidden or get a colour of their own |
| Round Corners | Soften corners between straight edges |
| Wave | Bend the outline along a sine wave |
| Roughen | Seeded random displacement for a hand-drawn look |

Each modifier can be renamed, disabled, collapsed, duplicated, reordered by dragging, removed, or applied (baked into the shape together with the modifiers above it).

## Drawing in perspective

Press **H** (or the perspective button in the top bar) for one-point perspective: a horizon, a grid and a blue vanishing point you can drag anywhere, also outside the artboard.

- **Depth**: select any shape, text included, and pull its blue handle towards the vanishing point. This adds an Extrude modifier, so the shape stays editable, and its visible sides update when you move the shape or the vanishing point.
- **Rows into the page**: an Array gets a square blue handle on its second copy. Pull it towards the vanishing point, or set **Offset depth** in the panel, to space the copies in depth. Combine it with Offset Y for stairs, or stack a second Array for a grid. Boxes meet exactly when Offset depth equals their Extrude depth.
- **Snapping**: Line, Pen, Curve and dragged path points snap to horizontal, vertical and the vanishing point (on a floor or wall only to its own directions), and to the spot that lines up with the other points of the path. Hold Shift to always follow the nearest guide, Alt to draw freely. They also snap to corners of other objects, see [Editor](#editor).
- **Single sides**: press **Pick on canvas** under Extrude and click a side of the shape, or Shift-click several. Then turn off **Show** (or press Delete) to take it away, like the side of a platform that is open towards the tracks, or give it its own **Side fill**. With "Open front" the end wall can be picked too. The sides stay the same ones when you edit the shape or add other modifiers, and copies from an Array change along. Escape or **Done** ends it.
- **View distance** (in the panel when nothing is selected) sets how fast things shrink with depth.

### Floors and ceilings

Choose **Floor/ceiling** next to **Draw on** in the top bar, with one or two vanishing points. Everything new then lies down: on a floor when you start below the horizon, on a ceiling when you start above it.

- **Lines and paths**: Line, Pen and Curve draw on the floor as well, and snap to its own two directions. They stop just below the horizon. They are drawn as thick as on the page, also when one end is far away, and get thinner when you move them away from you.

- **Height**: the blue handle of a shape on the floor goes straight up, and on a ceiling straight down. The result can be taller than the horizon, like a pillar. "Open front" leaves out the side that faces you: the top of a box you look down into, or the bottom of one that is above eye level.
- **Moving** a shape slides it over the floor. It gets smaller towards the horizon and never crosses it. You can grab a tall shape anywhere.
- **Stacks and stairs**: Offset depth in an Array goes up from the floor. Combine it with Offset Y for stairs.
- **Floor plans**: draw an outline with Pen, Curve or Line on the floor and pull its handle up. Open lines become walls that stand on the drawing. A closed outline becomes a solid block; turn on "Open front" to look down into the room. It also works for a drawing with **Draw on: Front** below the horizon, which has a handle for each way. The drawing itself then keeps its looks, except that smooth curves change slightly, most of all close to the horizon.
- **Drawn on** in the panel moves a shape to a floor or ceiling, or away from it, later. What it is on depends on where it is: drag the horizon past a floor and it becomes a ceiling.

### Side walls

Choose **Side wall** next to **Draw on**, with one vanishing point. New shapes, lines, paths and texts then stand along the view, like windows and signs in a corridor or on a street: on the left wall when you start to the left of the vanishing point, on the right wall when you start to the right of it.

- **Depth**: the blue handle goes straight out from the wall, into the room. Use it for shelves, pillars and steps.
- **Moving** a shape slides it along its wall. It gets smaller towards the vanishing point and never crosses over to the other wall. **Drawn on** in the panel moves it to a wall, or away from it, later.
- **Drawings**: Line, Pen and Curve snap to vertical and the vanishing point here, and stay on their side of it. A drawing made with **Draw on: Front** on one side of the vanishing point can be pulled out from a wall later, with the handle that points straight to the side.

With two vanishing points there are two kinds of wall to draw on, see below.

### Two vanishing points

Choose **2 points** in the top bar to look at a corner instead of a front. Both points sit on one horizon. Drag them closer together for a stronger perspective, further apart for a calmer one. Keep your drawing between them.

- **Draw on** decides where everything new goes: on a wall that runs to the left or the right point, on the floor or ceiling, or flat on the page. **Drawn on** in the panel changes it later.
- **Depth** goes to the other point. A shape that is flat on the page has one blue handle towards each point; the one you pull decides which side the shape becomes. On a floor or ceiling depth is height.
- **Moving** a shape slides it along its wall or floor, so it gets smaller further away. **Scale** in the panel shows how much.
- **Lines and paths** snap to the two directions of what they are drawn on. With **Flat** they are drawn on the page and snap to vertical and both points. Such a path keeps its looks when you give it depth; a smooth curve changes slightly.

### Several objects in perspective

Objects on the same wall, floor or ceiling keep their places on it when you move or scale them together: the box lies there with them, and things further away are seen to move less. Objects on different planes each slide along their own. If one of them can't go further, they all stop.

The guides are never exported. Hiding them keeps the perspective of your shapes.

## Text and numbering

Text is turned into letter outlines, so every modifier works on it (a Wave or Roughen on a heading, for example) and an exported SVG looks the same everywhere. Five free fonts are bundled: Inter (regular and bold), Lora, JetBrains Mono and Pacifico.

Put `#` in a text to number the copies Array and Radial Array make: each copy shows the next number. Start, Step, Wrap after and Digits control the sequence. For a clock face: text `#` with Start 12 and Wrap after 12, then a Radial Array with 12 copies and "Rotate copies" off.

## Effects

Effects change how the finished object looks, after all its modifiers: **Blur**, **Drop shadow**, **Glow** and **Grain** (a noise texture). They live in their own list below the modifiers and can be renamed, disabled, duplicated, reordered and removed the same way; each works on the result of the one above it. A shadow keeps its direction on the page when the object is rotated. All sizes in px shrink and grow with the **Scale** of the object.

Exported SVGs keep the effects as standard SVG filters. Browsers show them as in the editor; design tools such as Figma or Illustrator only partly support SVG filters, so effects may look different or be missing there.

## Editor

- Tools: select/move (V), rectangle (R), ellipse (E), polygon/star (G), line (L), pen (P), curve (S), text (T)
- Pen and Curve: click points, then press Enter, double-click, or click the first point to close the shape. Pen makes sharp corners, Curve a smooth line through the points.
- New shapes, the points of a path and the resize handles snap to the corners of other objects, also those of extruded sides and copies, so that parts drawn separately meet exactly. A blue ring shows the corner. Hold Alt to draw freely.
- An object you drag snaps too: any of its corners can land on a corner of another object, and on a wall or floor it slides along it to get there. Something round goes by the corners of its box, and with several objects selected it is the one you grab that snaps. Hold Alt to move freely. Texts don't snap.
- Where no corner is near, all of these snap to straight edges instead: a line ends exactly on a wall, a side is pulled up to it, and a bench you drag stands right against it. The edge lights up. Two edges at the same time work too, like in between a wall and a floor, and a line that follows a perspective guide ends where that meets the edge. Curves don't catch, except the ones that Wave makes, because those are short straight lines.
- Paths stay editable: select one to drag its points, double-click the outline to add a point, double-click a point to switch between corner (diamond) and smooth (circle), and press Delete to remove the selected point. Smoothness and Closed are in the properties panel.
- Resize and rotate handles act on the original shape; the modifiers follow
- Select several objects: Shift + click them, draw a box around them on the empty canvas (it selects what is completely inside), press Ctrl/Cmd + A, or use Shift and Ctrl/Cmd in the Objects list. Drag one to move them all, or a corner of the box to scale them. Scaling several objects keeps their proportions and changes **Scale** in the panel, so outlines, modifiers and effects follow. Arrow keys, duplicate and delete work on all of them too. Hidden objects are not moved or scaled along.
- Scroll to pan, Ctrl/Cmd + scroll to zoom, Space + drag or middle mouse to pan
- Undo/redo (Ctrl+Z / Ctrl+Shift+Z), select all (Ctrl+A), duplicate (Ctrl+D), delete, arrow keys to nudge
- Number fields work like Blender's:
  - Drag sideways on a field or its label to change the value. Shift makes it finer, Ctrl/Cmd goes in larger, round steps, and Escape or a right-click puts the old value back.
  - Click a field to type. Sums work too, such as `(100+20)/3`, `2*pi` or `1.5^2`. Enter or Tab keeps it, Escape doesn't.
  - Click the arrows at the ends of a field, or press the up and down keys while typing, to change it one step (Shift + key: ten).
- Autosaves to the browser; "Save project" keeps the modifier stacks, "Export SVG" writes a plain SVG with everything applied

### Phones and tablets

- **Two fingers** zoom and move the canvas, also in the middle of drawing a path. One finger on the empty canvas moves it too. Tap the percentage at the top to see the whole artboard again.
- **One finger** selects, moves, resizes and draws like the mouse does. Handles and points catch from further away, and what you drag keeps its distance to your finger.
- **Pen and Curve** put a point where you lift your finger, so you can aim first. Buttons under the drawing take back the last point, close the shape or finish it.
- **Buttons instead of keys**: with something selected there are buttons to duplicate and delete it, and for a point of a path to make it smooth or a corner. With **Select more** on, a tap adds or removes an object, or a side of an extruded shape, and a finger on the empty canvas draws a box around what you want to select.
- On a phone the panel is split into Objects, Settings, Modifiers and Effects. Tap one to open it, and again to close it. Save, open and export are in the menu at the top right.
- What Shift and Alt do while dragging is only there with a keyboard, like drawing without snapping.

## Development

```sh
npm install
npm run dev      # start the editor
npm test         # unit tests for geometry and modifiers
npm run build    # type-check and build
```

### Adding a modifier

A modifier is a pure function from geometry to geometry plus a description of its parameters; the panel UI is generated from that description.

1. Create `src/modifiers/myModifier.ts` using `defineModifier` (`mirror.ts` is a small example, including an on-canvas gizmo).
2. Add it to the list in `src/modifiers/index.ts`.
3. Optionally give it an icon in `src/ui/icons.tsx`.

### Layout

- `src/core`: vectors, path geometry, base shapes, stack evaluation and SVG export (no React)
- `src/modifiers`: one file per modifier, plus the registry
- `src/effects`: one file per effect (each becomes SVG filter primitives), plus the registry
- `src/state`: zustand store with undo history and autosave
- `src/ui`: canvas, selection handles, panels
