import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { exerciseLogKey, getExerciseById, libraryExerciseId } from '../data/exercises';
import { routineMinutes, type Routine } from './useRoutineStore';
import { parsePlanSessionId, planSessionId, usePlanLibraryStore } from './usePlanLibraryStore';
import { estimated1RM, toUnit, useExerciseLogStore } from './useExerciseLogStore';
import { useUserStore } from './useUserStore';
import { cancelRestDone } from '../services/notifications';
import { reportHandled } from '../services/crashReporting';
import type { PlanDay, WorkoutPlan } from '../data/workoutPlans';
import type { CompletedExercise, CompletedMission, Exercise, WorkoutDay } from '../types';
import { getTodaysTrainingChoice, getTrainingFocus, prioritizeWorkout, type TrainingMode } from '../features/trainingFocus';
import { useReadinessStore } from './useReadinessStore';
import { getLocalDateKey } from '../utils/dateKey';
import { isSameCanonicalMovement } from '../features/exerciseProvenance';
import { KG_PER_LB } from '../utils/units';

/**
 * The live workout. Lives outside navigation so the session can collapse into the
 * mini bar above the tabs and keep running while the user looks at other screens.
 */

export type SetKind = 'reps' | 'time' | 'distance';

export interface SessionSet {
  id: string;
  /** Ramp-up sets: they don't count toward the exercise's required sets and aren't logged. */
  warmup?: boolean;
  reps?: number;
  weight?: number;
  seconds?: number;
  distance?: string;
  done: boolean;
}

export interface SessionExercise {
  key: string;
  exerciseId: string;
  /**
   * The movement the plan actually prescribed, when the library clip matched to it
   * is a different exercise.
   *
   * 2,685 of 13,002 plan slots are substitutions, and the player titled the page
   * from the LIBRARY exercise — so a day prescribing "Standing Dumbbell Shoulder
   * Press" opened as "Single-Arm Dumbbell Overhead Press". The preview said one
   * thing and the session said another.
   */
  prescribedName?: string;
  /**
   * The superset/circuit letter this slot belongs to, when the plan pairs it.
   *
   * 3,265 of 13,002 slots across 221 plans are grouped, and the plan-day preview
   * shows "SUPERSET A" — but the session dropped the field entirely, so the athlete
   * previewed "A1 and A2 back to back" and got two ordinary exercises. Carrying it
   * through at least keeps the player honest about what was prescribed.
   * NOTE: the player still runs grouped exercises sequentially. True circuit
   * rotation is a product decision, not a bug fix — see the audit's decisions list.
   */
  supersetGroup?: string;
  section: string;
  kind: SetKind;
  weighted: boolean;
  requiredSets: number;
  sets: SessionSet[];
}

export interface PreviousSet {
  /** The unit the weight was logged in, so a later unit switch doesn't relabel old numbers. */
  unit?: 'lb' | 'kg';
  reps?: number;
  weight?: number;
  seconds?: number;
  distance?: string;
}

interface SessionState {
  active: boolean;
  minimized: boolean;
  workoutDayId: string | null;
  missionDate: string | null;
  title: string;
  estimatedMinutes: number;
  rewardXp: number;
  exercises: SessionExercise[];
  index: number;
  startedAt: number | null;
  /** When a set was last logged or edited; what "the workout ended" means for one left open. */
  lastActivityAt: number | null;
  restEndsAt: number | null;
  restTotal: number;
  /** The set whose completion started the current rest. */
  restSetId: string | null;
  /** Rest the athlete chose for an exercise. Persists across workouts and always wins. */
  restOverrides: Record<string, number>;
  /** Rest this plan/routine prescribes. Session-scoped, so it never edits a saved preference. */
  /** Keyed by the session slot key, not the exercise id: one day can program the same movement twice with different rests. */
  restPrescribed: Record<string, number>;
  previous: Record<string, PreviousSet[]>;
  adaptation: { mode: TrainingMode; label: string; reason: string } | null;

  start: (day: WorkoutDay, missionDate: string) => void;
  startRoutine: (routine: Routine, missionDate: string) => void;
  /** Runs one day of a library plan with its own sets, reps, times and rest. */
  startPlanDay: (plan: WorkoutPlan, day: PlanDay, missionDate: string) => void;
  setIndex: (index: number) => void;
  updateSet: (exKey: string, setId: string, patch: Partial<SessionSet>) => void;
  toggleSet: (exKey: string, setId: string) => { completedExercise: boolean; startedRest: boolean; needsValue?: boolean };
  addSet: (exKey: string) => void;
  removeSet: (exKey: string, setId: string) => void;
  /** Prepends light ramp-up sets worked back from the first working set. */
  addWarmupSets: (exKey: string, count?: number) => void;
  removeExercise: (exKey: string) => void;
  replaceExercise: (exKey: string, nextId: string) => boolean;
  /** Appends library clips to the running workout and jumps to the first one added. */
  addExercises: (keys: string[]) => void;
  setRestFor: (exerciseId: string, seconds: number) => void;
  /** Rest for an exercise: the athlete's choice, else what this workout prescribes, else the clip's. */
  restFor: (exerciseId: string, slotKey?: string) => number;
  startRest: (seconds: number) => void;
  adjustRest: (delta: number) => void;
  endRest: () => void;
  minimize: () => void;
  expand: () => void;
  buildMission: () => CompletedMission | null;
  finish: () => void;
  discard: () => void;
}

