/**
 * Whether an event is on pace for the test date, from the athlete's own dated progress
 * checks. Plain arithmetic on what they logged: a straight line from their first dated
 * result to their target on test day, and where their results sit against it.
 *
 * Nothing is shown without two dated checks on different days and a test date ahead.
 * One result is a point, not a pace.
 */
import type { TestEventDefinition } from '../data/militaryTests';
import type { TestAttempt } from './trainingFocus';

const DAY_MS = 86_400_000;

export interface PacePoint {
  /** Milliseconds since the epoch. */
  at: number;
  value: number;
}

export interface EventPace {
  /** Dated results for this event, oldest first. */
  points: PacePoint[];
  target: number;
  /** Local noon on the test date. */
  testAt: number;
  /** Where the line from the first result to the target stands today. */
  requiredNow: number;
  current: number;
  onPace: boolean;
  /** Where the athlete's own rate of change lands on test day. */
  projected: number;
  /** Whether that projection reaches the target. */
  reachesTarget: boolean;
  daysLeft: number;
}

const finitePositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

export function eventPace(
  event: Pick<TestEventDefinition, 'id' | 'direction' | 'unit'>,
  attempts: TestAttempt[],
  target: number,
  testDateKey: string | null | undefined,
  now: number = Date.now(),
): EventPace | null {
  if (!finitePositive(target) || !testDateKey || !/^\d{4}-\d{2}-\d{2}$/.test(testDateKey)) return null;
  const [year, month, day] = testDateKey.split('-').map(Number);
  const testAt = new Date(year!, month! - 1, day!, 12).getTime();
  if (!Number.isFinite(testAt) || testAt <= now) return null;

  const points = attempts
    .filter((attempt) => attempt.recordedAt && finitePositive(attempt.scores[event.id]))
    .map((attempt) => ({ at: Date.parse(attempt.recordedAt!), value: attempt.scores[event.id]! }))
    .filter((point) => Number.isFinite(point.at) && point.at <= now)
    .sort((a, b) => a.at - b.at);
  if (points.length < 2) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  // Two checks on the same day say nothing about a rate.
  if (last.at - first.at < DAY_MS) return null;

  const better = (a: number, b: number) => (event.direction === 'higher' ? a >= b : a <= b);
  const span = testAt - first.at;
  const requiredNow = first.value + (target - first.value) * Math.min(1, Math.max(0, (now - first.at) / span));
  const rate = (last.value - first.value) / (last.at - first.at);
  // A projection cannot go below zero, and is not carried past twice the target or the
  // best result: a week of fast gains is not a promise about three months.
  const raw = last.value + rate * (testAt - last.at);
  const ceiling = Math.max(target, last.value, first.value) * 2;
  const projected = Math.min(ceiling, Math.max(0, raw));
  const whole = event.unit === 'seconds' || event.unit === 'reps' || event.unit === 'meters';
  const round = (value: number) => (whole ? Math.round(value) : Math.round(value * 10) / 10);

  return {
    points,
    target,
    testAt,
    requiredNow: round(requiredNow),
    current: last.value,
    onPace: better(last.value, round(requiredNow)),
    projected: round(projected),
    reachesTarget: better(round(projected), target),
    daysLeft: Math.max(0, Math.round((testAt - now) / DAY_MS)),
  };
}

export interface ChartGeometry {
  /** The athlete's results as an SVG polyline `points` string. */
  actual: string;
  /** The straight line they need: first result to the target on test day. */
  required: { x1: number; y1: number; x2: number; y2: number };
  /** Today's result, for the end dot. */
  dot: { x: number; y: number };
  /** Where today falls on the time axis. */
  todayX: number;
}

/** Lays a pace out in a `width` by `height` box, better always towards the top. */
export function paceGeometry(pace: EventPace, direction: 'higher' | 'lower', width: number, height: number, pad = 6): ChartGeometry {
  const start = pace.points[0]!.at;
  const values = [...pace.points.map((point) => point.value), pace.target];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = high - low || 1;
  const x = (at: number) => pad + ((at - start) / (pace.testAt - start)) * (width - pad * 2);
  const y = (value: number) => {
    const share = (value - low) / range;
    // For a time, lower is better, so the smallest value sits at the top.
    const up = direction === 'higher' ? share : 1 - share;
    return height - pad - up * (height - pad * 2);
  };
  const fixed = (n: number) => Math.round(n * 10) / 10;
  const last = pace.points[pace.points.length - 1]!;
  return {
    actual: pace.points.map((point) => `${fixed(x(point.at))},${fixed(y(point.value))}`).join(' '),
    required: { x1: fixed(x(start)), y1: fixed(y(pace.points[0]!.value)), x2: fixed(x(pace.testAt)), y2: fixed(y(pace.target)) },
    dot: { x: fixed(x(last.at)), y: fixed(y(last.value)) },
    todayX: fixed(x(last.at)),
  };
}
