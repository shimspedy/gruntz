import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { getExerciseById } from '../data/exercises';
import { getProgramById } from '../data/programs';
import { getFocusedProgramWorkout } from '../data/programWorkouts';
import { getPlanWeek, pickHero, plural } from '../features/plan';
import type { CreateAction } from '../navigation/createActions';
import { useMissionSchedule } from '../studio/missionSchedule';
import { routineMinutes, useRoutineStore } from '../store/useRoutineStore';
import { getWorkoutPlan } from '../data/workoutPlans';
import { recommendPlans } from '../features/planRecommend';
import { MissionChrome } from '../navigation/TabBar';
import { nextPlanDay, useActivePlanDeferred, usePlanLibraryStore } from '../store/usePlanLibraryStore';
import { useProgramStore } from '../store/useProgramStore';
import { calculateDailyReadiness, getTodaysCheckIn, useReadinessStore } from '../store/useReadinessStore';
import { isCardHidden, useChromePrefs, useUiStore } from '../store/useUiStore';
import { useUserStore } from '../store/useUserStore';
import type { Exercise, MovementCard } from '../types';
import { Button } from '../ui/Button';
import { Group, Row } from '../ui/Layout';
import { Icon } from '../ui/Icon';
import { Tap } from '../ui/Pressable';
import { SwipeDismiss } from '../ui/SwipeDismiss';
import { Text } from '../ui/Text';
import { color, radius, space } from '../ui/tokens';
import { useExerciseLogStore } from '../store/useExerciseLogStore';
import { useSessionStore } from '../store/useSessionStore';
import { comebackDays, nextTrainingDay, summarizeTrainingWeek, trainingDateKeys } from '../features/retention';
import { scheduleFor } from '../features/trainingSchedule';
import { getTodaysTrainingChoice, getTrainingFocus } from '../features/trainingFocus';
import { trackRetentionEvent } from '../services/retentionAnalytics';
import { useNow } from '../hooks/useNow';
import { getLocalDateKey, parseLocalDateKey } from '../utils/dateKey';
import { isMilitaryProfile } from '../features/serviceAudience';
import { useActivityStatus } from '../hooks/useRunTracker';
import { trialNotice } from '../features/paywall';
import { getAccessState, getTrialDaysRemaining, useSubscriptionStore } from '../store/useSubscriptionStore';

export function cardHero(card: MovementCard) {
  return pickHero(card.sections.flatMap((s) => s.exercises.map((ce) => getExerciseById(ce.exercise_id)).filter((e): e is Exercise => !!e)));
}

