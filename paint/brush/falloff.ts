import type { Curve1D } from "path.ux";

/** How many samples a falloff table holds. */
export const FALLOFF_SIZE = 256;

/**
 * Samples a brush's falloff curve into a table, once per stroke. Entry `i` is the weight at
 * `i / (FALLOFF_SIZE - 1)` of the radius, clamped to 0..1.
 */
export function sampleFalloff(curve: Pick<Curve1D, "evaluate">): Float32Array {
  const table = new Float32Array(FALLOFF_SIZE);

  for (let i = 0; i < FALLOFF_SIZE; i++) {
    const w = curve.evaluate(i / (FALLOFF_SIZE - 1));
    table[i] = Math.min(Math.max(Number.isFinite(w) ? w : 0, 0), 1);
  }

  return table;
}

/** The weight at `t`, a distance as a fraction of the radius; 0 beyond the edge. */
export function falloffAt(table: Float32Array, t: number): number {
  if (t >= 1) {
    return t > 1 ? 0 : table[FALLOFF_SIZE - 1];
  }
  if (t <= 0) {
    return table[0];
  }

  const f = t * (FALLOFF_SIZE - 1);
  const i = Math.floor(f);
  const u = f - i;

  return table[i] * (1 - u) + table[i + 1] * u;
}
