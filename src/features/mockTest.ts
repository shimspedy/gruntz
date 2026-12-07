/**
 * A mock fitness test, run event by event in the test's own order.
 *
 * It only records what the athlete did: a stopwatch time they stopped themselves or a
 * number they typed. Nothing is estimated, and an event they skip is left out of the
 * result, never filled in.
 */
import type { TestEventDefinition } from '../data/militaryTests';

export interface MockTestState {
  /** The event on screen; equal to the number of events once the test is over. */
  index: number;
  scores: Record<string, number>;
  /** When the first event began, for the one clock that runs through the whole test. */
  startedAt: number | null;
  /** When the stopwatch for the current event was started; null while it is stopped. */
  runningSince: number | null;
  /** A stopwatch time waiting to be kept or redone. */
  stopped: number | null;
}

export type MockTestAction =
  | { type: 'start'; at: number }
  | { type: 'stop'; at: number }
  | { type: 'redo' }
  | { type: 'record'; eventId: string; value: number; at: number }
  | { type: 'skip'; at: number }
  | { type: 'back'; eventId: string };

export const initialMockTest: MockTestState = { index: 0, scores: {}, startedAt: null, runningSince: null, stopped: null };

/** A stopwatch reading is whole seconds, and never zero: a tap-tap is not a result. */
export const stopwatchSeconds = (since: number, now: number) => Math.max(1, Math.round((now - since) / 1000));

/** The most a field can hold, so a slip of the thumb cannot save a 99,999 lb deadlift. */
export function withinRange(event: Pick<TestEventDefinition, 'unit'>, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false;
  if (event.unit === 'seconds') return value <= 6 * 3600;
  if (event.unit === 'reps') return Number.isInteger(value) && value <= 500;
  if (event.unit === 'pounds') return value <= 1500;
  return value <= 50_000;
}

export function mockTestReducer(state: MockTestState, action: MockTestAction, eventCount: number): MockTestState {
  const over = state.index >= eventCount;
  switch (action.type) {
    case 'start':
      if (over || state.runningSince !== null) return state;
      return { ...state, startedAt: state.startedAt ?? action.at, runningSince: action.at, stopped: null };
    case 'stop':
      if (state.runningSince === null) return state;
      return { ...state, runningSince: null, stopped: stopwatchSeconds(state.runningSince, action.at) };
    case 'redo':
      return state.runningSince !== null ? state : { ...state, stopped: null };
    case 'record':
      if (over || !(action.value > 0)) return state;
      return { index: state.index + 1, scores: { ...state.scores, [action.eventId]: action.value }, startedAt: state.startedAt ?? action.at, runningSince: null, stopped: null };
    case 'skip':
      if (over) return state;
      return { ...state, index: state.index + 1, startedAt: state.startedAt ?? action.at, runningSince: null, stopped: null };
    case 'back':
      // Back to the previous event (`eventId`) to redo it; its old result is dropped, not kept beside a new one.
      if (state.index === 0 || state.runningSince !== null) return state;
      return { ...state, index: state.index - 1, stopped: null, scores: Object.fromEntries(Object.entries(state.scores).filter(([id]) => id !== action.eventId)) };
    default:
      return state;
  }
}
