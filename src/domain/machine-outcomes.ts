/** Stable A/B/C probabilities for both formal material and free pulls. */
export function winnerIndexForDraw(draw: number): number {
  if (draw < 0.5) return 0;
  return draw < 0.8 ? 1 : 2;
}
