import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The training log and nutrition diary share a private WebView origin, outside
 * React Native storage. Keep an erase request on disk until that origin confirms
 * every copy is gone. No ordinary sign-out, account switch or restore adds one.
 */
export const STUDIO_ERASE_KEY = '@gruntz_studio_pending_erase_v1';

type Snapshot = { revision: number; status: 'loading' | 'ready' | 'erasing' | 'failed'; owners: string[] };
let state: Snapshot = { revision: 0, status: 'loading', owners: [] };
const subscribers = new Set<() => void>();
export const studioEraseState = () => state;
export function observeStudioErase(update: () => void) {
  subscribers.add(update);
  return () => { subscribers.delete(update); };
}

function publish(status: Snapshot['status'], owners: string[]) {
  state = { revision: state.revision + 1, status, owners };
  subscribers.forEach(update => update());
}

let tail = Promise.resolve();
function serialize(fn: () => Promise<void>) {
  const done = tail.then(fn);
  tail = done.catch(() => {});
  return done;
}

async function readQueue() {
  const serialized = await AsyncStorage.getItem(STUDIO_ERASE_KEY);
  const owners: unknown = serialized ? JSON.parse(serialized) : [];
  if (!Array.isArray(owners) || owners.some(uid => typeof uid !== 'string' || !uid.trim() || uid.length > 160))
    throw Error('Invalid Studio cleanup record.');
  return owners as string[];
}

export function startStudioErase() {
  return serialize(async () => {
    if (state.status === 'ready' || state.status === 'erasing') return;
    try {
      const owners = [...new Set([...await readQueue(), ...state.owners])];
      publish(owners.length ? 'erasing' : 'ready', owners);
    } catch { publish('failed', state.owners); }
  });
}

/** Called only by the two confirmed destructive actions. */
export function queueStudioErase(owners: string[]) {
  return serialize(async () => {
    const requested = [...new Set([...state.owners, ...owners])];
    try {
      const all = [...new Set([...await readQueue(), ...requested])];
      await AsyncStorage.setItem(STUDIO_ERASE_KEY, JSON.stringify(all));
      publish('erasing', all);
    } catch (error) {
      // For a committed account deletion, still attempt the in-memory request.
      // A storage failure must never substitute a different logged-in user.
      publish('erasing', requested);
      throw error;
    }
  });
}

/** Ignore late replies from a replaced WebView, including during another erase. */
export function finishStudioErase(job: Snapshot, success: boolean) {
  return serialize(async () => {
    if (job !== state || job.status !== 'erasing') return;
    if (!success) { publish('failed', job.owners); return; }
    try {
      const remaining = (await readQueue()).filter(uid => !job.owners.includes(uid));
      if (remaining.length) await AsyncStorage.setItem(STUDIO_ERASE_KEY, JSON.stringify(remaining));
      else await AsyncStorage.removeItem(STUDIO_ERASE_KEY);
      publish(remaining.length ? 'erasing' : 'ready', remaining);
    } catch { publish('failed', job.owners); }
  });
}
