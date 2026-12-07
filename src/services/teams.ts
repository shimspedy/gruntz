import { calculateDailyReadiness, getTodaysCheckIn, useReadinessStore } from '../store/useReadinessStore';
import { useTeamInboxStore } from '../store/useTeamInboxStore';
import { useUserStore } from '../store/useUserStore';
import { getSupabase } from './supabaseClient';
import { syncProfilePhoto } from './profilePhotoCloud';
import { getLocalDateKey } from '../utils/dateKey';
import { requestPush } from './pushRequest';
import { isMilitaryProfile } from '../features/serviceAudience';
import { estimateOfficialScore, scoringAge } from '../features/officialScoring';
import { screenBodyComposition } from '../features/bodyComposition';
import { branchDefaultTest, militaryTests } from '../data/militaryTests';
import type { FitnessTestType } from '../types';

/**
 * Teams ("Leader tools"): a leader creates a team, athletes join with its invite code,
 * and the roster shows session count, streak and a readiness colour for each of them.
 *
 * Nothing else is ever sent. The three numbers are computed here from local state, so
 * there is one place to audit what leaves the phone.
 */
export type TeamStatus = 'green' | 'amber' | 'red' | 'unknown';

export type TeamMember = {
  userId: string;
  displayName: string;
  role: 'leader' | 'member';
  sessions: number;
  streak: number;
  status: TeamStatus;
  updatedAt: string;
  /** Sessions logged since Monday (UTC), for the weekly board. */
  weekSessions: number;
  /** Whether a session was reported today, on this phone's calendar. */
  trainedToday: boolean;
  isMe: boolean;
  /** A short-lived link to the member's photo; null when they have none. Your own row uses the local photo. */
  avatarUrl: string | null;
  /** Only when the member chose to share it: their test, estimated chart points and verdict. */
  test?: { label: string; points: number; passing: boolean | null } | null;
};

export type Team = {
  id: string;
  name: string;
  inviteCode: string;
  isLeader: boolean;
  /** Listed for anyone to find and join; otherwise invite code only. */
  isPublic: boolean;
  description: string;
  members: TeamMember[];
  /** The library plan the leader set for team PT, with their note. */
  ptPlanId?: string | null;
  ptNote?: string;
  /** False until the server has the PT plan migration; the card stays hidden until then. */
  ptSupported?: boolean;
};

/** A public team as a stranger sees it: no code, no roster. */
export type PublicTeam = {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  isMember: boolean;
};

export type TeamFailure = 'signed-out' | 'unavailable' | 'not-found' | 'full' | 'already-in-team' | 'too-many-teams' | 'rate-limited' | 'not-leader' | 'invalid' | 'error';
/** How many teams one athlete may belong to; matches the database rule. */
export const MAX_TEAMS = 10;
export type TeamResult<T> = { ok: true; value: T } | { ok: false; reason: TeamFailure };

const fail = (reason: TeamFailure): { ok: false; reason: TeamFailure } => ({ ok: false, reason });

/** The readiness colour a team sees. No check-in today is "unknown", never a guessed green. */
export function teamStatusFromReadiness(readiness: number | null): TeamStatus {
  if (readiness === null) return 'unknown';
  return readiness >= 75 ? 'green' : readiness >= 50 ? 'amber' : 'red';
}

/** Exactly what is shared, built from local state. */
export function localTeamStatus(): { sessions: number; streak: number; status: TeamStatus; displayName: string } {
  const { progress, profile } = useUserStore.getState();
  const today = getTodaysCheckIn(useReadinessStore.getState().checkIns);
  return {
    sessions: progress.workouts_completed,
    streak: progress.streak_days,
    status: teamStatusFromReadiness(today ? calculateDailyReadiness(today) : null),
    displayName: profile?.display_name?.trim() || 'Athlete',
  };
}

function failureFor(message: string | undefined): TeamFailure {
  if (!message) return 'error';
  if (message.includes('TEAM_NOT_FOUND')) return 'not-found';
  if (message.includes('TEAM_FULL')) return 'full';
  if (message.includes('ALREADY_IN_TEAM')) return 'already-in-team';
  if (message.includes('TOO_MANY_TEAMS')) return 'too-many-teams';
  if (message.includes('NOT_SIGNED_IN')) return 'signed-out';
  if (message.includes('RATE_LIMITED')) return 'rate-limited';
  if (message.includes('NOT_LEADER')) return 'not-leader';
  if (message.includes('INVALID_PLAN') || message.includes('INVALID_TEST')) return 'invalid';
  return 'error';
}

