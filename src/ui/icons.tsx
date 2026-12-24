import { ReactNode } from "react";
import { Tool } from "../state/store";

const icon = (children: ReactNode) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

export const TOOL_ICONS: Record<Tool, ReactNode> = {
  select: icon(
    <>
      <path
        d="M5 3l10 7.5-4.4.9 2.5 5-1.8.9-2.5-5L5 15.5z"
        fill="currentColor"
        stroke="none"
      />
    </>,
  ),
  rect: icon(
    <>
      <rect x="3.5" y="5" width="13" height="10" rx="1" />
    </>,
  ),
  ellipse: icon(
    <>
      <ellipse cx="10" cy="10" rx="7" ry="5.5" />
    </>,
  ),
  polygon: icon(
    <>
      <path d="M10 3l6.5 4.7-2.5 7.800h-8L3.5 7.700z" />
    </>,
  ),
  line: icon(
    <>
      <path d="M4 16L16 4" />
    </>,
  ),
  pen: icon(
    <>
      <path d="M3.5 16.500l3-9 6.5-3 3 3-3 6.500z" />
      <path d="M3.5 16.500l5-5" />
      <circle cx="9.5" cy="10.5" r="1.2" />
    </>,
  ),
  curve: icon(
    <>
      <path d="M3 15c2.500-9 5-9 7-4.500s4.500 4.500 7-4" />
      <circle cx="3" cy="15" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="17" cy="6.500" r="1.3" fill="currentColor" stroke="none" />
    </>,
  ),
  text: icon(
    <>
      <path d="M4 5.500V4h12v1.500M10 4v12M7.5 16h5" />
    </>,
  ),
};

/** Lines meeting at a point on the horizon. */
export const PERSPECTIVE_ICON = icon(
  <>
    <path d="M2 6.500h16M10 6.500L2.500 15M10 6.500L17.500 15M10 6.500L7 16.500M10 6.500L13 16.500" />
    <circle cx="10" cy="6.500" r="2" fill="currentColor" stroke="none" />
  </>,
);

export const MODIFIER_ICONS: Record<string, ReactNode> = {
  mirror: icon(
    <>
      <path d="M10 2.500v15" strokeDasharray="2 2" />
      <path d="M7.5 6L3 14h4.500z" />
      <path d="M12.5 6L17 14h-4.500z" fill="currentColor" />
    </>,
  ),
  array: icon(
    <>
      <rect x="2.5" y="7" width="4" height="6" rx="0.5" fill="currentColor" />
      <rect x="8" y="7" width="4" height="6" rx="0.5" />
      <rect x="13.5" y="7" width="4" height="6" rx="0.5" />
    </>,
  ),
  radial: icon(
    <>
      <circle cx="10" cy="4" r="1.8" fill="currentColor" />
      <circle cx="15.2" cy="7" r="1.8" />
      <circle cx="15.2" cy="13" r="1.8" />
      <circle cx="10" cy="16" r="1.8" />
      <circle cx="4.8" cy="13" r="1.8" />
      <circle cx="4.8" cy="7" r="1.8" />
    </>,
  ),
  transform: icon(
    <>
      <path d="M10 3v14M3 10h14M10 3L8 5M10 3l2 2M10 17l-2-2M10 17l2-2M3 10l2-2M3 10l2 2M17 10l-2-2M17 10l-2 2" />
    </>,
  ),
  extrude: icon(
    <>
      <path d="M8 4h8.500v7.500L12 16.500M16.500 4L12 8M8 4L3 8" />
      <rect x="3" y="8" width="9" height="8.500" fill="currentColor" />
    </>,
  ),
  roundCorners: icon(
    <>
      <path d="M4 16V10a6 6 0 016-6h6" />
      <path d="M4 4h2M4 4v2" strokeDasharray="1.5 2" />
    </>,
  ),
  wave: icon(
    <>
      <path d="M2 10c2-6 4-6 6 0s4 6 6 0 3-4 4-2" />
    </>,
  ),
  roughen: icon(
    <>
      <path d="M3 12l2-4 2 5 2-7 2 6 2-3 2 4 2-5" />
    </>,
  ),
};

export const EFFECT_ICONS: Record<string, ReactNode> = {
  blur: icon(
    <>
      <circle cx="10" cy="10" r="3" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="5.5" strokeDasharray="1.5 2" opacity="0.7" />
      <circle cx="10" cy="10" r="8" strokeDasharray="1 2.5" opacity="0.4" />
    </>,
  ),
  shadow: icon(
    <>
      <rect
        x="6"
        y="6"
        width="10"
        height="10"
        rx="1.5"
        fill="currentColor"
        stroke="none"
        opacity="0.4"
      />
      <rect x="3.5" y="3.5" width="10" height="10" rx="1.5" />
    </>,
  ),
  glow: icon(
    <>
      <circle cx="10" cy="10" r="3.5" fill="currentColor" stroke="none" />
      <path d="M10 2v2.5M10 15.5V18M2 10h2.5M15.5 10H18M4.3 4.3l1.8 1.8M13.9 13.9l1.8 1.8M4.3 15.7l1.8-1.8M13.9 6.1l1.8-1.8" />
    </>,
  ),
  grain: icon(
    <>
      <rect x="3" y="3" width="14" height="14" rx="2" />
      {[
        [6, 6],
        [10, 7],
        [14, 6],
        [7, 10],
        [12, 11],
        [6, 14],
        [10, 14],
        [14, 13],
      ].map(([x, y]) => (
        <circle
          key={`${x}-${y}`}
          cx={x}
          cy={y}
          r="0.9"
          fill="currentColor"
          stroke="none"
        />
      ))}
    </>,
  ),
};