const WEIGHTED_EQUIPMENT = ['barbell', 'dumbbell', 'kettlebell', 'plate', 'sandbag', 'ammo', 'weight', 'cable', 'machine', 'vest'];

function isWeighted(ex: Exercise) {
  return ex.equipment.some((item) => WEIGHTED_EQUIPMENT.some((w) => item.toLowerCase().includes(w)));
}

function kindFor(ex: Exercise): SetKind {
  if (ex.reps) return 'reps';
  if (ex.duration_seconds) return 'time';
  if (ex.distance) return 'distance';
  return 'reps';
}

const STALE_SESSION_MS = 12 * 60 * 60 * 1000;
/** Idle longer than this and the workout is treated as having ended at its last activity. */
export const IDLE_SESSION_MS = 45 * 60 * 1000;

/**
 * Minutes to record for a workout. One left running after the last set (phone in a
 * bag, app closed) ends at that last activity, not when someone finally taps Finish,
 * so forgotten time never counts as training. Past the stale cutoff the clock is
 * meaningless and the estimate is used.
 */
export function sessionMinutes(startedAt: number | null, lastActivityAt: number | null, now: number, estimatedMinutes: number): number {
  if (startedAt === null) return estimatedMinutes;
  const last = lastActivityAt ?? startedAt;
  const end = now - last > IDLE_SESSION_MS ? Math.min(now, last + 60_000) : now;
  const elapsed = end - startedAt;
  return elapsed >= 0 && elapsed <= STALE_SESSION_MS ? Math.max(1, Math.round(elapsed / 60000)) : estimatedMinutes;
}

/**
 * Typing a weight rewrote the whole workout to disk on every keystroke. Writes are coalesced
 * to one per second, and flushed immediately when the app leaves the foreground so nothing
 * in flight is lost if iOS kills us.
 */
const debouncedStorage = (() => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: [string, string] | null = null;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    const [key, value] = pending;
    pending = null;
    void AsyncStorage.setItem(key, value).catch((e: unknown) => reportHandled(e, 'session.persist'));
  };
  AppState.addEventListener('change', (next) => {
    if (next !== 'active') flush();
  });
  return {
    /** Write now instead of in a second: a ticked set, a finish or a discard must survive a crash. */
    flushNow: flush,
    getItem: (key: string) => AsyncStorage.getItem(key),
    setItem: (key: string, value: string) => {
      pending = [key, value];
      if (!timer) timer = setTimeout(flush, 1000);
      return Promise.resolve();
    },
    removeItem: (key: string) => {
      pending = null;
      clearTimeout(timer);
      timer = undefined;
      return AsyncStorage.removeItem(key);
    },
  };
})();

let setSeq = 0;
const newSetId = () => `s${Date.now().toString(36)}${(setSeq++).toString(36)}`;

function previousWeight(previous?: PreviousSet): number | undefined {
  if (previous?.weight == null) return undefined;
  const unit = useUserStore.getState().profile?.settings.units === 'metric' ? 'kg' : 'lb';
  // A weight carried across a unit switch is rounded to something that can be loaded:
  // 100 lb used to come back as 45.36 kg. `convertSessionWeights` rounds the same way.
  if (previous.unit && previous.unit !== unit) return Math.round(toUnit(previous.weight, previous.unit, unit) * 2) / 2;
  return Math.round(previous.weight * 100) / 100;
}

function buildSets(ex: Exercise, count: number, previous?: PreviousSet[]): SessionSet[] {
  return Array.from({ length: count }, (_, i) => {
    const prev = previous?.[i] ?? previous?.[previous.length - 1];
    return {
      id: newSetId(),
      reps: ex.reps,
      weight: previousWeight(prev),
      seconds: ex.duration_seconds,
      distance: ex.distance,
      done: false,
    };
  });
}

export function buildSessionExercises(day: WorkoutDay, previous: Record<string, PreviousSet[]>): SessionExercise[] {
  const list: SessionExercise[] = [];
  day.sections.forEach((section) => {
    section.exercises.forEach((exerciseId, i) => {
      const ex = getExerciseById(exerciseId);
      if (!ex) return;
      const required = Math.max(1, ex.sets || 1);
      list.push({
        key: `${section.id}:${i}:${exerciseId}`,
        exerciseId,
        section: section.title,
        kind: kindFor(ex),
        weighted: isWeighted(ex),
        requiredSets: required,
        sets: buildSets(ex, required, previous[exerciseId]),
      });
    });
  });
  return list;
}


/** Converts the running workout's weights when the user changes units mid-session. */
export function convertSessionWeights(to: 'lb' | 'kg') {
  const round = (n: number) => Math.round(n * 2) / 2;
  useSessionStore.setState((s) => ({
    exercises: s.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((st) => (st.weight ? { ...st, weight: round(to === 'kg' ? st.weight * KG_PER_LB : st.weight / KG_PER_LB) } : st)),
    })),
  }));
}