export default function TrainScreen() {
  const navigation = useNavigation();

  const program = useProgramStore((s) => s.selectedProgram);
  const week = useProgramStore((s) => s.currentWeek);
  const profile = useUserStore((s) => s.profile);
  // Ruck, swim and the GPS tracker are military training; civilians keep the gym.
  const military = isMilitaryProfile(profile);
  // A recording already under way must stay one tap away, whoever started it.
  const trackerActive = !!useActivityStatus().sessionId;

  const claimed = useUserStore((s) => s.progress.claimed_missions);
  const checkIns = useReadinessStore((s) => s.checkIns);
  const testScores = useReadinessStore((s) => s.testScores);
  const targets = useReadinessStore((s) => s.targetScores);
  const activities = useReadinessStore((s) => s.trackedSessions);
  const trainingChoice = useReadinessStore((s) => s.trainingChoice);
  const logs = useExerciseLogStore((s) => s.logs);
  const sessionActive = useSessionStore((s) => s.active);
  const mission = useMissionSchedule();
  const completedDays = usePlanLibraryStore(s => s.completedDayIds);
  const routines = useRoutineStore(s => s.routines);
  const [showSaved, setShowSaved] = useState(false);
  const now = useNow(true, 60000);
  const dateKey = getLocalDateKey(new Date(now));
  // The plan and the focus only change with the calendar day, not with each minute tick.
  const day = useMemo(() => parseLocalDateKey(dateKey) ?? new Date(), [dateKey]);

  const days = useMemo(() => (program ? getPlanWeek(program, week, profile, claimed, day) : []), [program, week, profile, claimed, day]);
  const today = getTodaysCheckIn(checkIns);
  const readiness = calculateDailyReadiness(today);
  const programInfo = program ? getProgramById(program) : undefined;
  const { plan: activePlan, pending: planPending } = useActivePlanDeferred();
  const justCompleted = usePlanLibraryStore((s) => s.justCompleted);
  const dates = useMemo(() => trainingDateKeys(logs, activities), [logs, activities]);
  const schedule = useMemo(() => scheduleFor({ program, week, profile, onLibraryPlan: !!activePlan || planPending }), [program, week, profile, activePlan, planPending]);
  const weekSummary = summarizeTrainingWeek(dates, schedule, new Date(now));
  const next = nextTrainingDay(schedule, dates, new Date(now));
  const gap = comebackDays(dates, new Date(now));
  const showComeback = gap !== null && !sessionActive;
  const focus = useMemo(() => getTrainingFocus(profile, testScores, targets, day), [profile, testScores, targets, day]);
  const focusMission = useMemo(() => program && focus && !activePlan && !planPending ? getFocusedProgramWorkout(program, week, profile, focus) : null, [program, week, profile, focus, activePlan, planPending]);
  const todayMission = days.find((day) => day.isToday && day.workout && !day.completed);
  const nextMission = todayMission ?? days.find((day) => !day.isPast && day.workout && !day.completed);
  const libraryDay = activePlan ? nextPlanDay(activePlan, completedDays) : undefined;
  const choice = getTodaysTrainingChoice(trainingChoice, new Date(now));
  // A swiped-away card stays away for the day, or until what it says changes.
  const dismissed = useChromePrefs((s) => s.dismissedCards);
  const comebackKey = 'comeback';
  const hidden = (key: string) => isCardHidden(dismissed, key, dateKey);
  const hide = (key: string, untilKey = dateKey) => () => useChromePrefs.getState().dismissCard(key, untilKey, dateKey);
  // The debrief is weekly, so swiping it away hides it until next week starts.
  const weeklyKey = `weekly:${weekSummary.startKey}`;
  const weekEndKey = getLocalDateKey(new Date(weekSummary.end.getTime() - 12 * 60 * 60 * 1000));
  // The included days are never a surprise: one card in the last three, one after they end.
  const trialStartedAt = useSubscriptionStore((s) => s.trialStartedAt);
  const entitlementActive = useSubscriptionStore((s) => s.entitlementActive);
  const clockHighWater = useSubscriptionStore((s) => s.clockHighWater);
  const everSubscribed = useSubscriptionStore((s) => s.entitlementStatus !== null && s.entitlementStatus !== 'none');
  const notice = trialNotice(getAccessState({ trialStartedAt, entitlementActive, clockHighWater }), getTrialDaysRemaining(trialStartedAt, clockHighWater), everSubscribed);
  const noticeKey = notice?.key ?? '';
  const noticeShown = !!notice && !hidden(noticeKey);
  const dismissAction = (dismiss: () => void) => ({
    accessibilityActions: [{ name: 'dismiss', label: 'Dismiss for today' }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => { if (e.nativeEvent.actionName === 'dismiss') dismiss(); },
  });

  useEffect(() => {
    if (showComeback) trackRetentionEvent('comeback_viewed', { source: 'train' });
  }, [showComeback]);

  useEffect(() => {
    if (noticeShown) trackRetentionEvent('trial_notice_viewed', { variant: noticeKey });
  }, [noticeShown, noticeKey]);

  const openPlan = () => {
    if (activePlan) navigation.navigate('LibraryPlanDetail', { planId: activePlan.id });
    else if (program) navigation.navigate('Plan');
    else navigation.navigate('PlanBrowse');
  };
  const preview = () => {
    if (activePlan && libraryDay) {
      navigation.navigate('LibraryPlanDay', { planId: activePlan.id, dayId: libraryDay.id });
    } else if (!activePlan && nextMission?.workout) {
      navigation.navigate('WorkoutDetail', { workoutId: nextMission.workout.id, dateKey: nextMission.dateKey });
    } else openPlan();
  };
  const openDebrief = () => navigation.navigate('WeeklyDebrief', { weekStart: weekSummary.startKey });
  const shorterSession = () => {
    useReadinessStore.getState().setTrainingChoice('shorter');
    trackRetentionEvent('comeback_started', { source: 'train', mode: 'shorter' });
    preview();
  };

  // Use the same dated claims and scheduling rules as Home. An upcoming day
  // opens its preview so it is never logged early by tapping through a rest day.
  const scheduled = activePlan ? mission?.planned && !mission.done : !!todayMission;
  const workout = activePlan ? undefined : nextMission?.workout;
  const planName = activePlan?.title ?? programInfo?.name;
  const title = libraryDay?.title ?? workout?.title;
  const duration = libraryDay?.estimated_minutes ?? workout?.estimated_duration;
  const summary = [
    activePlan ? libraryDay?.label : programInfo ? `Week ${week} of ${programInfo.duration_weeks}` : null,
    duration ? `${duration} min` : null,
    workout ? `+${workout.rewards.xp} XP` : null,
  ].filter(Boolean).join(' · ');
  const lead = justCompleted ? <CompletedPlan id={justCompleted} /> : planPending ? (
    <View style={styles.card}><Text tone="secondary" accessibilityRole="progressbar">Loading your mission…</Text></View>
  ) : !activePlan && !program ? (
    <View style={styles.card}>
      <Text variant="section">Choose a mission plan</Text>
      <Text variant="callout" tone="secondary">Follow a weekly program alongside your own workouts.</Text>
      <Button title="Browse mission plans" size="md" onPress={openPlan} />
    </View>
  ) : (
    <View style={styles.card}>
      <Text variant="subhead" tone={mission?.done ? 'success' : 'accent'}>
        {mission?.done ? 'Completed today' : scheduled ? 'Today' : 'Rest day'}{planName ? ` · ${planName}` : ''}
      </Text>
      {title ? (
        <>
          <Text variant="section">{title}</Text>
          <Text variant="footnote" tone="secondary">
            {!scheduled ? `Next${workout && nextMission ? ' on ' + nextMission.weekday : ''} · ` : ''}{summary}
          </Text>
          <Button title={scheduled ? 'Preview mission' : 'Preview next mission'} size="md" onPress={preview} />
        </>
      ) : (
        <Text variant="bodyMedium">{days.some(d => d.workout) ? 'No more missions this week.' : 'Recovery week'}</Text>
      )}
      <Tap feedback="opacity" onPress={openPlan} style={styles.link}>
        <Text variant="subhead" tone="accent">{activePlan ? 'See all plan workouts' : 'See weekly plan'}</Text>
      </Tap>
    </View>
  );

  const tools: CreateAction[] = [
    { icon: 'strength', title: 'Training cards', subtitle: military ? 'Strength, core, ruck and swim' : 'Strength and core workouts',
      onPress: () => navigation.navigate('CardLibrary') },
    { icon: 'people', title: 'Group training', subtitle: 'Teams, workouts and messages',
      onPress: () => navigation.navigate('Tabs', { screen: 'Groups' }) },
    { icon: 'calendar', title: 'Training schedule', subtitle: 'Adjust your week and training days',
      onPress: () => navigation.navigate('TrainingPreferences') },
    { icon: 'book', title: 'Routine library', subtitle: 'Browse all 614 training plans',
      onPress: () => navigation.navigate('Tabs', { screen: 'Train', params: { entry: 'plans' } }) },
    { icon: 'list', title: 'Exercise library', subtitle: 'Movements and demonstrations',
      onPress: () => navigation.navigate('Tabs', { screen: 'Train', params: { entry: 'library' } }) },
  ];
  if (military || focus) tools.unshift({ icon: 'test', title: 'Fitness test', subtitle: 'Scores, targets and practice tests',
    onPress: () => navigation.navigate('Tabs', { screen: 'Test' }) });
  if (planName && !justCompleted) tools.unshift({ icon: 'shield', title: 'Change mission plan',
    subtitle: military ? 'Test prep, field training and running' : 'Base Camp and running plans',
    onPress: () => navigation.navigate('PlanBrowse') });
  if (hidden(weeklyKey)) tools.unshift({ icon: 'calendar', title: 'Weekly debrief', subtitle: 'Review your week', onPress: openDebrief });

  return (
    <MissionChrome lead={lead} tools={tools} trackerActive={trackerActive}>
      {trackerActive ? (
        <Group><Row icon="run" title="Return to current activity" onPress={() => navigation.navigate('RunTracker')} /></Group>
      ) : null}

      <Group>
        {!hidden(weeklyKey) ? (
          <SwipeDismiss key={weeklyKey} onDismiss={hide(weeklyKey, weekEndKey)}>{(dismiss, guard) => (
            <Tap feedback="highlight" baseColor={color.surface} pressedColor={color.surfacePressed}
              onPress={guard(openDebrief)} style={styles.weekly} accessibilityLabel="Open weekly debrief"
              accessibilityActions={[{ name: 'dismiss', label: 'Hide for this week' }]}
              onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'dismiss') dismiss(); }}>
              <Icon name="calendar" size={22} color={color.text} />
              <View style={styles.copy}>
                <Text variant="bodyMedium">Weekly debrief</Text>
                <Text variant="footnote" tone="secondary">{weekSummary.trainingDays} of {weekSummary.currentTarget} days · Next {next.label}</Text>
              </View>
              <Icon name="arrowRight" size={18} color={color.textSecondary} />
            </Tap>
          )}</SwipeDismiss>
        ) : null}
        <Row icon="pulse" title="Readiness check-in"
          subtitle={choice === 'shorter' ? 'Shorter session selected' : choice === 'recovery' ? 'Recovery selected'
            : today ? `${readiness} · ${readiness >= 75 ? 'Train as planned' : readiness >= 50 ? 'Control volume' : 'Recovery priority'}` : 'Sleep, energy and soreness'}
          onPress={() => useUiStore.getState().setReadiness(true)} />
        {focus && choice === 'planned' ? (
          <Row icon="test" title={focus.title} subtitle={focus.reason}
            onPress={() => focusMission && focusMission.id !== workout?.id
              ? navigation.navigate('WorkoutDetail', { workoutId: focusMission.id, dateKey })
              : navigation.navigate('Tabs', { screen: 'Test' })} />
        ) : null}
        {routines.length ? (
          <Row icon="book" title="Saved workouts" value={showSaved ? 'Hide' : String(routines.length)}
            onPress={() => setShowSaved(v => !v)} />
        ) : null}
        {showSaved && routines.map(r => (
          <Row key={r.id} title={r.name} subtitle={`${plural(r.items.length, 'exercise')} · ${routineMinutes(r)} min`}
            onPress={() => navigation.navigate('RoutineDetail', { routineId: r.id })} />
        ))}
        <Row icon="more" title="Training tools" subtitle={military ? 'Runs, training cards, groups and plans' : 'Training cards, groups and plans'}
          onPress={() => useUiStore.getState().setCreateMenu(true)} />
      </Group>

      {showComeback && !hidden(comebackKey) && choice === 'planned' && title && !justCompleted ? (
        <SwipeDismiss key={comebackKey} onDismiss={hide(comebackKey)}>{(dismiss, guard) => (
          <View style={styles.card}>
            <Text variant="headline" {...dismissAction(dismiss)}>Welcome back</Text>
            <Text variant="callout" tone="secondary">Ease back in with a shorter workout.</Text>
            <Tap feedback="opacity" onPress={guard(shorterSession)} style={styles.link}>
              <Text variant="subhead" tone="accent">Choose a shorter session</Text>
            </Tap>
          </View>
        )}</SwipeDismiss>
      ) : null}

      {notice && noticeShown ? (
        <SwipeDismiss key={notice.key} onDismiss={hide(notice.key, notice.key === 'trial:ended' ? '9999-12-31' : dateKey)}>{(dismiss, guard) => (
          <View style={styles.card}>
            <Text variant="headline" {...dismissAction(dismiss)}>{notice.title}</Text>
            <Text variant="callout" tone="secondary">{notice.body}</Text>
            <Tap feedback="opacity" onPress={guard(() => navigation.navigate('Paywall', { source: 'notice' }))} style={styles.link}>
              <Text variant="subhead" tone="accent">{notice.action}</Text>
            </Tap>
          </View>
        )}</SwipeDismiss>
      ) : null}
    </MissionChrome>
  );
}

