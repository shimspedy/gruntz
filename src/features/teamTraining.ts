import { getLocalDateKey } from '../utils/dateKey';
import { getWorkoutPlan, isPlanVisible, plansFor, type PlanDay, type WorkoutPlan } from '../data/workoutPlans';
import type { Team, TeamMember } from '../services/teams';

export const MAX_TEAM_NOTE = 180;

/**
 * The existing leader-only PT endpoint accepts one plan ID and 200 characters.
 * A human-readable day number lets older clients keep displaying useful notes.
 * Never navigate to a route or ID supplied in the note.
 */
export function workoutNote(day: PlanDay, note: string): string {
  const clean = note.trim().replace(/\s+/g, ' ').slice(0, MAX_TEAM_NOTE).replace(/[\uD800-\uDBFF]$/, '');
  return `PT day ${day.index}${clean ? ` · ${clean}` : ''}`;
}

type Assignment = { plan: WorkoutPlan; day: PlanDay | null; note: string };

export function teamAssignment(team: Pick<Team, 'ptPlanId' | 'ptNote'>, military: boolean): Assignment | null {
  const plan = team.ptPlanId ? getWorkoutPlan(team.ptPlanId) : undefined;
  if (!plan || !isPlanVisible(plan, military)) return null;
  const raw = team.ptNote?.trim() ?? '';
  const match = /^PT day ([1-9]\d{0,2})(?: · (.+))?$/.exec(raw);
  const day = match ? plan.days.find((d) => d.index === Number(match[1])) : undefined;
  // A plain note from an earlier build still opens the full plan.
  return { plan, day: day ?? null, note: day ? match?.[2] ?? '' : raw };
}

/** Search the local library. The team plan and the leader's own plan come first. */
export function trainingChoices(military: boolean, teamPlanId: string | null, activeId: string | null, search: string): WorkoutPlan[] {
  const words = search.trim().toLowerCase().split(/\s+/);
  const priority = (p: WorkoutPlan) => p.id === teamPlanId ? 0 : p.id === activeId ? 1 : 2;
  return plansFor(military).filter((p) => {
    if (!p.days.length) return false;
    if (!search.trim()) return true;
    const terms = [p.title, ...p.match.goals, ...p.categories, ...p.summary.equipment].join(' ').toLowerCase();
    return words.every((word) => terms.includes(word));
  }).sort((a, b) => priority(a) - priority(b));
}

/** Training totals cover all workouts. They do not imply completion of the pinned day. */
export function teamTrainingStats(members: TeamMember[], now = new Date()) {
  const today = getLocalDateKey(now);
  const current = members.filter((m) => {
    const date = new Date(m.updatedAt);
    return Number.isFinite(date.getTime()) && getLocalDateKey(date) === today && m.status !== 'unknown';
  });
  return {
    trained: members.filter((m) => m.trainedToday).length,
    sessions: members.reduce((sum, m) => sum + m.weekSessions, 0),
    checkedIn: current.length,
    green: current.filter((m) => m.status === 'green').length,
  };
}
