import { Mark } from "../core/edges";
import {
  GuideLine,
  Perspective,
  depthScale,
  vanishingPoints,
} from "../core/perspective";
import { Vec, add, lerp, scale } from "../core/vec";
import { useGrow } from "./useMedia";

/** Colour of everything that belongs to the perspective, handles included. */
export const PERSPECTIVE = "#2563eb";
const FAR = 100000;
/** Rays along the artboard's longest side, and how many depth steps to draw. */
const RAYS = 12;
const FRAMES = 6;
const MAX_RAYS = 40;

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
 * The one-point grid: rays to the vanishing point, and frames that show how
 * equal steps in depth shrink.
 */
function onePointGrid(
  { x, y, distance }: Perspective,
  width: number,
  height: number,
): string {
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
  return rays + frames;
}

/**
 * The two-point grid: rays from both points that meet at equal steps up and
 * down the middle, like the courses of bricks on a corner.
 */
function twoPointGrid(
  { left, right, y }: Perspective,
  width: number,
  height: number,
): string {
  const middle = (left + right) / 2;
  const step = Math.max(width, height) / RAYS;
  return [left, right]
    .map((x) => {
      // as far up and down as it takes to cover the artboard
      const slopes = [0, width].flatMap((cx) =>
        [0, height].map((cy) => (cy - y) / Math.max(1, Math.abs(cx - x))),
      );
      const reach = (slope: number) =>
        Math.min(MAX_RAYS, Math.ceil((slope * Math.abs(middle - x)) / step));
      const up = Math.max(0, ...slopes.map((slope) => reach(-slope)));
      const down = Math.max(0, ...slopes.map(reach));
      const rays: string[] = [];
      // both ways, as a point can be inside the artboard
      const far = (width + Math.abs(x)) / Math.max(1, Math.abs(middle - x)) + 1;
      for (let i = -up; i <= down; i++) {
        const to = lerp({ x, y }, { x: middle, y: y + i * step }, far);
        const back = lerp({ x, y }, { x: middle, y: y + i * step }, -far);
        rays.push(`M${back.x} ${back.y}L${to.x} ${to.y}`);
      }
      return rays.join("");
    })
    .join("");
}

const POINT_TITLES = {
  one: "Vanishing point",
  left: "Left vanishing point",
  right: "Right vanishing point",
};

/**
 * The perspective grid with its horizon and vanishing points. Drawn over the
 * artwork so it stays readable on filled shapes; it is never exported.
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
  const big = px * useGrow();
  const { points, y } = perspective;
  const grid = (points === 1 ? onePointGrid : twoPointGrid)(
    perspective,
    width,
    height,
  );
  const ends = vanishingPoints(perspective);
  // the horizon goes on to points outside the artboard
  const from = Math.min(0, ...ends.map((p) => p.x));
  const to = Math.max(width, ...ends.map((p) => p.x));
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
        <path d={grid} strokeOpacity={0.22} />
      </g>
      <g stroke={PERSPECTIVE} strokeWidth={px} pointerEvents="none">
        <line x1={0} y1={y} x2={width} y2={y} strokeOpacity={0.7} />
        <path
          d={`M${from} ${y}H0M${width} ${y}H${to}`}
          strokeOpacity={0.5}
          strokeDasharray={`${4 * px} ${4 * px}`}
        />
      </g>
      {ends.map(({ id, x }) => (
        <g
          key={id}
          data-vanishing={id}
          style={{
            cursor: "move",
            pointerEvents: interactive ? undefined : "none",
          }}
        >
          <title>
            {`${POINT_TITLES[id]}: drag to move (Shift: along one axis)`}
          </title>
          <circle cx={x} cy={y} r={12 * px} fill="transparent" />
          <circle
            cx={x}
            cy={y}
            r={6 * big}
            fill="#fff"
            stroke={PERSPECTIVE}
            strokeWidth={2 * px}
          />
          <circle cx={x} cy={y} r={2 * px} fill={PERSPECTIVE} />
        </g>
      ))}
    </g>
  );
}

/** What a point that is being drawn or dragged has snapped to. */
export function SnapGuides({
  guides,
  marks,
  zoom,
}: {
  guides: GuideLine[];
  /** Corners get a ring; an edge lights up, with a dot where it is touched. */
  marks: Mark[];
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
      <g strokeWidth={2 * px} strokeDasharray="none">
        {marks.map(({ at, edge }, i) =>
          edge ? (
            <g key={i} data-testid="snapped-edge">
              <line
                x1={edge[0].x}
                y1={edge[0].y}
                x2={edge[1].x}
                y2={edge[1].y}
              />
              <circle cx={at.x} cy={at.y} r={3.5 * px} fill="#fff" />
            </g>
          ) : (
            <circle
              key={i}
              data-testid="snapped-corner"
              cx={at.x}
              cy={at.y}
              r={10 * px}
              fill="none"
            />
          ),
        )}
      </g>
    </g>
  );
}
