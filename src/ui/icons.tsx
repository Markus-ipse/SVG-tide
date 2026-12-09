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
  text: icon(
    <>
      <path d="M4 5.500V4h12v1.500M10 4v12M7.5 16h5" />
    </>,
  ),
};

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
