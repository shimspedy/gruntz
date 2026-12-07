import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKUP_SCHEMA_VERSION } from '../config/backup';
import { prepareStoreRestore } from './backupRestoreStores';
import { isTrackedSession, splitTrackedSession } from '../features/activityHistory';
import { HEALTH_ID_PREFIX } from '../features/healthSync';
import { READINESS_STORAGE_KEY, readinessStorage } from '../store/readinessStorage';
import { EXERCISE_LOG_STORAGE_KEY, exerciseLogStorage } from '../store/exerciseLogStorage';
import { loadRoute, pruneRoutes, stageRoutes } from '../store/activityRoutes';
import type { RoutePoint } from '../types/activity';
import { isTestAttempt, isTrainingChoice } from '../features/trainingFocus';
import { suspendHealthSyncForDataChange } from './healthSyncGate';

/** Reject oversized snapshots rather than silently dropping activity history or routes. */
export const MAX_BACKUP_PAYLOAD_BYTES = 32 * 1024 * 1024;

export class BackupTooLargeError extends Error {
  readonly code = 'backup-too-large';
  constructor() {
    super('This backup exceeds the 32 MB limit. Your existing data has been kept.');
    this.name = 'BackupTooLargeError';
  }
}

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

/**
 * Which stores go into a backup, and which deliberately do not.
 *
 * Snapshots are taken from persisted storage rather than live Zustand stores.
 * Android activity history uses complete file revisions; other stores use AsyncStorage.
 * GPS routes are stored one item per activity (`@gruntz_route:<id>`), outside this
 * allowlist. With the route preference on they are folded back into each activity
 * as `route`, so the snapshot format is the one every earlier build reads and writes.
 * Apart from the explicit route privacy preference, what is on disk is what a fresh install would
 * rehydrate, so a restore reproduces the device rather than a re-serialisation of
 * whatever happens to be in memory. It also means this module does not import the
 * stores and cannot be caught in a hydration race with them.
 */
const BACKED_UP_KEYS = [
  '@gruntz_user', // profile, XP, streak, achievements, claimed missions
  '@gruntz_exercise_log', // the training history — the irreplaceable part
  '@gruntz_exercise_notes',
  '@gruntz_readiness', // check-ins, completed activities, opt-in routes, test scores
  '@gruntz_plan_library',
  '@gruntz_program',
  '@gruntz_routines',
  '@gruntz_challenges',
] as const;

/**
 * Never backed up:
 *
 * - `@gruntz_subscription` — RevenueCat is the authority on entitlement. Making Pro
 *   access restorable from a payload the client writes would be a way to grant
 *   yourself a subscription. Restoring purchases is the supported path and already
 *   exists in Settings.
 * - The 528-plan catalog and the exercise library — bundled with the app, identical
 *   for everyone, and several megabytes. Nothing to back up.
 * - UI state and one-off flags — worthless to restore and noisy to diff.
 * - `@gruntz_active_activity` — a live native tracking draft is device-local.
 * - The SecureStore assessment blob — it is in SecureStore precisely because it
 *   should not travel, and it is re-derivable from onboarding.
 */
export type BackupSnapshot = {
  schema_version: number;
  captured_at: string;
  stores: Record<string, string>;
};

/** Stores that live in files on Android. Each is read and written through its own storage, never the key sweep. */
const OWN_STORAGE: Record<string, Pick<typeof AsyncStorage, 'getItem' | 'setItem' | 'removeItem'>> = {
  [READINESS_STORAGE_KEY]: readinessStorage,
  [EXERCISE_LOG_STORAGE_KEY]: exerciseLogStorage,
};
// On iOS these are AsyncStorage itself, and stay in the one batched read or write.
const ordinaryKey = (key: string) => !Object.hasOwn(OWN_STORAGE, key) || OWN_STORAGE[key] === AsyncStorage;