/**
 * Best single effort in a set list, on one comparable scale per kind:
 * an Epley 1RM estimate for weighted reps, plain reps for bodyweight, seconds for
 * holds. Returns null when there is nothing measurable to compare.
 */
function hasComparableNumbers(st: { reps?: number; weight?: number; seconds?: number }) {
  return !!st && [st.reps, st.weight, st.seconds].every((value) => value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0));
}

function bestEffort(kind: SetKind, sets: { reps?: number; weight?: number; seconds?: number }[], weighted = false): number | null {
  let best: number | null = null;
  for (const st of sets) {
    if (!hasComparableNumbers(st)) continue;
    let value: number | null = null;
    if (kind === 'time') value = st.seconds && st.seconds > 0 ? st.seconds : null;
    else if (kind === 'reps' && weighted && st.weight && st.reps) value = estimated1RM(st.weight, st.reps);
    else if (kind === 'reps' && !weighted && st.reps && st.reps > 0) value = st.reps;
    if (value != null && Number.isFinite(value) && value > 0 && (best == null || value > best)) best = value;
  }
  return best;
}

export const isExerciseDone = (e: SessionExercise) => e.sets.filter((s) => s.done && !s.warmup).length >= e.requiredSets;

export function hasSetResult(kind: SetKind, set: SessionSet): boolean {
  const positive = (n: number | undefined) => typeof n === 'number' && Number.isFinite(n) && n > 0;
  return kind === 'reps' ? positive(set.reps) : kind === 'time' ? positive(set.seconds) : !!set.distance?.trim();
}

const initial = {
  active: false,
  minimized: false,
  workoutDayId: null,
  missionDate: null,
  title: '',
  estimatedMinutes: 0,
  rewardXp: 0,
  exercises: [] as SessionExercise[],
  index: 0,
  startedAt: null,
  lastActivityAt: null as number | null,
  restEndsAt: null,
  restTotal: 0,
  restSetId: null as string | null,
  restPrescribed: {} as Record<string, number>,
  adaptation: null as SessionState['adaptation'],
};

