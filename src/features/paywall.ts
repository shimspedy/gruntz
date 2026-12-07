/**
 * What the paywall and the trial notice say, as plain functions.
 *
 * Everything here is the athlete's own record or a fact about the store offer. Nothing is
 * estimated, rounded up or invented: a figure that is not earned yet is left out.
 */

/** Where the paywall was opened from; names the feature the athlete was reaching for. */
export type PaywallSource = 'run' | 'plan' | 'program' | 'cards' | 'leader' | 'notice';

export interface PaywallFigure {
  value: string;
  label: string;
}

interface RecordInput {
  workouts_completed: number;
  streak_days: number;
  current_level: number;
}

const whole = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/**
 * Up to three figures from the athlete's own training, or none before the first session.
 * `daysToTest` is the countdown to the fitness test they entered, when there is one ahead.
 */
export function paywallRecord(progress: RecordInput | null | undefined, daysToTest: number | null): PaywallFigure[] {
  const sessions = whole(progress?.workouts_completed);
  if (sessions < 1) return [];
  const figures: PaywallFigure[] = [{ value: String(sessions), label: sessions === 1 ? 'Session logged' : 'Sessions logged' }];
  const streak = whole(progress?.streak_days);
  if (streak >= 2) figures.push({ value: String(streak), label: 'Day streak' });
  else figures.push({ value: String(Math.max(1, whole(progress?.current_level))), label: 'Level' });
  if (daysToTest !== null && Number.isInteger(daysToTest) && daysToTest >= 0 && daysToTest <= 365) {
    figures.push(daysToTest === 0
      ? { value: 'Today', label: 'Your test' }
      : { value: String(daysToTest), label: daysToTest === 1 ? 'Day to your test' : 'Days to your test' });
  }
  return figures;
}

const REASONS: Record<PaywallSource, string | null> = {
  run: 'GPS run and ruck tracking is part of Gruntz Pro',
  plan: 'Workout plans are part of Gruntz Pro',
  program: 'Training programs are part of Gruntz Pro',
  cards: 'Movement and swim cards are part of Gruntz Pro',
  leader: 'Creating a team is part of Gruntz Pro',
  notice: null,
};

/** The line naming what the athlete just tried to open, once their included days are over. */
export function paywallReason(source: string | null | undefined): string | null {
  return source && Object.hasOwn(REASONS, source) ? REASONS[source as PaywallSource] : null;
}

/** Yearly leads when the store offers both; the athlete can still pick monthly. */
export function defaultPlan(hasAnnual: boolean, hasMonthly: boolean): 'annual' | 'monthly' {
  return hasAnnual || !hasMonthly ? 'annual' : 'monthly';
}

export interface TrialNotice {
  /** Changes with the message, so dismissing one does not hide the next. */
  key: string;
  title: string;
  body: string;
  action: string;
}

/** Days before the end at which the notice first appears on Train. */
export const TRIAL_NOTICE_DAYS = 3;

/**
 * The one card on Train about the included days: in the last three, and once after they
 * end. Subscribers and anyone earlier in the trial see nothing. Neither does someone whose
 * subscription lapsed or moved to another phone: that is a different message, said elsewhere.
 */
export function trialNotice(access: 'subscriber' | 'trial' | 'locked', daysLeft: number, everSubscribed = false): TrialNotice | null {
  if (access === 'subscriber') return null;
  if (access === 'locked') {
    if (everSubscribed) return null;
    return {
      key: 'trial:ended',
      title: 'Your included days have ended',
      body: 'Plans, programs and GPS tracking are now part of Gruntz Pro. Your history, your own routines and data export stay free.',
      action: 'See Gruntz Pro',
    };
  }
  if (daysLeft < 1 || daysLeft > TRIAL_NOTICE_DAYS) return null;
  return {
    key: `trial:${daysLeft}`,
    title: daysLeft === 1 ? 'Last day of included access' : `${daysLeft} days of included access left`,
    body: 'After that, plans, programs and GPS tracking need Gruntz Pro. Your history, your own routines and data export stay free.',
    action: 'See Gruntz Pro',
  };
}

export const daysLeftLabel = (days: number) => `${days} ${days === 1 ? 'day' : 'days'} left`;

export interface TimelineStep {
  when: string;
  what: string;
  /** The step the athlete is at now. */
  now?: boolean;
}

/** How long before the end the reminder is sent (see `scheduleTrialEndingReminder`). */
export const TRIAL_REMINDER_HOURS = 36;

/**
 * What happens during the included days, in three plain steps. There is no card on file,
 * so the last step is the whole truth: access to Pro features ends and nothing is charged.
 * The reminder step is only promised when reminders are on, because only then is it sent.
 */
export function trialTimeline(daysLeft: number, totalDays: number, remindersOn: boolean): TimelineStep[] {
  if (!(daysLeft >= 1) || !(totalDays >= 1)) return [];
  const day = Math.min(totalDays, Math.max(1, totalDays - Math.floor(daysLeft) + 1));
  const reminderDay = Math.max(1, totalDays - Math.ceil(TRIAL_REMINDER_HOURS / 24) + 1);
  const steps: TimelineStep[] = [{ when: `Day ${day} of ${totalDays}`, what: 'Full access, no card on file', now: true }];
  if (day < reminderDay) {
    steps.push({ when: `Day ${reminderDay}`, what: remindersOn ? 'We remind you before it ends' : 'Turn on reminders in Settings for a heads-up' });
  }
  steps.push({ when: `After day ${totalDays}`, what: 'Pro features pause. Nothing is charged' });
  return steps;
}

/** The button says which plan the tap continues with. */
export const planCta = (plan: 'annual' | 'monthly') => (plan === 'annual' ? 'Continue with Yearly' : 'Continue with Monthly');

/** What every athlete keeps without paying; the app's own promise, in one place. */
export const ALWAYS_FREE = 'Always free: your workout history, your own routines and data export';