async function readStores(keys: readonly string[]): Promise<[string, string | null][]> {
  const values: [string, string | null][] = (await AsyncStorage.multiGet(keys.filter(ordinaryKey))).map(([key, value]) => [key, value]);
  for (const key of keys) if (!ordinaryKey(key)) values.push([key, await OWN_STORAGE[key].getItem(key)]);
  return values;
}

async function writeStores(pairs: [string, string][]): Promise<void> {
  const ordinary = pairs.filter(([key]) => ordinaryKey(key));
  if (ordinary.length) await AsyncStorage.multiSet(ordinary);
  for (const [key, value] of pairs) if (!ordinaryKey(key)) await OWN_STORAGE[key].setItem(key, value);
}

async function removeStores(keys: string[]): Promise<void> {
  const ordinary = keys.filter(ordinaryKey);
  if (ordinary.length) await AsyncStorage.multiRemove(ordinary);
  for (const key of keys) if (!ordinaryKey(key)) await OWN_STORAGE[key].removeItem(key);
}

/** Off by default, and never switched on by a backup: see `captureSnapshot` and `keepSocialSwitches`. */
const SOCIAL_SWITCHES = ['shareWorkoutsWithTeams', 'teamNotifications', 'discoverable', 'followsAthletes', 'shareTestWithTeams'] as const;

/**
 * A restore keeps this phone's current sharing switches, whatever the backup holds
 * (backups made before the switches were stripped still carry them).
 */
async function keepSocialSwitches(pairs: [string, string][]): Promise<[string, string][]> {
  let current: Record<string, unknown> = {};
  try {
    current = (await import('../store/useReadinessStore')).useReadinessStore.getState() as unknown as Record<string, unknown>;
  } catch {
    // Without the store the switches come back off, which is the safe side.
  }
  return pairs.map(([key, value]): [string, string] => {
    if (key !== '@gruntz_readiness') return [key, value];
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed) || !isRecord(parsed.state)) return [key, value];
    for (const name of SOCIAL_SWITCHES) parsed.state[name] = current[name] === true;
    return [key, JSON.stringify(parsed)];
  });
}

export async function captureSnapshot(): Promise<BackupSnapshot> {
  const entries = await readStores(BACKED_UP_KEYS);
  const stores: Record<string, string> = {};
  for (const [key, value] of entries) {
    // A store the athlete has never touched simply has no row yet.
    if (typeof value !== 'string' || !value.length) continue;
    if (key === '@gruntz_readiness') {
      const parsed: unknown = JSON.parse(value);
      // Team identity is server-authoritative and is fetched again on sign-in. It may
      // also belong to a previous account on this phone, and the invite code is a
      // credential for that team, so it never travels in a backup, whatever shape the rest has.
      if (isRecord(parsed) && isRecord(parsed.state)) {
        delete parsed.state.teamName;
        delete parsed.state.teamCode;
        delete parsed.state.teamCount;
        // Sharing choices belong to this phone and this moment. Findability is held by the
        // server; the rest are asked for again rather than switched on by an old backup.
        for (const key of SOCIAL_SWITCHES) delete parsed.state[key];
      }
      if (isRecord(parsed) && isRecord(parsed.state) && Array.isArray(parsed.state.trackedSessions)) {
        // Existing backup users have never consented to precise location uploads.
        // Only the cloud copy loses routes; local history remains complete.
        const include = parsed.state.includeActivityRoutesInBackup === true;
        const activities: unknown[] = [];
        for (const activity of parsed.state.trackedSessions as unknown[]) {
          if (!isRecord(activity)) { activities.push(activity); continue; }
          // Anything read from Apple Health or Health Connect stays on this device:
          // an imported workout is left out, and heart rate is dropped from the rest.
          if (typeof activity.id === 'string' && activity.id.startsWith(HEALTH_ID_PREFIX)) continue;
          // `routePoints` describes this device's route storage and never travels.
          const { route, routePoints, averageHeartRate: _average, maxHeartRate: _max, source: _source, ...summary } = activity;
          if (!include) { activities.push(summary); continue; }
          // A route an older build left inline, not yet migrated, is used as it is.
          if (route !== undefined) { activities.push({ ...summary, route }); continue; }
          // A storage failure rejects the capture: uploading a copy without the
          // route would replace a cloud backup that still has it.
          const stored = typeof summary.id === 'string' && typeof routePoints === 'number' && routePoints > 0
            ? await loadRoute(summary.id) : null;
          activities.push(stored?.length ? { ...summary, route: stored } : summary);
        }
        parsed.state.trackedSessions = activities;
        stores[key] = JSON.stringify(parsed);
        continue;
      }
      stores[key] = JSON.stringify(parsed);
      continue;
    }
    stores[key] = value;
  }
  const snapshot = {
    schema_version: BACKUP_SCHEMA_VERSION,
    captured_at: new Date().toISOString(),
    stores,
  };
  if (Object.keys(stores).length) validateSnapshot(snapshot);
  return snapshot;
}