async function signedInUserId(): Promise<TeamResult<string>> {
  const supabase = getSupabase();
  if (!supabase) return fail('unavailable');
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    return userId ? { ok: true, value: userId } : fail('signed-out');
  } catch {
    return fail('error');
  }
}

let demoTeams: Team[] | null = null;
/** Dev-only: rosters to show without an account, for App Store screenshots. */
export function setDemoTeams(teams: Team[] | null) {
  demoTeams = teams;
  useReadinessStore.getState().setTeam(teams?.[0]?.name ?? '', teams?.[0]?.inviteCode ?? '', teams?.length ?? 0);
  useTeamInboxStore.getState().setTeamIds(teams?.map((team) => team.id) ?? []);
}

/** The caller's team and roster, or `null` when they are not in one. */
export async function fetchMyTeams(): Promise<TeamResult<Team[]>> {
  if (__DEV__ && demoTeams) return { ok: true, value: demoTeams };
  const user = await signedInUserId();
  if (!user.ok) return user;
  const supabase = getSupabase();
  if (!supabase) return fail('unavailable');
  try {
    // Row-level security returns only the caller's own teams, so no filter is needed
    // and none could widen the result.
    // The PT plan and test columns arrive with a later migration; until it is applied the
    // wider select fails, so fall back to the original columns rather than losing teams.
    let teamQuery = await supabase.from('teams').select('id, name, invite_code, is_public, description, pt_plan_id, pt_note').order('name', { ascending: true });
    const extended = !teamQuery.error;
    if (!extended) teamQuery = await supabase.from('teams').select('id, name, invite_code, is_public, description').order('name', { ascending: true }) as typeof teamQuery;
    const { data: teams, error: teamError } = teamQuery;
    if (teamError) return fail('error');
    if (!teams?.length) {
      useReadinessStore.getState().setTeam('', '', 0);
      useTeamInboxStore.getState().setTeamIds([]);
      return { ok: true, value: [] };
    }
    const roster = extended
      ? await supabase.from('team_members')
        .select('team_id, user_id, display_name, role, sessions, streak, status, updated_at, avatar_version, last_trained_at, week_start, week_sessions, test_label, test_points, test_passing')
        .order('role', { ascending: true }).order('display_name', { ascending: true })
      : await supabase.from('team_members')
        .select('team_id, user_id, display_name, role, sessions, streak, status, updated_at, avatar_version, last_trained_at, week_start, week_sessions')
        .order('role', { ascending: true }).order('display_name', { ascending: true });
    const rows = roster.data as Array<{ team_id: string; user_id: string; display_name: string; role: string; sessions: number | null; streak: number | null; status: 'green' | 'amber' | 'red'; updated_at: string; avatar_version: number | null; last_trained_at: string | null; week_start: string | null; week_sessions: number | null; test_label?: string | null; test_points?: number | string | null; test_passing?: boolean | null }> | null;
    const rosterError = roster.error;
    if (rosterError) return fail('error');
    // Photos are read through links that expire; a failure here only costs the pictures.
    const withPhotos = [...new Set((rows ?? []).filter((row) => row.user_id !== user.value && (row.avatar_version ?? 0) > 0).map((row) => row.user_id))];
    const links = new Map<string, string>();
    if (withPhotos.length) {
      const { data } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrls(withPhotos.map(avatarPath), AVATAR_LINK_SECONDS);
      for (const item of data ?? []) if (item.signedUrl && item.path) links.set(item.path, item.signedUrl);
    }
    const today = getLocalDateKey();
    const thisWeek = weekStartUtc();
    const value: Team[] = teams.map((team) => {
      const members: TeamMember[] = (rows ?? []).filter((row) => row.team_id === team.id).map((row) => ({
        userId: row.user_id,
        displayName: row.display_name,
        role: row.role === 'leader' ? 'leader' : 'member',
        sessions: row.sessions ?? 0,
        streak: row.streak ?? 0,
        status: (['green', 'amber', 'red'] as const).includes(row.status) ? row.status : 'unknown',
        updatedAt: row.updated_at,
        weekSessions: row.week_start === thisWeek ? row.week_sessions ?? 0 : 0,
        trainedToday: !!row.last_trained_at && getLocalDateKey(new Date(row.last_trained_at)) === today,
        isMe: row.user_id === user.value,
        avatarUrl: links.get(avatarPath(row.user_id)) ?? null,
        test: typeof row.test_label === 'string'
          ? { label: row.test_label, points: Number(row.test_points) || 0, passing: typeof row.test_passing === 'boolean' ? row.test_passing : null }
          : null,
      }));
      return { id: team.id, name: team.name, inviteCode: team.invite_code, isLeader: members.some((m) => m.isMe && m.role === 'leader'), isPublic: team.is_public === true, description: team.description ?? '', members,
        ptPlanId: typeof (team as { pt_plan_id?: unknown }).pt_plan_id === 'string' ? (team as { pt_plan_id: string }).pt_plan_id : null,
        ptNote: typeof (team as { pt_note?: unknown }).pt_note === 'string' ? (team as { pt_note: string }).pt_note : '',
        ptSupported: extended };
    });
    // The account may have left while this was in flight: its team must not be cached again.
    const still = await signedInUserId();
    if (!still.ok || still.value !== user.value) return fail('signed-out');
    // Cached so a finished workout knows whether there is a team to update without asking the network.
    useReadinessStore.getState().setTeam(value[0].name, value[0].inviteCode, value.length);
    useTeamInboxStore.getState().setTeamIds(value.map((team) => team.id));
    return { ok: true, value };
  } catch {
    return fail('error');
  }
}

