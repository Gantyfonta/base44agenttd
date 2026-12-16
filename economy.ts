/**
 * Currency rules. Pure functions so the numbers can be tested and tuned without
 * booting the game.
 */

import type { EconomyDef } from './types.ts';

/** Gold returned when selling. Always rounds down, never negative. */
export function sellValue(totalSpent: number, refundPercent: number): number {
  const pct = Math.min(Math.max(refundPercent, 0), 1);
  return Math.max(0, Math.floor(totalSpent * pct));
}

/** Bonus for clearing a wave. `waveNumber` is 1-based. */
export function waveClearBonus(waveNumber: number, econ: EconomyDef): number {
  return econ.waveClearBonusBase + econ.waveClearBonusPerWave * Math.max(0, waveNumber - 1);
}

/** Interest paid on held gold at wave end, capped. */
export function interestFor(gold: number, econ: EconomyDef): number {
  return Math.max(0, Math.floor(Math.min(gold * econ.interestRate, econ.interestCap)));
}

export function canAfford(gold: number, cost: number): boolean {
  return gold >= cost;
}
