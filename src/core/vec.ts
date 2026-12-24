export interface Vec {
  x: number;
  y: number;
}

/** Affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Mat = readonly [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export const translation = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];

export const scaling = (sx: number, sy: number): Mat => [sx, 0, 0, sy, 0, 0];

export const rotation = (radians: number): Mat => {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [c, s, -s, c, 0, 0];
};

export const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
export const toDegrees = (radians: number) => (radians * 180) / Math.PI;

const multiply = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** compose(a, b, c) applies c first, then b, then a. */
export const compose = (...matrices: Mat[]): Mat =>
  matrices.reduce(multiply, IDENTITY);

/** The same transform, but performed around `pivot` instead of the origin. */
export const about = (m: Mat, pivot: Vec): Mat =>
  compose(translation(pivot.x, pivot.y), m, translation(-pivot.x, -pivot.y));

export const applyMat = (m: Mat, p: Vec): Vec => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});

export const invert = (m: Mat): Mat => {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
};

export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
/** Positive when `b` points clockwise of `a` on screen (y down). */
export const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