async function call(fn: string, args?: Record<string, unknown>): Promise<TeamResult<null>> {
  const user = await signedInUserId();
  if (!user.ok) return user;
  const supabase = getSupabase();
  if (!supabase) return fail('unavailable');
  try {
    const { error } = await supabase.rpc(fn, args);
    return error ? fail(failureFor(error.message)) : { ok: true, value: null };
  } catch {
    return fail('error');
  }
}

export const createTeam = (name: string) => call('create_team', { p_name: name.trim(), p_display_name: localTeamStatus().displayName });
/** A wrong code comes back as no team rather than an error, so the server can count the miss. */
export async function joinTeam(code: string): Promise<TeamResult<null>> {
  const user = await signedInUserId();
  if (!user.ok) return user;
  const supabase = getSupabase();
  if (!supabase) return fail('unavailable');
  try {
    const { data, error } = await supabase.rpc('join_team', { p_code: code.trim().toUpperCase(), p_display_name: localTeamStatus().displayName });
    if (error) return fail(failureFor(error.message));
    return data ? { ok: true, value: null } : fail('not-found');
  } catch {
    return fail('error');
  }
}

/** Leader only: replaces the invite code, so the old one stops working. */
export const rotateInviteCode = (teamId: string) => call('rotate_team_invite_code', { p_team_id: teamId });
export const removeTeamMember = (teamId: string, userId: string) => call('remove_team_member', { p_team_id: teamId, p_user_id: userId });
export const joinPublicTeam = (teamId: string) => call('join_public_team', { p_team_id: teamId, p_display_name: localTeamStatus().displayName });
export const setTeamVisibility = (teamId: string, isPublic: boolean, description: string) => call('set_team_visibility', { p_team_id: teamId, p_public: isPublic, p_description: description.trim().slice(0, 200) });

let demoPublicTeams: PublicTeam[] | null = null;
export function setDemoPublicTeams(teams: PublicTeam[] | null) {
  demoPublicTeams = teams;
}

/** Public teams matching a search, biggest first. Fifty at most; the search narrows it. */
export async function fetchPublicTeams(query: string): Promise<TeamResult<PublicTeam[]>> {
  if (__DEV__ && demoPublicTeams) {
    const q = query.trim().toLowerCase();
    return { ok: true, value: demoPublicTeams.filter((t) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)) };
  }
  const user = await signedInUserId();
  if (!user.ok) return user;
  const supabase = getSupabase();
  if (!supabase) return fail('unavailable');
  try {
    const { data, error } = await supabase.rpc('list_public_teams', { p_query: query.trim().slice(0, 60) });
    if (error) return fail('error');
    const rows = (data ?? []) as { id: string; name: string; description: string; member_count: number | string; is_member: boolean }[];
    return { ok: true, value: rows.map((row) => ({ id: row.id, name: row.name, description: row.description ?? '', memberCount: Number(row.member_count) || 0, isMember: row.is_member === true })) };
  } catch {
    return fail('error');
  }
}

