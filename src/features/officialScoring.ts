/**
 * Chart points for the Test tab, from the same transcribed official score tables the
 * gruntzfit.com calculators use (website/src/data/tools). One source of truth: a chart
 * correction on the site fixes the app too.
 *
 * Everything here is an unofficial estimate. Scoring needs the athlete's sex and age
 * (the charts are normed by both); without them the Test tab keeps its preparation
 * percentage and offers to add them.
 */
import { aft, aftCombat } from '../../website/src/data/tools/fitness/army';
import { cft, pft, COMBAT_ARMS_PFT_MINIMUM } from '../../website/src/data/tools/fitness/marine-corps';
import { prt } from '../../website/src/data/tools/fitness/navy';
import { pfa } from '../../website/src/data/tools/fitness/air-force';
import { pft as coastGuardPft } from '../../website/src/data/tools/fitness/coast-guard';
import { bracketFor, minimumPerformance, pointsFor, scoreTest } from '../../website/src/data/tools/score';
import type { FitnessEvent, FitnessTest, Sex } from '../../website/src/data/tools/types';
import type { FitnessTestType, UserProfile } from '../types';

export type { Sex };

/** App event id → chart slot and the option within it. */
type EventMap = Record<string, { slot: string; option: string }>;

interface ScoredTest {
  chart: FitnessTest;
  /** The chart used under the combat-arms standard, when the service has one. */
  combatChart?: FitnessTest;
  events: EventMap;
  /** Total the combat-arms standard requires, if it is stricter than the chart's own pass line. */
  combatTotal?: number;
}

const SCORED: Partial<Record<FitnessTestType, ScoredTest>> = {
  army_aft: {
    chart: aft,
    combatChart: aftCombat,
    events: {
      deadlift: { slot: 'mdl', option: 'deadlift' },
      pushups: { slot: 'hrp', option: 'hand-release-push-up' },
      sdc: { slot: 'sdc', option: 'sprint-drag-carry' },
      plank: { slot: 'plk', option: 'plank' },
      two_mile: { slot: '2mr', option: 'two-mile-run' },
    },
  },
  marine_pft: {
    chart: pft,
    // Combat arms Marines score on the male table and need 210 (MARADMIN 613/25).
    combatTotal: COMBAT_ARMS_PFT_MINIMUM,
    events: {
      pullups: { slot: 'upper-body', option: 'pull-ups' },
      plank: { slot: 'core', option: 'plank' },
      three_mile: { slot: 'cardio', option: 'run-3-mile' },
    },
  },
  marine_cft: {
    chart: cft,
    events: {
      movement: { slot: 'mtc', option: 'movement-to-contact' },
      ammo_lifts: { slot: 'acl', option: 'ammo-can-lift' },
      maneuver: { slot: 'manuf', option: 'maneuver-under-fire' },
    },
  },
  navy_prt: {
    chart: prt,
    events: {
      pushups: { slot: 'push-ups', option: 'push-ups' },
      plank: { slot: 'plank', option: 'forearm-plank' },
      run: { slot: 'cardio', option: 'run-1-5-mile' },
    },
  },
  air_force_pfra: {
    chart: pfa,
    events: {
      pushups: { slot: 'strength', option: 'push-ups' },
      core: { slot: 'core', option: 'sit-ups' },
      two_mile: { slot: 'cardio', option: 'two-mile-run' },
    },
  },
  coast_guard_pft: {
    chart: coastGuardPft,
    events: {
      pushups: { slot: 'push-ups', option: 'push-ups' },
      plank: { slot: 'plank', option: 'forearm-plank' },
      run: { slot: 'cardio', option: 'run-1-5-mile' },
    },
  },
};

/** Tests with a combat-arms standard the athlete can opt into. */
export function hasCombatStandard(testId: FitnessTestType): boolean {
  const scored = SCORED[testId];
  return !!scored && (!!scored.combatChart || scored.combatTotal != null);
}

export function canScore(testId: FitnessTestType): boolean {
  return !!SCORED[testId];
}

/** Age today from the stored birth year, or null when the athlete has not given one. */
export function scoringAge(profile: Pick<UserProfile, 'scoring_age' | 'scoring_age_on'> | null | undefined, now = new Date()): number | null {
  const picked = profile?.scoring_age;
  if (!picked || !Number.isFinite(picked)) return null;
  const [y, m, d] = (profile?.scoring_age_on ?? '').split('-').map(Number);
  let age = picked;
  if (y && m && d) {
    // Whole years since the age was picked, on the phone's calendar.
    let years = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
    age += Math.max(0, years);
  }
  return age >= 17 && age <= 99 ? age : null;
}

export interface EventPoints {
  points: number;
  /** Chart minimum for this event, if it has one. */
  minimumPoints: number | null;
  meetsMinimum: boolean | null;
  /** The performance that reaches the minimum, in the event's own unit. */
  minimumPerformance: number | null;
  /** When the chart slot offers alternatives, the one these points assume, e.g. "Sit-ups". */
  scoredAs: string | null;
  /** The nearest result on the chart that scores more than now, or null at the top of it. */
  next: NextStep | null;
}

