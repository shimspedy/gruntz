import { useMemo, useSyncExternalStore } from 'react';
import { getProgramById } from '../data/programs';
import { getProgramMaxWeek } from '../data/programWorkouts';
import { getWorkoutPlan, type WorkoutPlan } from '../data/workoutPlans';
import { getPlanWeek } from '../features/plan';
import { mondayOfWeek } from '../features/retention';
import { scheduleFor } from '../features/trainingSchedule';
import { useNow } from '../hooks/useNow';
import { nextPlanDay, planSessionId, useActivePlanDeferred, usePlanLibraryStore } from '../store/usePlanLibraryStore';
import { useProgramStore } from '../store/useProgramStore';
import { useUserStore } from '../store/useUserStore';
import type { ProgramId, UserProfile } from '../types';
import { getLocalDateKey, parseLocalDateKey } from '../utils/dateKey';
import { trainingWeekdays } from '../utils/trainingDays';

interface MissionSchedule {
  name: string;
  date: string;
  planned: boolean;
  done: boolean;
  title?: string;
  days: string[];
}

function subscribeToPlanHydration(update: () => void) {
  const start = usePlanLibraryStore.persist.onHydrate(update);
  const finish = usePlanLibraryStore.persist.onFinishHydration(update);
  return () => { start(); finish(); };
}

function libraryDays(plan: WorkoutPlan, completed: string[], claims: Set<string>, date: string) {
  const logged = plan.days.find(day => claims.has(date + ':' + planSessionId(plan.id, day.id)));
  const next = nextPlanDay(plan, completed);
  // nextPlanDay wraps to day one after a cycle. Only the plan detail may offer a restart.
  return { logged, next: next && !completed.includes(next.id) ? next : undefined };
}

function programDays(program: ProgramId | null, week: number, profile: UserProfile, claims: Set<string>, anchor: Date) {
  if (!program || !Number.isInteger(week) || week < 1 || week > getProgramMaxWeek(program)) return undefined;
  const info = getProgramById(program);
  if (!info) return undefined;
  const calendar = getPlanWeek(program, week, profile, claims, anchor);
  const today = calendar.find(day => day.isToday);
  if (!today || !calendar.some(day => day.workout)) return undefined;
  return { name: info.name, calendar, today };
}

// Resolve again on tap. Neither the WebView nor an old Home card can choose a
// workout ID or claim date. Only these native preview screens can start a session.
export function missionPreview() {
  const user = useUserStore.getState();
  const program = useProgramStore.getState();
  if (!user.hasHydrated || user.hydrationFailed || !user.profile || !program.hasHydrated ||
      program.hydrationFailed || !usePlanLibraryStore.persist.hasHydrated()) return undefined;
  const { activePlanId, completedDayIds } = usePlanLibraryStore.getState();
  const anchor = new Date(Date.now());
  const claims = user.progress.claimed_missions;
  if (activePlanId) {
    const plan = getWorkoutPlan(activePlanId);
    if (!plan?.days.length) return { screen: 'ProgramSelect' } as const;
    const { logged, next } = libraryDays(plan, completedDayIds, claims, getLocalDateKey(anchor));
    if (logged) return { screen: 'WeeklyDebrief' } as const;
    if (!next) return { screen: 'LibraryPlanDetail', planId: plan.id } as const;
    return { screen: 'LibraryPlanDay', planId: plan.id, dayId: next.id } as const;
  }

  const days = programDays(program.selectedProgram, program.currentWeek, user.profile, claims, anchor);
  if (!days) return { screen: 'ProgramSelect' } as const;
  const next = days.calendar.find(day => !day.isPast && !day.completed && day.workout);
  if (days.today.completed || !next?.workout) return { screen: 'WeeklyDebrief' } as const;
  return { screen: 'WorkoutDetail', workoutId: next.workout.id, dateKey: next.dateKey } as const;
}

/** Only public catalog titles and this week's dates cross into Studio. */
export function useMissionSchedule(): MissionSchedule | undefined {
  const profile = useUserStore(s => s.profile);
  const claims = useUserStore(s => s.progress.claimed_missions);
  const userReady = useUserStore(s => s.hasHydrated && !s.hydrationFailed);
  const program = useProgramStore(s => s.selectedProgram);
  const week = useProgramStore(s => s.currentWeek);
  const programReady = useProgramStore(s => s.hasHydrated && !s.hydrationFailed);
  const libraryReady = useSyncExternalStore(subscribeToPlanHydration, usePlanLibraryStore.persist.hasHydrated);
  const activePlanId = usePlanLibraryStore(s => s.activePlanId);
  const completed = usePlanLibraryStore(s => s.completedDayIds);
  const { plan, pending } = useActivePlanDeferred();
  const date = getLocalDateKey(new Date(useNow(true, 60000)));

  return useMemo(() => {
    if (!userReady || !programReady || !libraryReady || !profile || pending) return undefined;
    const anchor = parseLocalDateKey(date);
    if (!anchor || (activePlanId && plan?.id !== activePlanId)) return undefined;

    // Train gives a followed library plan priority over a built-in program.
    // Its days run in order. Only a dated session claim proves a workout today.
    if (plan) {
      if (!plan.days.length) return undefined;
      const schedule = scheduleFor({ program, week, profile, onLibraryPlan: true });
      const weekdays = trainingWeekdays(schedule);
      const monday = mondayOfWeek(anchor);
      const days: string[] = [];
      for (let i = 0; i < 7; i++) {
        const day = new Date(monday);
        day.setDate(monday.getDate() + i);
        if (weekdays.includes(day.getDay())) days.push(getLocalDateKey(day));
      }
      const planned = days.includes(date);
      const { logged, next } = libraryDays(plan, completed, claims, date);
      if (!logged && !next) return undefined;
      const today = logged ?? (planned ? next : undefined);
      return { name: plan.title, date, days, planned, done: !!logged, ...(today && { title: today.title }) };
    }

    const resolved = programDays(program, week, profile, claims, anchor);
    if (!resolved) return undefined;
    const { name, calendar, today } = resolved;
    const days = calendar.filter(day => day.workout).map(day => day.dateKey);
    return {
      name, date, days, planned: !!today.workout, done: today.completed,
      ...(today.workout && { title: today.workout.title }),
    };
  }, [userReady, programReady, libraryReady, profile, pending, date, activePlanId, plan, program, week, claims, completed]);
}