/**
 * Replace local state with a snapshot.
 *
 * This is a wholesale replacement, not a merge, and that is the point: merging two
 * divergent training histories without a conflict model is how you end up with
 * duplicated sessions and an XP total nobody can explain. The caller is responsible
 * for confirming with the athlete first — see `restoreBackup`.
 *
 * Disk and live stores are replaced together; otherwise the next store update would
 * overwrite the restored backup with the device's previous state.
 */
export async function applySnapshot(snapshot: BackupSnapshot): Promise<void> {
  const { pairs, routes } = separateRoutes(validateSnapshot(snapshot));
  const resumeHealth = await suspendHealthSyncForDataChange();
  try {
    const kept = await keepLocalRoutes(pairs, routes);
    await applySnapshotNow(await keepSocialSwitches(kept.pairs), routes, kept.ids);
  }
  finally { resumeHealth(); }
}

/**
 * Routes are left out of a backup unless the athlete opted in, so a snapshot usually
 * carries the activities without them. Restoring one on the phone that recorded them
 * used to delete every route: nothing in the snapshot claimed them, and the cleanup
 * after a restore removes unclaimed routes. An activity that comes back without a
 * route keeps the one this device still holds for the same recording.
 */
async function keepLocalRoutes(pairs: [string, string][], routes: [string, RoutePoint[]][]): Promise<{ pairs: [string, string][]; ids: string[] }> {
  const carried = new Set(routes.map(([id]) => id));
  const ids: string[] = [];
  const next: [string, string][] = [];
  for (const [key, raw] of pairs) {
    if (key !== READINESS_STORAGE_KEY) { next.push([key, raw]); continue; }
    const parsed = JSON.parse(raw) as { state: { trackedSessions?: unknown[] } };
    const activities = parsed.state.trackedSessions;
    if (!Array.isArray(activities)) { next.push([key, raw]); continue; }
    const restored: unknown[] = [];
    for (const activity of activities) {
      if (!isRecord(activity) || typeof activity.id !== 'string' || carried.has(activity.id) || activity.route !== undefined) { restored.push(activity); continue; }
      try {
        const local = await loadRoute(activity.id);
        if (local?.length) { ids.push(activity.id); restored.push({ ...activity, routePoints: local.length }); continue; }
      } catch {
        // Unreadable is not the same as absent: leave the item where it is.
        ids.push(activity.id);
      }
      restored.push(activity);
    }
    parsed.state.trackedSessions = restored;
    next.push([key, JSON.stringify(parsed)]);
  }
  return { pairs: next, ids };
}

