import { ribbonPatterns } from './reference/ribbons';
import type { Medal } from './reference/medals';

/** The ribbon stripes for a medal, joined by the award names its entry lists. */
export function medalRibbon(m: Pick<Medal, 'awardNames'>): [string, number][] | null {
  const patterns = ribbonPatterns as Record<string, { stripes: [string, number][] }>;
  for (const n of m.awardNames) if (Object.hasOwn(patterns, n)) return patterns[n].stripes;
  return null;
}