export interface NextStep {
  /** The result to reach, in the event's own unit. */
  performance: number;
  points: number;
  /** Points it adds to what the event scores now. */
  gain: number;
}

/**
 * The smallest improvement that moves the score: the easiest chart row worth more points
 * than the athlete has now. Read straight from the official table for their age and sex,
 * so "two more reps for three points" is the chart's arithmetic, not an estimate of ours.
 */
export function nextStepFor(event: FitnessEvent, sex: Sex, age: number, points: number): NextStep | null {
  const bracket = bracketFor(event, sex, age);
  if (!bracket) return null;
  let best: [number, number] | null = null;
  for (const [performance, rowPoints] of bracket.points) {
    if (!(rowPoints > points)) continue;
    const easier = !best || (event.better === 'higher' ? performance < best[0] : performance > best[0]);
    // Rows can share a performance; the one worth more is what that result earns.
    if (easier || (performance === best![0] && rowPoints > best![1])) best = [performance, rowPoints];
  }
  return best ? { performance: best[0], points: best[1], gain: Math.round((best[1] - points) * 10) / 10 } : null;
}

export interface OfficialEstimate {
  total: number;
  maxPoints: number;
  /** null when the test is passed per event and not every event is logged yet. */
  passing: boolean | null;
  className: string | null;
  /** The total the athlete is held to (chart pass line or combat-arms minimum), when there is one. */
  requiredTotal: number | null;
  events: Record<string, EventPoints>;
  /** How many of the test's events had a score. Points for missing events count as zero. */
  entered: number;
  combat: boolean;
  /** Air Force only: the 20 body composition points come from the waist-to-height ratio. */
  needsBodyComposition: boolean;
}

/**
 * Chart points for the athlete's logged events.
 *
 * `scores` is keyed by app event id, in the app's units (seconds, reps, pounds), which
 * match the charts. `waistToHeight` feeds the Air Force body composition component.
 */
export function estimateOfficialScore(
  testId: FitnessTestType,
  scores: Record<string, number>,
  who: { sex: Sex | undefined; age: number | null; combat?: boolean; waistToHeight?: number | null },
): OfficialEstimate | null {
  const scored = SCORED[testId];
  if (!scored || !who.sex || who.age == null) return null;
  const combat = !!who.combat && hasCombatStandard(testId);
  const chart = combat && scored.combatChart ? scored.combatChart : scored.chart;
  // Marine combat arms: the male table, whatever the athlete's sex.
  const sex: Sex = combat && !scored.combatChart ? 'male' : who.sex;

  const entries: Record<string, { eventId: string; value: number | null }> = {};
  let entered = 0;
  for (const [appId, { slot, option }] of Object.entries(scored.events)) {
    const value = scores[appId];
    const has = Number.isFinite(value) && value > 0;
    if (has) entered += 1;
    entries[slot] = { eventId: option, value: has ? value : null };
  }
  const bodySlot = chart.slots.find((s) => s.id === 'body-composition');
  if (bodySlot && who.waistToHeight != null) entries[bodySlot.id] = { eventId: bodySlot.options[0].id, value: Math.floor(who.waistToHeight * 100 + 1e-9) / 100 };

  const result = scoreTest(chart, sex, who.age, entries);
  const events: Record<string, EventPoints> = {};
  for (const [appId, { slot, option }] of Object.entries(scored.events)) {
    const def = chart.slots.find((s) => s.id === slot);
    const event = def?.options.find((o) => o.id === option);
    if (!def || !event) continue;
    const value = scores[appId];
    const points = Number.isFinite(value) && value > 0 ? pointsFor(event, sex, who.age, value) : 0;
    const min = def.minimumPoints ?? null;
    events[appId] = {
      points,
      minimumPoints: min,
      meetsMinimum: !(value > 0) || min == null ? null : points >= min,
      minimumPerformance: min == null ? null : minimumPerformance(event, sex, who.age, min),
      scoredAs: def.options.length > 1 ? event.name : null,
      next: nextStepFor(event, sex, who.age, points),
    };
  }

  const chartLine = chart.passingTotal?.find((p) => (p.sex === 'any' || p.sex === sex) && who.age! >= p.ageMin && who.age! <= p.ageMax)?.points ?? null;
  const requiredTotal = combat && scored.combatTotal != null ? Math.max(scored.combatTotal, chartLine ?? 0) : chartLine;
  const allEntered = entered === Object.keys(scored.events).length;
  const minimumsMet = Object.values(events).every((e) => e.meetsMinimum !== false);
  const needsBodyComposition = !!bodySlot && who.waistToHeight == null;
  let passing: boolean | null;
  if (!minimumsMet) passing = false;
  else if (!allEntered || needsBodyComposition) passing = null;
  else passing = requiredTotal != null ? result.total >= requiredTotal : minimumsMet;

  return {
    total: Math.round(result.total * 10) / 10,
    maxPoints: chart.maxPoints,
    passing,
    className: allEntered ? result.className : null,
    requiredTotal,
    events,
    entered,
    combat,
    needsBodyComposition,
  };
}