async function applySnapshotNow(pairs: [string, string][], routes: [string, RoutePoint[]][], keepRouteIds: string[] = []): Promise<void> {
  const updateMemory = await prepareStoreRestore(Object.fromEntries(pairs));
  // Stop the native task before replacing any data; a queued location callback
  // must not resurrect a draft belonging to the profile being replaced.
  const { stopActiveActivityForDataChange } = await import('./activityTracking');
  await stopActiveActivityForDataChange();
  // Also remove an unfinished workout from this device; it belongs to the state
  // being replaced and must not later be credited to the restored profile.
  const keys = [...BACKED_UP_KEYS, '@gruntz_session'];
  const previous = await readStores(keys);
  const missing = keys.filter((key) => !pairs.some(([saved]) => saved === key));
  let staged: { rollback: () => Promise<void> } | undefined;
  try {
    // Routes first, and nothing is deleted yet: summaries never reach disk ahead
    // of their routes, and the device's current routes survive a failed restore.
    staged = await stageRoutes(routes);
    await writeStores(pairs);
    if (missing.length) await removeStores(missing);
    await updateMemory();
  } catch (error) {
    // AsyncStorage has no transaction. Recover the previous complete snapshot if
    // a partial write fails, before reporting failure to the athlete.
    const oldValues = previous.filter((entry): entry is [string, string] => entry[1] !== null);
    const oldMissing = previous.filter(([, value]) => value === null).map(([key]) => key);
    try {
      await writeStores(oldValues);
      if (oldMissing.length) await removeStores(oldMissing);
    } finally {
      await staged?.rollback().catch(() => undefined);
    }
    throw error;
  }
  // The restore is committed. Routes of activities it replaced are now orphans;
  // failing to delete them must not report a completed restore as failed.
  await pruneRoutes([...routes.map(([id]) => id), ...keepRouteIds]).catch(() => undefined);
  // The wrist was still told "Workout saved" about the last workout of the profile
  // that was just replaced. Same reset an erase does; never fails a finished restore.
  await import('./watchLink').then((link) => link.resetWatchLink()).catch(() => undefined);
  // The workout offered for sharing belonged to the profile that was just replaced.
  await import('./feed').then((feed) => feed.clearFeedState()).catch(() => undefined);
}

/**
 * A snapshot carries each route inline. Locally the summary and the route are
 * stored separately, so split them before anything is written.
 */
function separateRoutes(validated: [string, string][]): { pairs: [string, string][]; routes: [string, RoutePoint[]][] } {
  const routes: [string, RoutePoint[]][] = [];
  const pairs = validated.map(([key, raw]): [string, string] => {
    if (key !== READINESS_STORAGE_KEY) return [key, raw];
    const parsed = JSON.parse(raw) as { state: { trackedSessions?: unknown[] } };
    const activities = parsed.state.trackedSessions;
    if (!Array.isArray(activities)) return [key, raw];
    const counts = new Map<string, number>();
    for (const activity of activities) if (isTrackedSession(activity)) counts.set(activity.id, (counts.get(activity.id) ?? 0) + 1);
    parsed.state.trackedSessions = activities.map((activity) => {
      // validateSnapshot has accepted every activity. Records sharing an ID cannot
      // share one route item, so theirs stay inline rather than overwrite each other.
      if (!isTrackedSession(activity) || counts.get(activity.id) !== 1) return activity;
      const { summary, route } = splitTrackedSession(activity);
      if (route) routes.push([summary.id, route]);
      return summary;
    });
    return [key, JSON.stringify(parsed)];
  });
  return { pairs, routes };
}


