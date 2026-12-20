import { getSupabase } from './supabaseClient';
import { retryPushTokenOnForeground, syncPushToken } from './teamPush';

let started = false;

/** Refresh the signed-in account's teams and opted-in push token. */
export function initializeTeams() {
  if (started) return;
  const supabase = getSupabase();
  if (!supabase) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (!session?.user.id || (event !== 'INITIAL_SESSION' && event !== 'SIGNED_IN')) return;
    // Outside the auth callback: Supabase calls made inside it can deadlock its lock.
    setTimeout(() => {
      void syncPushToken();
      // The cached team count gates the roster sync and the header's messages icon. It is
      // empty on a new phone, after a restore and after an erase, so ask once per sign-in.
      void import('./teams').then(async (teams) => {
        const mine = await teams.fetchMyTeams();
        if (mine.ok && mine.value.length) await teams.syncTeamStatus();
      }).catch(() => undefined);
    }, 0);
  });
  retryPushTokenOnForeground();
}
