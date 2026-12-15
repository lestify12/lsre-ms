/** Money is handled in fils (1/100 AED) as integers to avoid floating-point drift. */
export function toFils(aed: number | string): number {
  return Math.round(Number(aed) * 100);
}

export function fromFils(fils: number): string {
  return (fils / 100).toFixed(2);
}

/**
 * Splits `totalFils` across `weights` (e.g. percentages) so the parts add up exactly.
 * Rounding differences go to the parts with the largest remainders.
 */
export function allocate(totalFils: number, weights: number[]): number[] {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (totalFils * w) / weightSum);
  const parts = raw.map(Math.floor);
  let remainder = totalFils - parts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (let i = 0; remainder > 0; i = (i + 1) % order.length, remainder--) {
    parts[order[i].index] += 1;
  }
  return parts;
}