/** Reject corrupt payloads before deleting or replacing any local storage. */
export function validateSnapshot(value: unknown): [string, string][] {
  if (!isRecord(value) || !Number.isInteger(value.schema_version) || (value.schema_version as number) < 1) {
    throw new Error('That backup is not valid.');
  }
  if ((value.schema_version as number) > BACKUP_SCHEMA_VERSION) {
    throw new Error('This backup was made by a newer version of Gruntz. Update the app, then restore.');
  }
  if (!isRecord(value.stores)) throw new Error('That backup has no stores.');
  const pairs: [string, string][] = [];
  let payloadBytes = 1024; // framing, allowlisted keys, schema and timestamp
  for (const key of BACKED_UP_KEYS) {
    if (!(key in value.stores)) continue;
    const raw = value.stores[key];
    if (typeof raw !== 'string') throw new Error('That backup contains unreadable data.');
    // Check character length before allocating an escaped copy of a huge value.
    if (raw.length > MAX_BACKUP_PAYLOAD_BYTES) throw new BackupTooLargeError();
    payloadBytes += utf8Bytes(JSON.stringify(raw));
    if (payloadBytes > MAX_BACKUP_PAYLOAD_BYTES) throw new BackupTooLargeError();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.state)
      || (parsed.version !== undefined && (!Number.isInteger(parsed.version) || (parsed.version as number) < 0))) {
      throw new Error('That backup contains an invalid store.');
    }
    const state = parsed.state;
    const recordKeys: Record<string, string[]> = {
      '@gruntz_user': ['progress'], '@gruntz_exercise_log': ['logs'],
      '@gruntz_exercise_notes': ['notes', 'goals'], '@gruntz_readiness': ['testScores', 'targetScores'],
      '@gruntz_plan_library': ['progressByPlan'],
    };
    const arrayKeys: Record<string, string[]> = {
      '@gruntz_user': ['achievements'], '@gruntz_readiness': ['checkIns', 'trackedSessions', 'testAttempts', 'bodyComp'],
      '@gruntz_plan_library': ['completedDayIds'], '@gruntz_routines': ['routines'],
      '@gruntz_challenges': ['completedDates', 'bonusDates'],
    };
    for (const field of recordKeys[key] ?? []) {
      if (field in state && !isRecord(state[field])) throw new Error('That backup contains invalid records.');
    }
    for (const field of arrayKeys[key] ?? []) {
      if (field in state && !Array.isArray(state[field])) throw new Error('That backup contains invalid lists.');
    }
    if (key === '@gruntz_exercise_log' && isRecord(state.logs)) {
      for (const entries of Object.values(state.logs)) {
        if (!Array.isArray(entries) || entries.some((entry) => !isRecord(entry)
          || typeof entry.id !== 'string' || typeof entry.at !== 'string'
          || !Number.isFinite(Date.parse(entry.at)) || !Array.isArray(entry.sets)
          || entry.sets.some((set: unknown) => !isRecord(set)))) {
          throw new Error('That backup contains invalid workout history.');
        }
      }
    }
    if (key === '@gruntz_readiness' && Array.isArray(state.trackedSessions)
      && state.trackedSessions.some((activity: unknown) => !isTrackedSession(activity))) {
      throw new Error('That backup contains invalid activity history or GPS routes.');
    }
    if (key === '@gruntz_readiness' && state.includeActivityRoutesInBackup !== undefined
      && typeof state.includeActivityRoutesInBackup !== 'boolean') {
      throw new Error('That backup contains an invalid route privacy preference.');
    }
    if (key === '@gruntz_readiness' && Array.isArray(state.testAttempts)
      && state.testAttempts.some((attempt: unknown) => !isTestAttempt(attempt))) {
      throw new Error('That backup contains invalid fitness test history.');
    }
    if (key === '@gruntz_readiness' && state.trainingChoice !== undefined && state.trainingChoice !== null
      && !isTrainingChoice(state.trainingChoice)) {
      throw new Error('That backup contains an invalid training choice.');
    }
    pairs.push([key, raw]);
  }
  if (!pairs.length) throw new Error('That backup is empty.');
  return pairs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Workouts in the snapshot, for the "N workouts" line on the restore screen. */
export function snapshotWorkoutCount(snapshot: BackupSnapshot): number {
  try {
    const raw = snapshot.stores['@gruntz_user'];
    const parsed = raw ? JSON.parse(raw) as { state?: { progress?: { workouts_completed?: number } } } : undefined;
    const count = parsed?.state?.progress?.workouts_completed;
    const readiness = snapshot.stores['@gruntz_readiness'];
    const activities = readiness ? (JSON.parse(readiness) as { state?: { trackedSessions?: unknown } }).state?.trackedSessions : undefined;
    return (typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : 0)
      + (Array.isArray(activities) ? activities.length : 0);
  } catch {
    return 0;
  }
}
