import type { NavigatorScreenParams } from '@react-navigation/native';
import type { FitnessTestType, Rank } from './index';
import type { ActivityType } from './activity';

export type TabParamList = {
  Train: undefined;
  /** Posts from other athletes. Signed out, it shows a sign-in prompt. */
  Feed: undefined;
  /** Military Prep only; other users get `Plans` in this slot. */
  Test: undefined;
  Plans: undefined;
  Profile: undefined;
};

export interface CelebrationParams {
  xpEarned: number;
  levelBefore: number;
  levelAfter: number;
  rankBefore: Rank;
  rankAfter: Rank;
  streak: number;
  achievementIds: string[];
  title: string;
  debrief?: {
    winTitle: string;
    winDetail: string;
    sets: number;
    minutes: number;
    firstWorkout: boolean;
  };
}

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  WorkoutDetail: { workoutId: string; dateKey: string };
  Plan: undefined;
  ProgramSelect: undefined;
  ProgramDetail: { programId: string };
  /** Library plans: browse, one plan, one day of a plan. */
  PlanBrowse: undefined;
  LibraryPlanDetail: { planId: string };
  LibraryPlanDay: { planId: string; dayId: string };
  CardLibrary: { category?: string } | undefined;
  CardDetail: { cardId: string };
  ExerciseDetail: { exerciseId?: string; mediaKey?: string };
  /** `pick` opens multi-select; `target: 'session'` adds the picks to the running workout instead of the routine draft. */
  ExerciseLibrary: { pick?: boolean; target?: 'routine' | 'session' } | undefined;
  RoutineEditor: undefined;
  RoutineDetail: { routineId: string };
  Achievements: undefined;
  Streak: undefined;
  /** A guided run through one fitness test, event by event. */
  MockTest: { testId: FitnessTestType };
  Stats: undefined;
  WeeklyDebrief: { weekStart?: string } | undefined;
  RetentionDiagnostics: undefined;
  Settings: undefined;
  ServiceProfile: undefined;
  /** `onboarding` opens it from the first setup screen to restore onto a new phone. */
  Backup: { onboarding?: boolean; email?: string } | undefined;
  DataTransfer: undefined;
  HealthSync: undefined;
  TrainingPreferences: undefined;
  /** `code` comes from an invite link and is typed into the join sheet for the athlete. */
  LeaderTools: { code?: string } | undefined;
  Athletes: { tab?: 'following' | 'followers' | 'find' } | undefined;
  /** Rank, skills and trophies. Was a tab until the feed took its slot. */
  Ranks: undefined;
  PostDetail: { postId: string };
  ComposePost: undefined;
  /** No `userId` is the signed-in athlete's own profile. */
  AthleteProfile: { userId?: string; name?: string } | undefined;
  /** New followers, reactions, comments and replies. */
  Activity: undefined;
  Team: { teamId: string; tab?: 'chat' | 'leaderboard' | 'members' };
  Communities: undefined;
  /** The route behind every `<Sheet>`; `id` names the content its owner published. */
  Sheet: { id: string; scroll?: boolean };
  /** `source` names the feature the athlete was reaching for (see `features/paywall`). */
  Paywall: { source?: 'run' | 'plan' | 'program' | 'cards' | 'leader' | 'notice' } | undefined;
  RunTracker: { type?: ActivityType } | undefined;
  ActivityHistory: undefined;
  ActivityDetail: { sessionId: string };
  Celebration: CelebrationParams;
};

export type OnboardingStackParamList = {
  Onboarding: undefined;
  OnboardingPaywall: undefined;
  Backup: { onboarding?: boolean; email?: string } | undefined;
};

declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