export async function leaveTeam(teamId: string): Promise<TeamResult<null>> {
  // The profile photo stays on the account; teammates lose access with the roster row.
  const result = await call('leave_team', { p_team_id: teamId });
  if (result.ok) {
    const { teamCount } = useReadinessStore.getState();
    if (teamCount <= 1) useReadinessStore.getState().setTeam('', '', 0);
    useTeamInboxStore.getState().setTeamIds(useTeamInboxStore.getState().teamIds.filter((id) => id !== teamId));
  }
  return result;
}

/** Monday of the current week in UTC, as the server stamps `week_start`. */
export function weekStartUtc(now = new Date()): string {
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  return monday.toISOString().slice(0, 10);
}

/** One nudge per teammate per day, private teams only; the server enforces both. */
export async function nudgeTeammate(teamId: string, userId: string): Promise<TeamResult<{ delivered: boolean }>> {
  const result = await requestPush({ kind: 'nudge', teamId, userId });
  // Unknown (an older server) counts as delivered, as it always did.
  return result.ok ? { ok: true, value: { delivered: result.sent !== 0 } } : fail(result.reason === 'rate-limited' ? 'rate-limited' : 'error');
}

/** Publish the caller's three numbers. A no-op for anyone not in a team. */
export async function syncTeamStatus(): Promise<TeamResult<null>> {
  if (!useReadinessStore.getState().teamCount) return { ok: true, value: null };
  const mine = localTeamStatus();
  const result = await call('update_team_status', { p_sessions: mine.sessions, p_streak: mine.streak, p_status: mine.status, p_display_name: mine.displayName });
  if (result.ok) {
    await syncProfilePhoto();
    // Best effort: a server without the test migration must not fail the status sync.
    await syncTeamTest().catch(() => undefined);
  }
  return result;
}

/**
 * Sends the athlete's test readiness when they have chosen to share it, and clears it
 * when they have not. Only the test's short name, estimated points and verdict leave
 * the phone; event scores, measurements, age and sex never do.
 */
let lastTestSent: string | null = null;

export async function syncTeamTest(): Promise<TeamResult<null>> {
  const share = localTestShare();
  // Only a change is sent. The first sync after launch always goes out, so a share
  // turned off on another phone or a failed earlier send is still corrected.
  const key = JSON.stringify(share);
  if (key === lastTestSent) return { ok: true, value: null };
  const result = await call('update_team_test', share ? { p_label: share.label, p_points: share.points, p_passing: share.passing } : { p_label: null, p_points: null, p_passing: null });
  if (result.ok) lastTestSent = key;
  return result;
}

export function localTestShare(): { label: string; points: number; passing: boolean | null } | null {
  const readiness = useReadinessStore.getState();
  const profile = useUserStore.getState().profile;
  if (!readiness.shareTestWithTeams || !profile || !isMilitaryProfile(profile)) return null;
  const testId = profile.fitness_test_type ?? branchDefaultTest[profile.service_branch ?? 'general'];
  const test = militaryTests[testId];
  if (!test) return null;
  const scores = Object.fromEntries(test.events.map((e) => [e.id, readiness.testScores[`${test.id}:${e.id}`] ?? 0]));
  const latest = readiness.bodyComp.at(-1);
  const ratio = latest ? screenBodyComposition(profile.service_branch ?? 'general', latest)?.ratio ?? null : null;
  const estimate = estimateOfficialScore(testId, scores, { sex: profile.scoring_sex, age: scoringAge(profile), combat: profile.combat_standard, waistToHeight: ratio });
  if (!estimate || !estimate.entered) return null;
  return { label: TEST_SHORT[testId] ?? test.name.slice(0, 24), points: estimate.total, passing: estimate.passing };
}

const TEST_SHORT: Partial<Record<FitnessTestType, string>> = {
  army_aft: 'AFT', marine_pft: 'PFT', marine_cft: 'CFT', navy_prt: 'PRT', air_force_pfra: 'PFA', coast_guard_pft: 'CG PFT',
};

/** Leaders only: point the team at a library plan for PT. A null plan clears it. */
export async function setTeamPtPlan(teamId: string, planId: string | null, note = ''): Promise<TeamResult<null>> {
  return call('set_team_pt_plan', { p_team_id: teamId, p_plan_id: planId, p_note: note.trim().slice(0, 200) });
}

const AVATAR_BUCKET = 'team-avatars';
const avatarPath = (userId: string) => `${userId}.jpg`;
const AVATAR_LINK_SECONDS = 60 * 60;