/** A choice only affects a newly started session, never a workout underway. */
function applySessionChoice(exercises: SessionExercise[], missionDate: string, estimatedMinutes: number, rewardXp: number) {
  const mode = getTodaysTrainingChoice(useReadinessStore.getState().trainingChoice);
  if (mode === 'planned') return { exercises, missionDate, estimatedMinutes, rewardXp, adaptation: null as SessionState['adaptation'] };
  if (mode === 'recovery') {
    const recovery: WorkoutDay = {
      id: `recovery:${getLocalDateKey()}`, week: 0, day: 0, title: 'Recovery mission', objective: 'Move gently and keep comfortable ranges.', estimated_duration: 8,
      sections: [{ id: 'recovery', type: 'recovery', title: 'Easy movement', instructions: 'Stay comfortable. Skip anything that does not feel right.', exercises: ['base_march_in_place', 'base_arm_circles', 'base_mobility_flow'] }],
      rewards: { xp: 15, coins: 0 },
    };
    return {
      exercises: buildSessionExercises(recovery, {}), missionDate: getLocalDateKey(), estimatedMinutes: 8, rewardXp: 15,
      workoutDayId: recovery.id, title: recovery.title,
      adaptation: { mode, label: 'Recovery option', reason: 'You chose easy movement today. Your planned workout stays available.' } as SessionState['adaptation'],
    };
  }
  const shortenDistance = (distance: string | undefined) => {
    // A range is still a measurable target. Course labels and interval totals
    // (e.g. a prescribed pyramid) stay intact rather than inventing a new route.
    const match = distance?.match(/^(\d+(?:\.\d+)?)(?:\s*[-–—]\s*(\d+(?:\.\d+)?))?\s*(m|km|mi|mile|miles|meter|meters|minute|minutes|min|yard|yards|yd|yds)$/i);
    if (!match) return distance;
    const low = Number(match[1]);
    const high = match[2] ? Number(match[2]) : undefined;
    if (!Number.isFinite(low) || low <= 0 || (high !== undefined && (!Number.isFinite(high) || high < low))) return distance;
    const step = /^(?:km|mi|mile|miles)$/i.test(match[3]) || match[1].includes('.') || match[2]?.includes('.') ? 0.1 : 1;
    const reduce = (value: number) => Math.min(value, Math.max(step, Number((Math.floor(value * 2 / 3 / step) * step).toFixed(1))));
    const nextLow = reduce(low);
    const nextHigh = high === undefined ? undefined : reduce(high);
    if (nextLow === low && nextHigh === high) return distance;
    return `${nextLow}${nextHigh === undefined ? '' : `-${nextHigh}`} ${match[3]}`;
  };
  let changed = false;
  const preserved = new Set<string>();
  const shorter = exercises.map((exercise) => {
    const clip = getExerciseById(exercise.exerciseId);
    if (clip?.category === 'warmup' || clip?.category === 'recovery') return exercise;
    const working = exercise.sets.filter((set) => !set.warmup);
    const target = Math.max(1, Math.floor(working.length * 2 / 3));
    const single = working.length === 1;
    if (working.length > target) changed = true;
    const reduced = working.slice(0, target).map((set) => {
      if (!single) return set;
      const next = {
        ...set,
        reps: exercise.kind === 'reps' && set.reps ? Math.max(1, Math.floor(set.reps * 2 / 3)) : set.reps,
        seconds: exercise.kind === 'time' && set.seconds ? Math.min(set.seconds, Math.max(1, Math.floor(set.seconds * 2 / 3))) : set.seconds,
        distance: exercise.kind === 'distance' ? shortenDistance(set.distance) : set.distance,
      };
      if (next.reps !== set.reps || next.seconds !== set.seconds || next.distance !== set.distance) changed = true;
      else preserved.add(exercise.prescribedName ?? clip?.name ?? 'One movement');
      return next;
    });
    return { ...exercise, sets: [...exercise.sets.filter((set) => set.warmup), ...reduced], requiredSets: Math.min(exercise.requiredSets, reduced.length) };
  });
  const kept = preserved.size ? ` Targets kept as prescribed: ${Array.from(preserved).join(', ')}.` : '';
  return {
    exercises: shorter, missionDate, estimatedMinutes: changed ? Math.max(1, Math.round(estimatedMinutes * 0.7)) : estimatedMinutes, rewardXp: changed ? Math.max(1, Math.round(rewardXp * 0.7)) : rewardXp,
    adaptation: { mode, label: changed ? 'Shorter session' : 'Original targets kept', reason: changed ? `Working volume is reduced. Completing these adjusted targets counts as your plan day.${kept}` : `This session has no working targets that can be safely reduced. Your original targets, time estimate and rewards are kept.${kept}` } as SessionState['adaptation'],
  };
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      ...initial,
      restOverrides: {},
      previous: {},

      start: (day, missionDate) => {
        if (get().active) return get().expand();
        const readiness = useReadinessStore.getState();
        const focus = getTrainingFocus(useUserStore.getState().profile, readiness.testScores ?? {}, readiness.targetScores ?? {});
        const focusedDay = prioritizeWorkout(day, focus, getExerciseById);
        const exercises = buildSessionExercises(focusedDay, get().previous);
        if (!exercises.length) return;
        const choice = applySessionChoice(exercises, missionDate, day.estimated_duration, day.rewards.xp);
        set({
          ...initial,
          active: true,
          minimized: false,
          workoutDayId: day.id,
          title: day.title,
          index: 0,
          startedAt: Date.now(),
          lastActivityAt: Date.now(),
          restEndsAt: null,
          restTotal: 0,
          ...choice,
          adaptation: choice.adaptation ?? (focusedDay !== day && focus ? { mode: 'planned', label: focus.title, reason: `${focus.eventName} work comes first after your warm-up, based on your logged scores.` } : null),
        });
      },

      startRoutine: (routine, missionDate) => {
        if (get().active) return get().expand();
        const previous = get().previous;
        const exercisesList: SessionExercise[] = routine.items.flatMap((it, i) => {
          const id = libraryExerciseId(it.key);
          const ex = getExerciseById(id);
          if (!ex) return [];
          const sets = Array.from({ length: Math.min(50, Math.max(1, it.sets)) }, (_, n) => {
            const prev = previous[id]?.[n] ?? previous[id]?.[previous[id].length - 1];
            return { id: newSetId(), reps: ex.reps ? it.reps : undefined, seconds: ex.duration_seconds, distance: ex.distance, weight: previousWeight(prev), done: false };
          });
          return [{ key: `${routine.id}:${i}:${it.key}`, exerciseId: id, section: routine.name, kind: kindFor(ex), weighted: isWeighted(ex), requiredSets: sets.length, sets }];
        });
        const prescribed: Record<string, number> = {};
        routine.items.forEach((it, i) => (prescribed[`${routine.id}:${i}:${it.key}`] = it.rest));
        if (!exercisesList.length) return;
        const choice = applySessionChoice(exercisesList, missionDate, routineMinutes(routine), 20 + routine.items.length * 5);
        set({
          ...initial,
          active: true,
          minimized: false,
          workoutDayId: `routine:${routine.id}`,
          title: routine.name,
          index: 0,
          startedAt: Date.now(),
          lastActivityAt: Date.now(),
          restEndsAt: null,
          restTotal: 0,
          restPrescribed: prescribed,
          ...choice,
        });
      },

      startPlanDay: (plan, day, missionDate) => {
        if (get().active) return get().expand();
        const previous = get().previous;
        const prescribed: Record<string, number> = {};
        const exercisesList: SessionExercise[] = day.exercises.flatMap((slot, i) => {
          if (!slot.video_key) return [];
          const id = libraryExerciseId(slot.video_key);
          const ex = getExerciseById(id);
          if (!ex) return [];
          const kind: SetKind = slot.measure === 'time' ? 'time' : slot.measure === 'distance' ? 'distance' : 'reps';
          const setCount = Math.max(1, slot.sets);
          // `total_reps` means the number is the WHOLE job across the sets, which is
          // how the preview reads it ("40 total"). Prefilling every set with it turned
          // a 40-rep prescription into 2 x 40 = 80 — and a 100-rep one into 300.
          // Split evenly, remainder on the earlier sets, so the total is what was asked.
          const totalRepsPerSet = (n: number) => {
            const total = slot.reps ?? 0;
            if (!total) return undefined;
            const base = Math.floor(total / setCount);
            return base + (n < total % setCount ? 1 : 0);
          };
          const sets = Array.from({ length: setCount }, (_, n) => {
            const prev = previous[id]?.[n] ?? previous[id]?.[previous[id].length - 1];
            return {
              id: newSetId(),
              reps: kind === 'reps'
                ? (slot.total_reps ? totalRepsPerSet(n) : (slot.rep_scheme?.[n] ?? slot.reps))
                : undefined,
              seconds: kind === 'time' ? slot.duration_seconds : undefined,
              distance: kind === 'distance' && slot.distance_meters ? `${slot.distance_meters} m` : undefined,
              weight: previousWeight(prev),
              done: false,
            };
          });
          prescribed[`${day.id}:${i}:${slot.video_key}`] = slot.rest_seconds;
          // Counted before the warm-ups go in. `isExerciseDone` only counts working
          // sets, so folding warm-ups into requiredSets made the target unreachable:
          // the exercise never ticked, Finish never appeared, and because buildMission
          // filters on isExerciseDone the whole exercise was dropped from the saved
          // workout — no XP, no PR check, absent from history.
          const workingSets = sets.length;
          if (slot.warmup_sets) {
            const w = Math.min(3, slot.warmup_sets);
            const fr = [0.5, 0.7, 0.85].slice(-w);
            const rp = [8, 5, 3].slice(-w);
            sets.unshift(...fr.map((_, n) => ({ id: newSetId(), warmup: true, reps: rp[n], seconds: undefined, distance: undefined, weight: undefined, done: false })));
          }
          const prescribedName = slot.name && slot.name !== ex.name ? slot.name : undefined;
          const supersetGroup = typeof slot.superset_group === 'string' ? slot.superset_group : undefined;
          return [{ key: `${day.id}:${i}:${slot.video_key}`, exerciseId: id, prescribedName, supersetGroup, section: day.title, kind, weighted: isWeighted(ex), requiredSets: workingSets, sets }];
        });
        if (!exercisesList.length) return;
        const choice = applySessionChoice(exercisesList, missionDate, day.estimated_minutes, 20 + exercisesList.length * 5);
        set({
          ...initial,
          active: true,
          minimized: false,
          workoutDayId: planSessionId(plan.id, day.id),
          title: `${plan.title} · ${day.title}`,
          index: 0,
          startedAt: Date.now(),
          lastActivityAt: Date.now(),
          restEndsAt: null,
          restTotal: 0,
          restPrescribed: prescribed,
          ...choice,
        });
      },

      setIndex: (index) => set({ index: Math.max(0, Math.min(index, get().exercises.length - 1)) }),

      updateSet: (exKey, setId, patch) => {
        set((s) => ({
          lastActivityAt: Date.now(),
          exercises: s.exercises.map((e) => {
            if (e.key !== exKey) return e;
            const at = e.sets.findIndex((st) => st.id === setId);
            const edited = e.sets[at];
            if (!edited) return e;
            // A weight carries down to the sets still to do, so it is typed once rather
            // than once per set. Only sets that are empty or still hold the value this one
            // just had are touched: anything the athlete set differently, or already
            // logged, is theirs. Warm-ups and working sets don't fill each other.
            // This runs on every keystroke, so clearing the field clears its followers too:
            // otherwise they would be stranded on a half-typed number and stop following.
            const carries = !!edited && 'weight' in patch && patch.weight !== edited.weight;
            const carry = typeof patch.weight === 'number' && patch.weight > 0 ? patch.weight : undefined;
            // Reps carry the same way, but only a real number does: a prescribed pyramid
            // (10, 8, 6) has different values per set, so it is never flattened.
            const reps = edited && typeof patch.reps === 'number' && patch.reps > 0 && patch.reps !== edited.reps ? patch.reps : undefined;
            return { ...e, sets: e.sets.map((st, i) => {
              if (st.id !== setId) {
                if (i <= at || st.done || !!st.warmup !== !!edited.warmup) return st;
                const weightFollows = carries && (st.weight == null || st.weight === edited.weight);
                const repsFollow = reps !== undefined && (st.reps == null || st.reps === edited.reps);
                if (!weightFollows && !repsFollow) return st;
                return { ...st, ...(weightFollows ? { weight: carry } : null), ...(repsFollow ? { reps } : null) };
              }
              const next = { ...st, ...patch };
              return next.done && !hasSetResult(e.kind, next) ? { ...next, done: false } : next;
            }) };
          }),
        }));
        if (get().restSetId === setId && !get().exercises.find((e) => e.key === exKey)?.sets.find((st) => st.id === setId)?.done) get().endRest();
      },

      toggleSet: (exKey, setId) => {
        const before = get().exercises.find((e) => e.key === exKey);
        if (!before) return { completedExercise: false, startedRest: false };
        const target = before.sets.find((st) => st.id === setId);
        if (!target) return { completedExercise: false, startedRest: false };
        const nowDone = !target.done;
        // AMRAP/failure sets have no prescribed rep count. Substituting the clip's
        // generic default would invent work and PRs. Cleared/invalid inputs likewise
        // need the athlete's actual result before they can be logged.
        if (nowDone && !hasSetResult(before.kind, target)) return { completedExercise: false, startedRest: false, needsValue: true };
        const exercises = get().exercises.map((e) =>
          e.key !== exKey ? e : { ...e, sets: e.sets.map((st) => (st.id === setId ? { ...st, done: nowDone } : st)) },
        );
        set({ exercises, lastActivityAt: Date.now() });
        const after = exercises.find((e) => e.key === exKey)!;
        const completedExercise = nowDone && isExerciseDone(after) && !isExerciseDone(before);
        // Un-logging the set that started the rest cancels that rest.
        if (!nowDone && get().restSetId === setId) get().endRest();
        let startedRest = false;
        // Resting after the last set matters too (circuits, supersets, next exercise).
        if (nowDone) {
          const rest = get().restFor(after.exerciseId, after.key);
          if (rest > 0) {
            get().startRest(rest);
            set({ restSetId: setId });
            startedRest = true;
          }
        }
        debouncedStorage.flushNow();
        return { completedExercise, startedRest };
      },

      removeSet: (exKey, setId) => {
        const exercise = get().exercises.find((e) => e.key === exKey);
        const target = exercise?.sets.find((st) => st.id === setId);
        if (!exercise || !target || (!target.warmup && exercise.sets.filter((st) => !st.warmup).length <= 1)) return;
        if (get().restSetId === setId) get().endRest();
        set((s) => ({
          exercises: s.exercises.map((e) => {
            if (e.key !== exKey) return e;
            const sets = e.sets.filter((st) => st.id !== setId);
            return { ...e, sets, requiredSets: Math.min(e.requiredSets, sets.filter((st) => !st.warmup).length) };
          }),
        }));
      },

      addWarmupSets: (exKey, count = 3) => {
        const fractions = [0.5, 0.7, 0.85].slice(-count);
        const reps = [8, 5, 3].slice(-count);
        // Plates come in different sizes per unit: 5 lb steps are right on an
        // imperial bar, but a metric lifter loads 2.5 kg. Rounding everyone to 5
        // handed kg users warm-ups they could not actually load.
        const metric = useUserStore.getState().profile?.settings.units === 'metric';
        const step = metric ? 2.5 : 5;
        const roundToStep = (w: number) => Math.max(step, Math.round(w / step) * step);
        set((s) => ({
          exercises: s.exercises.map((e) => {
            if (e.key !== exKey || e.sets.some((st) => st.warmup)) return e;
            const work = e.sets.find((st) => !st.warmup);
            const warmups: SessionSet[] = fractions.map((f, i) => ({
              id: newSetId(),
              warmup: true,
              reps: reps[i],
              weight: work?.weight ? roundToStep(work.weight * f) : undefined,
              seconds: work?.seconds,
              done: false,
            }));
            return { ...e, sets: [...warmups, ...e.sets] };
          }),
        }));
      },

      addSet: (exKey) =>
        set((s) => ({
          exercises: s.exercises.map((e) => {
            if (e.key !== exKey) return e;
            const last = [...e.sets].reverse().find((st) => !st.warmup) ?? e.sets[e.sets.length - 1];
            // An added set is part of the exercise, so it raises the bar the same way
            // `removeSet` lowers it. Leaving `requiredSets` alone meant ticking the
            // last ORIGINAL set already satisfied `isExerciseDone`, so the pager
            // auto-advanced and the athlete had to swipe back to log the extra set.
            return {
              ...e,
              requiredSets: e.requiredSets + 1,
              sets: [...e.sets, { id: newSetId(), reps: last?.reps, weight: last?.weight, seconds: last?.seconds, distance: last?.distance, done: false }],
            };
          }),
        })),

      removeExercise: (exKey) => {
        const removed = get().exercises.find((e) => e.key === exKey);
        if (removed?.sets.some((st) => st.id === get().restSetId)) get().endRest();
        set((s) => {
          const currentKey = s.exercises[s.index]?.key;
          const exercises = s.exercises.filter((e) => e.key !== exKey);
          const currentIndex = exercises.findIndex((e) => e.key === currentKey);
          return { exercises, index: currentIndex >= 0 ? currentIndex : Math.min(s.index, Math.max(0, exercises.length - 1)) };
        });
      },

      replaceExercise: (exKey, nextId) => {
        const current = get().exercises.find((e) => e.key === exKey);
        const replacement = getExerciseById(nextId);
        // Completed sets belong to the original movement. Relabelling them as the
        // replacement creates false history and PRs. Let the athlete uncheck first.
        if (!current || !replacement || current.sets.some((st) => st.done)) return false;
        set((s) => ({
          exercises: s.exercises.map((e) => {
            if (e.key !== exKey) return e;
            const kind = kindFor(replacement);
            return {
              ...e,
              exerciseId: nextId,
              prescribedName: undefined,
              kind,
              weighted: isWeighted(replacement),
              sets: e.sets.map((st) => ({
                ...st,
                weight: undefined,
                reps: kind === 'reps' ? (kind === e.kind ? st.reps : replacement.reps) : undefined,
                seconds: kind === 'time' ? (kind === e.kind ? st.seconds : replacement.duration_seconds) : undefined,
                distance: kind === 'distance' ? (kind === e.kind ? st.distance : replacement.distance) : undefined,
              })),
            };
          }),
        }));
        return true;
      },

      addExercises: (keys) =>
        set((s) => {
          const added: SessionExercise[] = keys.flatMap((k, i) => {
            const id = libraryExerciseId(k);
            const ex = getExerciseById(id);
            if (!ex) return [];
            const count = Math.max(1, ex.sets || 3);
            return [{ key: `added:${Date.now().toString(36)}:${i}:${k}`, exerciseId: id, section: 'Added', kind: kindFor(ex), weighted: isWeighted(ex), requiredSets: count, sets: buildSets(ex, count, s.previous[id]) }];
          });
          if (!added.length) return s;
          // Stay on the set you were logging; the toast offers the jump instead of
          // yanking you to the end of the list mid-exercise.
          return { exercises: [...s.exercises, ...added] };
        }),

      setRestFor: (exerciseId, seconds) => set((s) => ({ restOverrides: { ...s.restOverrides, [exerciseId]: seconds } })),

      restFor: (exerciseId, slotKey) => {
        const s = get();
        const prescribed = slotKey ? s.restPrescribed[slotKey] : undefined;
        return s.restOverrides[exerciseId] ?? prescribed ?? getExerciseById(exerciseId)?.rest_seconds ?? 0;
      },
      startRest: (seconds) => set({ restEndsAt: Date.now() + seconds * 1000, restTotal: seconds }),
      adjustRest: (delta) =>
        set((s) => {
          if (!s.restEndsAt) return s;
          const next = Math.max(Date.now() + 1000, s.restEndsAt + delta * 1000);
          // Keep the ring honest: total must cover what's actually left.
          const remaining = Math.ceil((next - Date.now()) / 1000);
          return { restEndsAt: next, restTotal: Math.max(remaining, s.restTotal + delta) };
        }),
      endRest: () => {
        set({ restEndsAt: null, restTotal: 0, restSetId: null });
        void cancelRestDone();
      },
      minimize: () => set({ minimized: true }),
      expand: () => set({ minimized: false }),

      buildMission: () => {
        const s = get();
        if (!s.active || !s.workoutDayId || !s.missionDate) return null;
        // Today's sets are in the unit set right now; history carries its own.
        const unit: 'lb' | 'kg' = useUserStore.getState().profile?.settings.units === 'metric' ? 'kg' : 'lb';
        const completed = s.exercises.filter(isExerciseDone);
        const logged = s.exercises.filter((e) => e.sets.some((st) => st.done && !st.warmup));
        const exercises: CompletedExercise[] = logged.map((e) => {
          const ex = getExerciseById(e.exerciseId);
          // Working sets only, matching the exercise log and isExerciseDone. Counting
          // warm-ups here made the summary and the log disagree about the same workout.
          const done = e.sets.filter((st) => st.done && !st.warmup);
          const reps = done.reduce((sum, st) => sum + (st.reps ?? 0), 0);
          const secs = done.reduce((sum, st) => sum + (st.seconds ?? 0), 0);
          const distances = done.map((st) => st.distance?.trim()).filter((d): d is string => !!d);
          // A personal record: today's best effort on this movement beats every
          // previous session's. The log has not been written yet at this point, so
          // the history compared against genuinely excludes today.
          const today = bestEffort(e.kind, done, e.weighted);
          const key = ex ? exerciseLogKey(ex) : e.exerciseId;
          // Shared clips and historical aliases can contain different movements.
          // Preserve that history, but only known equivalent work can earn a PR.
          const history = e.prescribedName ? [] : (useExerciseLogStore.getState().logs[key] ?? [])
            .filter((entry) => (entry.unit === 'lb' || entry.unit === 'kg') && isSameCanonicalMovement(entry.movement, e.exerciseId));
          // History is stored in whatever unit was set when it was lifted, and today's
          // sets are in the current one. Comparing the raw numbers meant switching
          // lb -> kg ended PRs forever (45 kg never beats a 100 lb history) and kg -> lb
          // awarded a false PR on every weighted lift, plus 25 XP each. The Records tab
          // already converts, so the PR badge and the Records tab disagreed about the
          // same lift.
          const previousBest = history.reduce<number | null>((best, entry) => {
            const validSets = entry.sets.filter(hasComparableNumbers);
            const sets = entry.unit === unit
              ? validSets
              : validSets.map((st) => (st.weight ? { ...st, weight: toUnit(st.weight, entry.unit, unit) } : st));
            const value = bestEffort(e.kind, sets, e.weighted);
            return value != null && (best == null || value > best) ? value : best;
          }, null);
          // Needs a prior session to beat — the first time you do a movement is not a PR.
          const isPr = today != null && previousBest != null && today > previousBest;
          return {
            exercise_id: e.exerciseId,
            // Only rep work reports reps. A plank or a ruck used to fall back to the
            // exercise's nominal rep count, inflating total_reps and the rep badges
            // with reps nobody performed.
            completed_reps: e.kind === 'reps' ? reps : undefined,
            completed_sets: done.length,
            completed_duration_seconds: e.kind === 'time' ? secs : undefined,
            completed_distance: e.kind === 'distance' && distances.length ? distances.join(', ') : undefined,
            xp_earned: isExerciseDone(e) ? ex?.xp_value || 0 : 0,
            is_personal_record: isPr,
          };
        });
        const isPerfect = completed.length === s.exercises.length && s.exercises.length > 0;
        const prCount = exercises.filter((e) => e.is_personal_record).length;
        const totalXp = exercises.reduce((sum, e) => sum + e.xp_earned, 0);
        // A session left open overnight would otherwise log hundreds of minutes of
        // "training". Past the stale cutoff the clock is meaningless, so fall back to
        // what the workout was estimated to take.
        const minutes = sessionMinutes(s.startedAt, s.lastActivityAt, Date.now(), s.estimatedMinutes);
        return {
          mission_date: s.missionDate,
          workout_day_id: s.workoutDayId,
          exercises,
          total_xp: totalXp,
          completion_bonus: !logged.length ? 0 : isPerfect ? s.rewardXp : Math.floor(s.rewardXp * 0.5),
          is_perfect: isPerfect,
          has_personal_record: prCount > 0,
          pr_bonus: prCount * 25,
          duration_minutes: minutes,
          completed_at: new Date().toISOString(),
        };
      },

      finish: () => {
        if (!get().active) return;
        void cancelRestDone();
        // Every completed set goes into the exercise's own history (History, Charts, Records).
        const at = new Date().toISOString();
        const unit = useUserStore.getState().profile?.settings.units === 'metric' ? 'kg' : 'lb';
        // One write for the whole workout: a write per exercise re-serialised the full log each time.
        useExerciseLogStore.getState().recordMany(get().exercises.flatMap((e) => {
          const sets = e.sets.filter((st) => st.done && !st.warmup).map(({ reps, weight, seconds, distance }) => ({ reps, weight, seconds, distance }));
          if (!sets.length) return [];
          const logged = getExerciseById(e.exerciseId);
          const key = logged ? exerciseLogKey(logged) : e.exerciseId;
          return [{ key, entry: { id: `${get().startedAt ?? at}:${e.key}`, at, workoutTitle: get().title, unit, sets, movement: { exerciseId: e.exerciseId, ...(e.prescribedName ? { prescribedName: e.prescribedName } : {}) } } }];
        }));

        const planDay = parsePlanSessionId(get().workoutDayId);
        if (planDay && get().exercises.length && get().exercises.every(isExerciseDone)) {
          usePlanLibraryStore.getState().markDayDone(planDay.dayId, planDay.planId);
        }
        // Remember what was lifted so the next session can show it in the "Previous" column.
        const previous = { ...get().previous };
        get().exercises.forEach((e) => {
          const done = e.sets.filter((st) => st.done && !st.warmup);
          if (done.length) {
            // Re-inserted so the trim below drops the least recently used, not the first ever logged.
            delete previous[e.exerciseId];
            previous[e.exerciseId] = done.map(({ reps, weight, seconds, distance }) => ({ reps, weight, seconds, distance, unit }));
          }
        });
        // Keep the most recent exercises only: this blob is rewritten on every set logged.
        const trimmed = Object.fromEntries(Object.entries(previous).slice(-200));
        set({ ...initial, previous: trimmed });
        // Without this a kill within a second of Save brought the finished workout back as active.
        debouncedStorage.flushNow();
      },

      discard: () => {
        void cancelRestDone();
        set({ ...initial });
        debouncedStorage.flushNow();
      },
    }),
    {
      name: '@gruntz_session',
      version: 1,
      // Identity: every saved copy is version 1. Bumping `version` needs a real migration here.
      migrate: (persisted) => persisted as Partial<SessionState>,
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (s) => ({
        active: s.active,
        // Reopen exactly as the user left it (full screen mid-set, or the mini bar).
        minimized: s.active ? s.minimized : false,
        workoutDayId: s.workoutDayId,
        missionDate: s.missionDate,
        title: s.title,
        estimatedMinutes: s.estimatedMinutes,
        rewardXp: s.rewardXp,
        adaptation: s.adaptation,
        exercises: s.exercises,
        index: s.index,
        startedAt: s.startedAt,
        lastActivityAt: s.lastActivityAt,
        restOverrides: s.restOverrides,
        restPrescribed: s.restPrescribed,
        previous: s.previous,
        // Rest is a wall-clock deadline, so it keeps counting down while the phone is locked.
        restEndsAt: s.restEndsAt,
        restTotal: s.restTotal,
        restSetId: s.restSetId,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state?.active) return;
        const patch: Partial<SessionState> = {};
        if (state.restEndsAt && state.restEndsAt <= Date.now()) Object.assign(patch, { restEndsAt: null, restTotal: 0, restSetId: null });
        // A workout left open overnight comes back as the mini bar, not full screen.
        if (state.startedAt && Date.now() - state.startedAt > STALE_SESSION_MS) patch.minimized = true;
        if (Object.keys(patch).length) useSessionStore.setState(patch);
      },
    },
  ),
);
