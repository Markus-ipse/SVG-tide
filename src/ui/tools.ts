import { Tool } from "../state/store";

export const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: "select", label: "Select / move", key: "V" },
  { tool: "rect", label: "Rectangle", key: "R" },
  { tool: "ellipse", label: "Ellipse", key: "E" },
  { tool: "polygon", label: "Polygon", key: "G" },
  { tool: "line", label: "Line", key: "L" },
  { tool: "pen", label: "Pen (click points, Enter to finish)", key: "P" },
  {
    tool: "curve",
    label: "Curve (click points, Enter to finish)",
    key: "S",
  },
  { tool: "text", label: "Text (click to place)", key: "T" },
];
