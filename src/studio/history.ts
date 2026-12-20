import { getSupabase } from '../services/supabaseClient';
import { useUserStore } from '../store/useUserStore';
import { guestId } from './origin';

type NativeWorkout = { at: number; name: string; sets: number; kg: number };

// The detailed log belongs to the native profile. Keep the WebView response bounded,
// and never send partial totals if the history is too large for one message.
const MAX_SESSIONS = 2000;
const EMPTY = { workouts: [] as NativeWorkout[] };

/** Read completed native sessions for the current profile. No imports, notes, raw sets,
 * mission claims (which also include Studio XP), health data or account identifiers. */
export async function studioHistory(uid: string): Promise<{ workouts: NativeWorkout[] }> {
  const { profile, hasHydrated } = useUserStore.getState();
  if (!hasHydrated || useUserStore.getState().hydrationFailed || !profile?.id || !uid) return EMPTY;

  // Load only when requested. The log can be a file-backed store on Android.
  const [{ default: storage }, { useExerciseLogStore, summarize }, { studioEraseState }] = await Promise.all([
    import('@react-native-async-storage/async-storage'), import('../store/useExerciseLogStore'), import('./erase'),
  ]);
  const erase = studioEraseState();
  if (erase.status !== 'ready' || !useExerciseLogStore.persist.hasHydrated()) return EMPTY;

  const logs = useExerciseLogStore.getState().logs;
  const auth = getSupabase()?.auth;
  const session = await auth?.getSession();
  const account = session?.data.session?.user.id;
  if (session?.error || (account ?? guestId(profile.id)) !== uid) return EMPTY;

  // Onboarding uses the same profile.id ("local") on every phone. Signing out
  // leaves the native log behind. The last push/restore identifies its account.
  const [owner, synced, paused] = await Promise.all([
    storage.getItem('@gruntz_backup_owner'), storage.getItem('@gruntz_backup_synced_at'),
    storage.getItem('@gruntz_backup_paused'),
  ]);
  if (paused !== null) return EMPTY;
  if (account) {
    if (owner !== account || !synced || !(Date.parse(synced) >= Date.parse(profile.created_at))) return EMPTY;
  } else if (owner !== null || synced !== null) return EMPTY;

  const current = await auth?.getSession();
  if (current?.error || current?.data.session?.user.id !== account || useUserStore.getState().profile !== profile ||
      studioEraseState() !== erase || !useExerciseLogStore.persist.hasHydrated() ||
      useExerciseLogStore.getState().logs !== logs) return EMPTY;

  // finish() stamps every exercise with one exact completion instant. The
  // scheduled mission date can differ, and multiple sessions can share a day.
  const sessions = new Map<number, NativeWorkout>();
  for (const entries of Object.values(logs)) {
    const seen = new Set<string>();
    for (const entry of entries) {
      if (!entry.id || entry.source || entry.id.startsWith('strong:') || seen.has(entry.id) ||
          !entry.sets.length || (entry.unit !== 'lb' && entry.unit !== 'kg')) continue;
      const at = Date.parse(entry.at);
      if (!Number.isFinite(at)) continue;
      seen.add(entry.id);
      const row = sessions.get(at) ?? {
        at, name: entry.workoutTitle.trim().slice(0, 80) || 'Workout', sets: 0, kg: 0,
      };
      row.sets += entry.sets.length;
      const { volume } = summarize(entry, 'kg');
      if (Number.isFinite(volume) && volume > 0) row.kg += volume;
      sessions.set(at, row);
      if (sessions.size > MAX_SESSIONS) return EMPTY;
    }
  }
  return { workouts: [...sessions.values()].sort((a, b) => a.at - b.at) };
}
