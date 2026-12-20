import type { CompletedMission, CompletedExercise } from '../types';
import { getExerciseById, libraryExerciseId } from '../data/exercises';
import { getLocalDateKey } from '../utils/dateKey';

function integer(value: unknown, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
}

/** Only a newly finished session gets a native claim. Never award XP on sync, edits or imports. */
export function studioMission(data: unknown, now = new Date()): CompletedMission | null {
  if (!data || typeof data !== 'object') return null;
  const { id, minutes, entries } = data as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(id) ||
      !Array.isArray(entries) || !entries.length || entries.length > 120) return null;
  const exercises: CompletedExercise[] = [];
  for (const item of entries) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(item.id)) continue;
    const sets = integer(item.sets, 100);
    if (!sets) continue;
    const ex = getExerciseById(libraryExerciseId(item.id));
    exercises.push({
      exercise_id: ex?.id ?? 'studio-' + item.id,
      completed_sets: sets, completed_reps: integer(item.reps, 5000),
      xp_earned: ex?.xp_value ?? 5, is_personal_record: false,
    });
  }
  if (!exercises.length) return null;
  return {
    mission_date: getLocalDateKey(now), workout_day_id: 'studio-' + id, exercises,
    total_xp: exercises.reduce((sum, ex) => sum + ex.xp_earned, 0),
    completion_bonus: 0, is_perfect: false, has_personal_record: false, pr_bonus: 0,
    duration_minutes: Math.max(1, integer(minutes, 720)), completed_at: now.toISOString(),
  };
}
