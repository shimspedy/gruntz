/**
 * Waist-to-height screening for the Test tab, using each service's published rule from
 * the same data the gruntzfit.com body composition calculators use. Unofficial estimate.
 */
import { standard as army } from '../../website/src/data/tools/body-comp/army';
import { standard as airForce } from '../../website/src/data/tools/body-comp/air-force';
import { standard as marines } from '../../website/src/data/tools/body-comp/marine-corps';
import { standard as navy } from '../../website/src/data/tools/body-comp/navy';
import { standard as spaceForce } from '../../website/src/data/tools/body-comp/space-force';
import { meetsRatio, waistToHeight } from '../../website/src/data/tools/score';
import type { BodyCompStandard } from '../../website/src/data/tools/types';
import type { ServiceBranch } from '../types';

/** The Coast Guard still screens with tape and tables (ALCOAST 272/26), so it has no ratio rule here. */
const STANDARDS: Partial<Record<ServiceBranch, BodyCompStandard>> = {
  army,
  air_force: airForce,
  marines,
  navy,
  space_force: spaceForce,
};

/** DoD's common cutoff (Dec 2025 guidance), used for branches without their own ratio rule. */
const DOD_DEFAULT: BodyCompStandard = { ...army, waistToHeightRule: { decimals: 2, truncate: true, strictlyBelow: true } };

export interface BodyCompMeasurement {
  date: string;
  waistIn: number;
  heightIn: number;
}

export interface BodyCompResult {
  ratio: number;
  cutoff: number;
  /** "under 0.55" or "0.52 or less", as the service words it. */
  cutoffLabel: string;
  meets: boolean;
  /** True when the branch's own rule was used; false when the DoD default stood in. */
  branchRule: boolean;
  note: string | null;
}

function roundHalf(value: number, mode: 'half-up' | 'half-down' | 'none' | undefined) {
  if (!mode || mode === 'none') return value;
  return mode === 'half-up' ? Math.ceil(value * 2) / 2 : Math.floor(value * 2) / 2;
}

export function screenBodyComposition(branch: ServiceBranch, m: Pick<BodyCompMeasurement, 'waistIn' | 'heightIn'>): BodyCompResult | null {
  const own = STANDARDS[branch];
  const standard = own ?? DOD_DEFAULT;
  const rule = standard.waistToHeightRule;
  const heightIn = roundHalf(m.heightIn, standard.measureRounding?.height);
  const waistIn = roundHalf(m.waistIn, standard.measureRounding?.waist);
  const ratio = waistToHeight(waistIn, heightIn, rule);
  if (ratio == null || standard.waistToHeightMax == null) return null;
  const meets = meetsRatio(ratio, standard) ?? false;
  const cutoff = standard.waistToHeightMax;
  return {
    ratio,
    cutoff,
    cutoffLabel: rule?.strictlyBelow ? `under ${cutoff.toFixed(2)}` : `${cutoff.toFixed(2)} or less`,
    meets,
    branchRule: !!own,
    note: branch === 'coast_guard'
      ? 'The Coast Guard still screens with height, weight and tape, so treat this as a DoD comparison only.'
      : !own ? null : branch === 'air_force' ? 'Worth up to 20 of your 100 PFA points.' : null,
  };
}

/** Plausible tape numbers, in inches. Keeps a typo from becoming a "pass". */
export function validMeasurement(waistIn: number, heightIn: number): boolean {
  return waistIn >= 18 && waistIn <= 70 && heightIn >= 48 && heightIn <= 90;
}
