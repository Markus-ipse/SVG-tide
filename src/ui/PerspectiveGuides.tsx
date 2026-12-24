import { Perspective, GuideLine, depthScale } from "../core/perspective";
import { Vec, add, lerp, scale } from "../core/vec";

/** Colour of everything that belongs to the perspective, handles included. */
export const PERSPECTIVE = "#2563eb";
const FAR = 100000;
/** Rays along the artboard's longest side, and how many depth steps to draw. */
const RAYS = 12;
const FRAMES = 6;

/** Points spread evenly along the edge of the artboard, for the rays to hit. */
function borderPoints(width: number, height: number): Vec[] {
  const step = Math.max(width, height) / RAYS;
  const across = Math.max(1, Math.round(width / step));
  const down = Math.max(1, Math.round(height / step));
  const points: Vec[] = [];
  for (let i = 0; i <= across; i++) {
    const x = (i / across) * width;
    points.push({ x, y: 0 }, { x, y: height });
  }
  for (let i = 1; i < down; i++) {
    const y = (i / down) * height;
    points.push({ x: 0, y }, { x: width, y });
  }
  return points;
}

/**
 * The one-point grid: rays to the vanishing point, the horizon, and frames
 * that show how equal steps in depth shrink. Drawn over the artwork so it
 * stays readable on filled shapes; it is never exported.
 */
export function PerspectiveGuides({
  perspective,
  width,
  height,
  zoom,
  interactive,
}: {
  perspective: Perspective;
  width: number;
  height: number;
  zoom: number;
  /** Whether the vanishing point can be dragged (select tool). */
  interactive: boolean;
}) {
  const px = 1 / zoom;
  const { x, y, distance } = perspective;
  const rays = borderPoints(width, height)
    .map((p) => `M${x} ${y}L${p.x} ${p.y}`)
    .join("");
  const step = Math.max(width, height) / 4;
  const frames = Array.from({ length: FRAMES }, (_, i) => {
    const k = depthScale(step * (i + 1), distance);
    const a = lerp({ x, y }, { x: 0, y: 0 }, k);
    const b = lerp({ x, y }, { x: width, y: height }, k);
    return `M${a.x} ${a.y}H${b.x}V${b.y}H${a.x}Z`;
  }).join("");
  return (
    <g data-testid="perspective-guides">
      <clipPath id="artboard-clip">
        <rect width={width} height={height} />
      </clipPath>
      <g
        clipPath="url(#artboard-clip)"
        fill="none"
        stroke={PERSPECTIVE}
        strokeWidth={px}
        pointerEvents="none"
      >
        <path d={rays} strokeOpacity={0.22} />
        <path d={frames} strokeOpacity={0.22} />
        <line x1={0} y1={y} x2={width} y2={y} strokeOpacity={0.7} />
      </g>
      <g
        data-vanishing=""
        style={{
          cursor: "move",
          pointerEvents: interactive ? undefined : "none",
        }}
      >
        <title>Vanishing point: drag to move (Shift: along one axis)</title>
        <circle cx={x} cy={y} r={12 * px} fill="transparent" />
        <circle
          cx={x}
          cy={y}
          r={6 * px}
          fill="#fff"
          stroke={PERSPECTIVE}
          strokeWidth={2 * px}
        />
        <circle cx={x} cy={y} r={2 * px} fill={PERSPECTIVE} />
      </g>
    </g>
  );
}

/** The guides the pointer is snapped to right now. */
export function SnapGuides({
  guides,
  zoom,
}: {
  guides: GuideLine[];
  zoom: number;
}) {
  const px = 1 / zoom;
  return (
    <g
      stroke={PERSPECTIVE}
      strokeWidth={1.25 * px}
      strokeDasharray={`${5 * px} ${4 * px}`}
      pointerEvents="none"
    >
      {guides.map(({ from, dir }, i) => {
        const a = add(from, scale(dir, -FAR));
        const b = add(from, scale(dir, FAR));
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
    </g>
  );
}
