/**
 * Small lifting helpers for the live session: plate math and a progressive-overload nudge.
 * Pure functions so they can be tested without React Native.
 */
export type WeightUnit = 'lb' | 'kg';

const PLATES: Record<WeightUnit, number[]> = {
  lb: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};
export const BAR_WEIGHT: Record<WeightUnit, number> = { lb: 45, kg: 20 };
/** The smallest jump most gyms can load on a barbell: the two smallest plates. */
const STEP: Record<WeightUnit, number> = { lb: 5, kg: 2.5 };

export interface PlateLoad {
  /** Plates for ONE side, heaviest first. */
  perSide: number[];
  /** What the bar weighs with those plates; can be under the target when it can't be matched. */
  loaded: number;
  exact: boolean;
}

/** Plates per side for a barbell target. Null when the target is at or under the bar. */
export function platesFor(target: number, unit: WeightUnit, bar = BAR_WEIGHT[unit]): PlateLoad | null {
  if (!Number.isFinite(target) || target <= bar) return null;
  let side = (target - bar) / 2;
  const perSide: number[] = [];
  for (const plate of PLATES[unit]) {
    while (side + 1e-9 >= plate) {
      perSide.push(plate);
      side -= plate;
    }
  }
  const loaded = bar + perSide.reduce((s, p) => s + p, 0) * 2;
  return { perSide, loaded: Math.round(loaded * 100) / 100, exact: Math.abs(loaded - target) < 1e-6 };
}

export function describePlates(load: PlateLoad, unit: WeightUnit): string {
  const counts = new Map<number, number>();
  load.perSide.forEach((p) => counts.set(p, (counts.get(p) ?? 0) + 1));
  const list = [...counts].map(([p, n]) => (n > 1 ? `${n} × ${p}` : `${p}`)).join(' + ');
  return `Each side: ${list} ${unit}`;
}

interface LoggedSet { reps?: number; weight?: number; unit?: WeightUnit }

/**
 * A heavier weight to try when every working set last time reached the target reps at
 * the same weight (double progression). Null when the last session fell short, used
 * mixed weights, or had no weight logged.
 */
export function overloadSuggestion(previous: LoggedSet[] | undefined, targetReps: number | undefined, unit: WeightUnit): { from: number; to: number } | null {
  if (!previous?.length || !targetReps || targetReps <= 0) return null;
  const weights = previous.map((s) => s.weight);
  if (weights.some((w) => !w || w <= 0)) return null;
  // Weights logged in the other unit are not comparable to what the plates say today.
  if (previous.some((s) => s.unit && s.unit !== unit)) return null;
  const top = weights[0] as number;
  if (weights.some((w) => w !== top)) return null;
  if (!previous.every((s) => (s.reps ?? 0) >= targetReps)) return null;
  // Light lifts (dumbbells under 25 lb / 12 kg) move better by reps than by load.
  if (top < (unit === 'lb' ? 25 : 12)) return null;
  return { from: top, to: top + STEP[unit] };
}
