import { ribbonPatterns } from './reference/ribbons';
import type { Medal } from './reference/medals';

/** The ribbon stripes for a medal, joined by the award names its entry lists. */
export function medalRibbon(m: Pick<Medal, 'awardNames'>): [string, number][] | null {
  const patterns = ribbonPatterns as Record<string, { stripes: [string, number][] }>;
  for (const n of m.awardNames) if (Object.hasOwn(patterns, n)) return patterns[n].stripes;
  return null;
}

/** Official colour names, where one screen colour stands for exactly one named colour. */
const COLOR_NAMES: Record<string, string> = {
  '#00727F': 'Teal Blue',
  '#00843D': 'Green',
  '#009A49': 'Emerald',
  '#00A04A': 'Irish Green',
  '#0B2A5B': 'Flag Blue',
  '#0C3B7F': 'Imperial Blue',
  '#111111': 'Black',
  '#1B2A4A': 'Navy Blue',
  '#1F3F94': 'Ultramarine Blue',
  '#29523A': 'Jungle Green',
  '#2B2F6B': 'Old Glory Blue',
  '#2D6E5E': 'Myrtle Green',
  '#2E6B30': 'Primitive Green',
  '#2F6EBA': 'Brittany Blue',
  '#3A6FB0': 'Oriental Blue',
  '#4B2A73': 'Purple',
  '#4F8FD6': 'Bluebird',
  '#5B2C82': 'Imperial Purple',
  '#5B5A33': 'Olive Drab',
  '#5BA4D9': 'Grotto Blue',
  '#5C6B3A': 'Mosstone Green',
  '#6B3E26': 'Brown',
  '#7A4A2A': 'Spicebrown',
  '#8E2C23': 'Brick Red',
  '#9E1B32': 'Crimson',
  '#A3192E': 'Soldier Red',
  '#B22234': 'Old Glory Red',
  '#C9A227': 'Old Gold',
  '#D3202F': 'Scarlet',
  '#D9BC8C': 'Chamois',
  '#F2C447': 'Goldenlight',
  '#F39A27': 'Golden Orange',
  '#FF7F00': 'Orange',
  '#FFC72C': 'Golden Yellow',
  '#FFC82E': 'Air Force Yellow',
  '#FFD100': 'Yellow',
  '#FFFFFF': 'White',
};

/** Width in inches as a fraction. Stripe widths are stored in 1/32 inch. */
function inches(units: number): string | null {
  const top = units * 2; // 1/64 inch
  if (!Number.isInteger(top)) return null;
  let a = top, b = 64;
  while (a % 2 === 0 && b > 1) { a /= 2; b /= 2; }
  if (b === 1) return `${a} in`;
  const whole = Math.floor(a / b);
  return `${whole ? `${whole} ` : ''}${a % b}/${b} in`;
}

export interface Stripe { color: string; name: string; width: string }
/** The stripes left to right, or null when any colour or width cannot be named exactly. */
export function ribbonStripes(m: Pick<Medal, 'awardNames'>): Stripe[] | null {
  const stripes = medalRibbon(m);
  if (!stripes || stripes.length > 17) return null;
  const list = stripes.map(([color, units]) => ({ color, name: COLOR_NAMES[color.toUpperCase()], width: inches(units) }));
  return list.every((s): s is Stripe => !!s.name && !!s.width) ? list : null;
}
