import { expect, it } from 'vitest';
import { predictionRows } from '../../src/ui/atelier/round-result.js';

it('compares each visible choice with the draw, including changes to and away from the winner', () => {
  const machines = ['A', 'B', 'C'];
  for (const winner of machines) {
    for (const advice of machines) {
      for (const final of machines) {
        for (const independent of [...machines, null]) {
          const rows = predictionRows(winner, { advice, final, independent });
          expect(rows.map(({ kind, machine, hit }) => [kind, machine, hit])).toEqual([
            ...(independent === null ? [] : [['initial', independent, independent === winner]]),
            ['advice', advice, advice === winner],
            ['final', final, final === winner],
          ]);
        }
      }
    }
  }
});