/** Keep the completed plan's progress until the athlete explicitly makes a choice. */
function CompletedPlan({ id }: { id: string }) {
  const navigation = useNavigation();
  const profile = useUserStore(s => s.profile);
  const cycle = usePlanLibraryStore(s => s.cycle);
  const plan = getWorkoutPlan(id);
  const next = useMemo(() => profile && plan
    ? recommendPlans(profile, 6).find(r => r.plan.id !== id)?.plan : undefined, [profile, plan, id]);
  const browse = () => {
    usePlanLibraryStore.getState().clearJustCompleted();
    navigation.navigate('PlanBrowse');
  };
  if (!plan) return <Button title="Browse mission plans" onPress={browse} size="md" />;
  return (
    <View style={styles.card}>
      <Text variant="subhead" tone="success">Plan complete</Text>
      <Text variant="section">{plan.title}</Text>
      <Text variant="callout" tone="secondary">{plural(plan.days.length, 'workout')} done{cycle > 1 ? ` · ${cycle} rounds` : ''}</Text>
      <Button title="Repeat this plan" size="md" onPress={() => usePlanLibraryStore.getState().restartPlan(id)} />
      {next ? (
        <Tap feedback="opacity" style={styles.link} onPress={() => navigation.navigate('LibraryPlanDetail', { planId: next.id })}>
          <Text variant="subhead" tone="accent">Try {next.title}</Text>
        </Tap>
      ) : null}
      <Tap feedback="opacity" onPress={browse} style={styles.link}>
        <Text variant="subhead" tone="accent">Browse mission plans</Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.md, gap: space.sm, backgroundColor: color.surface, borderRadius: radius.lg, borderCurve: 'continuous' },
  copy: { flex: 1, gap: 2 },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  weekly: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: space.md + 2 },
});
