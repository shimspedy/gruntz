import { useNavigation } from '@react-navigation/native';
import { useActivityStatus } from '../hooks/useRunTracker';
import { getProgramWorkoutForDate, getNextProgramWorkout } from '../data/programWorkouts';
import { usePlanLibraryStore } from '../store/usePlanLibraryStore';
import { useProgramStore } from '../store/useProgramStore';
import { useSessionStore } from '../store/useSessionStore';
import { useRoutineStore } from '../store/useRoutineStore';
import { useUiStore } from '../store/useUiStore';
import { useUserStore } from '../store/useUserStore';
import type { IconName } from '../ui/Icon';
import { toast } from '../ui/Toast';
import { getLocalDateKey } from '../utils/dateKey';
import { isMilitaryProfile } from '../features/serviceAudience';

export interface CreateAction {
  icon: IconName;
  title: string;
  subtitle: string;
  onPress: () => void;
  highlight?: boolean;
}

/** The + menu: every way to start doing something, one tap from any tab. */
export function useCreateActions(): CreateAction[] {
  const navigation = useNavigation();
  const close = () => useUiStore.getState().setCreateMenu(false);
  const sessionActive = useSessionStore((s) => s.active);
  const activity = useActivityStatus();
  // GPS tracking is military training; an activity already recording always stays reachable.
  const military = useUserStore((s) => isMilitaryProfile(s.profile));
  const showTracker = military || !!activity.sessionId;

  const openMission = () => {
    close();
    if (useSessionStore.getState().active) {
      useSessionStore.getState().expand();
      return;
    }
    // Reading the program before its store has rehydrated reports "no program" for
    // someone who has one, and dumps a returning user into program selection.
    const programState = useProgramStore.getState();
    if (!programState.hasHydrated) {
      navigation.navigate('Plan');
      return;
    }
    const program = programState.selectedProgram;
    if (!program) {
      // Following a plan from the library is a perfectly good answer to "start a
      // workout"; only send people to program selection when they have neither.
      const planId = usePlanLibraryStore.getState().activePlanId;
      if (planId) navigation.navigate('LibraryPlanDetail', { planId });
      else navigation.navigate('ProgramSelect');
      return;
    }
    const { currentWeek } = useProgramStore.getState();
    const profile = useUserStore.getState().profile;
    const today = new Date();
    const workout = getProgramWorkoutForDate(program, currentWeek, today, profile);
    if (workout) {
      navigation.navigate('WorkoutDetail', { workoutId: workout.id, dateKey: getLocalDateKey(today) });
      return;
    }
    const next = getNextProgramWorkout(program, currentWeek, today, profile);
    toast(next ? `Rest day. Next up: ${next.title}` : 'Rest day. Recover and come back ready.', { tone: 'info', icon: 'moon' });
    navigation.navigate('Plan');
  };

  const actions: (CreateAction | null)[] = [
    {
      icon: sessionActive ? 'play' : 'sparkles',
      title: sessionActive ? 'Resume workout' : "Today's mission",
      subtitle: sessionActive ? 'Pick up where you left off' : 'Start your scheduled workout',
      onPress: openMission,
      highlight: true,
    },
    {
      icon: 'pencil',
      title: 'Plan a workout',
      subtitle: 'Build your own from 412 exercises',
      onPress: () => {
        close();
        useRoutineStore.getState().newDraft();
        navigation.navigate('RoutineEditor');
      },
    },
    !showTracker ? null : {
      icon: 'run',
      title: activity.sessionId ? `${activity.isTracking ? 'Resume' : 'Save'} ${activity.activityType === 'walk' ? 'indoor walk' : activity.activityType}` : 'Run, ruck, hike or indoor walk',
      subtitle: activity.sessionId ? 'Return to your current activity' : 'Record your route and share the finish',
      onPress: () => {
        close();
        navigation.navigate('RunTracker');
      },
    },
    {
      icon: 'flame',
      title: 'Daily challenge',
      subtitle: 'Log reps toward today’s target',
      onPress: () => {
        close();
        useUiStore.getState().setChallenge(true);
      },
    },
    {
      icon: 'pulse',
      title: 'Readiness check-in',
      subtitle: 'Sleep, energy and soreness',
      onPress: () => {
        close();
        useUiStore.getState().setReadiness(true);
      },
    },
  ];
  return actions.filter((a): a is CreateAction => a !== null);
}
