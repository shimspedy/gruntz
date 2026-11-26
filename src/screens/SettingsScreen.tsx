import React from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { GRUNTZ_PRIVACY_POLICY_URL, GRUNTZ_SUPPORT_URL, GRUNTZ_TERMS_OF_USE_URL } from '../config/legal';
import {
  cancelDailyReminder,
  cancelRestDone,
  cancelTrialEndingReminder,
  scheduleTrialEndingReminder,
  cancelWeeklyRecap,
  setNotificationsEnabled,
  requestNotificationPermission,
  scheduleDailyReminder,
  scheduleWeeklyRecap,
  setupNotificationChannels,
  cancelTrainingReminders,
} from '../services/notifications';
import { useReadinessStore } from '../store/useReadinessStore';
import { useChromePrefs } from '../store/useUiStore';
import { convertSessionWeights } from '../store/useSessionStore';
import { getAccessState, getTrialEndsAt, useSubscriptionStore } from '../store/useSubscriptionStore';
import { useUserStore } from '../store/useUserStore';
import { notificationWeekdays, trainingWeekdays } from '../utils/trainingDays';
import { currentSchedule } from '../features/trainingSchedule';
import { Group, NavHeader, Row } from '../ui/Layout';
import { Sheet } from '../ui/Sheet';
import { Tap } from '../ui/Pressable';
import { Icon } from '../ui/Icon';
import { Wordmark } from '../ui/Logo';
import { Text } from '../ui/Text';
import { haptic } from '../ui/haptics';
import { redeemCode, showRestoreResult } from '../components/restoreResult';
import { codeRedemptionAvailable } from '../services/subscription';
import { toast } from '../ui/Toast';
import { color, space } from '../ui/tokens';
import { openExternalUrl } from '../utils/externalLinks';
import { maybeRequestReview } from '../utils/socialActions';
import { resetLocalData } from '../services/resetLocalData';
import { disableMetaInstallTracking, enableMetaInstallTracking, getMetaInstallTrackingState, subscribeMetaInstallTracking } from '../services/metaInstallTracking';
import { useSignedIn } from '../hooks/useSignedIn';
import { setDiscoverable } from '../services/athletes';
import { disableTeamNotifications, enableTeamNotifications } from '../services/teamPush';
import { isMilitaryProfile } from '../features/serviceAudience';
import { localTestShare, syncTeamTest } from '../services/teams';

/** Times people actually train. Settings said "change it anytime" while 07:00 was hardcoded. */
const REMINDER_TIMES = ['05:30', '06:00', '06:30', '07:00', '08:00', '12:00', '17:00', '18:00', '19:00', '20:00'];

function formatTime(value: string) {
  const [h, m] = value.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export default function SettingsScreen() {
  const [timeSheet, setTimeSheet] = React.useState(false);
  const [restoring, setRestoring] = React.useState(false);
  const [remindersBusy, setRemindersBusy] = React.useState(false);
  const [measurementBusy, setMeasurementBusy] = React.useState(false);
  const [measurement, setMeasurement] = React.useState(getMetaInstallTrackingState);
  React.useEffect(() => subscribeMetaInstallTracking(() => setMeasurement(getMetaInstallTrackingState())), []);
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const profile = useUserStore((s) => s.profile);
  const updateSettings = useUserStore((s) => s.updateSettings);
  const fieldMode = useReadinessStore((s) => s.fieldMode);
  const audioCues = useReadinessStore((s) => s.audioCues);
  const keepScreenAwake = useReadinessStore((s) => s.keepScreenAwake);
  const batterySaver = useReadinessStore((s) => s.batterySaver);
  const trimRouteEnds = useReadinessStore((s) => s.trimRouteEnds);
  const deployedMode = useReadinessStore((s) => s.deployedMode);
  const shareTest = useReadinessStore((s) => s.shareTestWithTeams);
  const military = useUserStore((s) => isMilitaryProfile(s.profile));
  const setField = useReadinessStore((s) => s.setFieldPreference);
  const shareWorkouts = useReadinessStore((s) => s.shareWorkoutsWithTeams);
  const teamNotifications = useReadinessStore((s) => s.teamNotifications);
  const discoverable = useReadinessStore((s) => s.discoverable);
  const toggleTeamNotifications = async (on: boolean) => {
    if (!on) { await disableTeamNotifications(); return; }
    const result = await enableTeamNotifications();
    if (result === 'denied') toast('Allow notifications for Gruntz in your device Settings, then switch this on.', { tone: 'info', icon: 'bell' });
    else if (result === 'unavailable') toast('Couldn’t turn on team notifications on this device. Try again later.', { tone: 'error', icon: 'alert' });
  };
  const toggleDiscoverable = async (on: boolean) => {
    const result = await setDiscoverable(on);
    if (!result.ok) toast('Couldn’t save that. Check your connection and try again.', { tone: 'error', icon: 'alert' });
  };
  const teamCount = useReadinessStore((s) => s.teamCount);
  // Social settings exist only for someone signed in and in a team.
  const signedIn = useSignedIn();
  const restSoundOff = useChromePrefs((s) => s.restSoundOff);
  const setRestSoundOff = useChromePrefs((s) => s.setRestSoundOff);
  const trialStartedAt = useSubscriptionStore((s) => s.trialStartedAt);
  const entitlementActive = useSubscriptionStore((s) => s.entitlementActive);
  const restore = useSubscriptionStore((s) => s.restoreAccess);
  const access = getAccessState({ trialStartedAt, entitlementActive });

  const notifications = profile?.settings.notifications_enabled ?? true;
  const imperial = (profile?.settings.units ?? 'imperial') === 'imperial';

  const open = async (url: string, label: string) => {
    const ok = await openExternalUrl(url);
    if (!ok) Alert.alert('Link unavailable', `Unable to open ${label.toLowerCase()} right now.`);
  };

  const toggleNotifications = async (v: boolean) => {
    if (remindersBusy) return;
    setRemindersBusy(true);
    try {
      if (v) {
        await setupNotificationChannels();
        const granted = await requestNotificationPermission();
        if (!granted) {
          updateSettings({ notifications_enabled: false });
          await cancelTrainingReminders();
          Alert.alert('Notifications are off', 'Gruntz needs permission in Settings before it can remind you.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
          ]);
          return;
        }
        // Turning reminders back on used to hardcode 07:00 and overwrite reminder_time,
        // silently discarding a time the athlete had chosen in the picker below.
        const savedTime = profile?.settings.reminder_time || '07:00';
        const [savedHour, savedMinute] = savedTime.split(':').map(Number);
        setNotificationsEnabled(true);
        const daily = await scheduleDailyReminder(savedHour, savedMinute, notificationWeekdays(currentSchedule(profile)));
        const weekly = await scheduleWeeklyRecap();
        if (!daily || !weekly) {
          updateSettings({ notifications_enabled: false });
          await cancelTrainingReminders();
          Alert.alert('Couldn’t schedule reminders', 'Your reminders are off. Try turning them on again in a moment.');
          return;
        }
        // Turning reminders off cancels the trial nudge too, so turning them on has to bring it back.
        const sub = useSubscriptionStore.getState();
        const trialEndsAt = sub.entitlementActive ? null : getTrialEndsAt(sub.trialStartedAt);
        if (trialEndsAt) await scheduleTrialEndingReminder(trialEndsAt);
        updateSettings({ notifications_enabled: true, reminder_time: savedTime });
        setNotificationsEnabled(true);
        toast(`Reminders on · ${formatTime(savedTime)}`, { icon: 'bell' });
        return;
      }
      // Turning reminders off must silence everything, including the trial nudge and rest alert.
      setNotificationsEnabled(false);
      await cancelDailyReminder();
      await cancelWeeklyRecap();
      await cancelTrialEndingReminder();
      await cancelRestDone();
      setNotificationsEnabled(false);
      updateSettings({ notifications_enabled: false });
    } catch {
      Alert.alert('Couldn’t update reminders', 'Try again in a moment.');
    } finally {
      setRemindersBusy(false);
    }
  };

  const deleteAll = () => {
    haptic.warning();
    Alert.alert(
      'Delete all data?',
      'This erases your profile, workouts, streaks, challenges and achievements on this device. It can’t be undone. Your cloud backup is kept and automatic backups are paused. Your subscription and original trial are unchanged; cancel subscriptions separately in the store.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await resetLocalData();
              } catch {
                Alert.alert('Couldn’t erase all data', 'Try again, or reinstall the app to fully reset.');
              }
            })();
          },
        },
      ],
    );
  };

  const toggleMeasurement = async (enabled: boolean) => {
    if (!enabled) {
      disableMetaInstallTracking();
      toast('Ad measurement off. Pending requests may finish; fully disabled next launch.', { icon: 'eye' });
      return;
    }
    if (measurementBusy) return;
    setMeasurementBusy(true);
    try {
      const next = await enableMetaInstallTracking();
      if (!next.enabled && (next.permission === 'denied' || next.permission === 'restricted')) {
        Alert.alert('Ad measurement is off', 'To share app installs and openings with Meta, allow tracking for Gruntz in iOS Settings, then turn this option on. Training works either way.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
        ]);
      }
    } catch {
      Alert.alert('Ad measurement unavailable', 'You can keep training. Try again later if you want to enable it.');
    } finally {
      setMeasurementBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <NavHeader title="Settings" />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + space.xxl }]} showsVerticalScrollIndicator={false}>
        <Group label="Profile and training">
          <Row icon="dumbbell" title="Training preferences" subtitle="Goals, days, session length, equipment" onPress={() => navigation.navigate('TrainingPreferences')} />
          <Row icon="flag" title="Service & test profile" onPress={() => navigation.navigate('ServiceProfile')} />
          <Row icon="calendar" title="Program" onPress={() => navigation.navigate('ProgramSelect')} />
          <Row
            icon="bell"
            title="Workout reminders"
            subtitle={notifications
              ? `${trainingWeekdays(currentSchedule(profile)).length}× a week at ${formatTime(profile?.settings.reminder_time ?? '07:00')}, weekly recap`
              : 'Off'}
            toggle={notifications}
            onToggle={(v) => void toggleNotifications(v)}
          />
          {notifications ? (
            <Row
              icon="timer"
              title="Reminder time"
              value={formatTime(profile?.settings.reminder_time ?? '07:00')}
              onPress={() => setTimeSheet(true)}
            />
          ) : null}
        </Group>

        <Group label="Preferences" style={styles.group}>
          <Row
            icon="gauge"
            title="Units"
            value={imperial ? 'Imperial · lb, mi' : 'Metric · kg, km'}
            onPress={() => {
              const to = imperial ? 'metric' : 'imperial';
              // Weights are stored as typed, so switching without converting would relabel
              // a 135 lb bench as "135 kg" and poison every record.
              Alert.alert(
                `Switch to ${to === 'metric' ? 'metric' : 'imperial'}?`,
                'Weights you already logged keep their real value and are converted for display.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Switch',
                    onPress: () => {
                      haptic.selection();
                      updateSettings({ units: to });
                      convertSessionWeights(to === 'metric' ? 'kg' : 'lb');
                    },
                  },
                ],
              );
            }}
          />
        </Group>

        <Group label="Field mode" style={styles.group}>
          <Row icon="sun" title="Field mode" subtitle="High contrast, simplified controls" toggle={fieldMode} onToggle={(v) => setField('fieldMode', v)} />
          <Row icon="speaker" title="Audio cues" subtitle="Spoken splits during runs and rucks" toggle={audioCues} onToggle={(v) => setField('audioCues', v)} />
          <Row icon="timer" title="Rest timer sound" subtitle="Chimes when your rest ends, over your music" toggle={!restSoundOff} onToggle={(v) => setRestSoundOff(!v)} />
          <Row icon="eye" title="Keep screen awake" subtitle="During workouts and tracked sessions" toggle={keepScreenAwake} onToggle={(v) => setField('keepScreenAwake', v)} />
          <Row icon="battery" title="Battery saver" subtitle="Lighter GPS sampling" toggle={batterySaver} onToggle={(v) => setField('batterySaver', v)} />
          {military ? (
            <>
              <Row icon="lock" title="Hide route start and finish" subtitle="Saved routes drop their first and last 200 m, so where you start and stop stays private" toggle={trimRouteEnds} onToggle={(v) => setField('trimRouteEnds', v)} />
              <Row icon="shield" title="Deployed mode" subtitle="Keeps distance, time and pace but saves no GPS route. Use it in operational areas and follow your command's device policy." toggle={deployedMode} onToggle={(v) => setField('deployedMode', v)} />
            </>
          ) : null}
        </Group>

        <Group label="Membership" style={styles.group}>
          <Row icon="starFill" title={access === 'subscriber' ? 'Gruntz Pro' : 'Upgrade to Pro'} value={access === 'subscriber' ? 'Active' : undefined} onPress={() => navigation.navigate('Paywall')} />
          <Row
            icon="restart"
            title="Restore purchases"
            value={restoring ? 'Checking…' : undefined}
            onPress={() => {
              if (restoring) return;
              setRestoring(true);
              void restore().finally(() => setRestoring(false)).then((r) => showRestoreResult(r));
            }}
          />
          {codeRedemptionAvailable() ? (
            <Row icon="gift" title="Redeem a code" onPress={() => void redeemCode()} />
          ) : null}
        </Group>

        <Group label="Support" style={styles.group}>
          <Row icon="mail" title="Contact support" onPress={() => void open(GRUNTZ_SUPPORT_URL, 'Support')} external />
          <Row icon="star" title="Leave us a review" onPress={() => void maybeRequestReview('settings')} />
        </Group>

        {__DEV__ ? (
          <Group label="Development" style={styles.group}>
            <Row icon="gauge" title="Retention diagnostics" subtitle="Local activation and training events" onPress={() => navigation.navigate('RetentionDiagnostics')} />
          </Group>
        ) : null}

        {signedIn ? (
          <Group label="Teams and athletes" style={styles.group}>
            <Row
              icon="bell"
              title="Social notifications"
              subtitle="Off by default. A push when a teammate posts or nudges you, someone follows you, or someone comments on or reacts to your post."
              toggle={teamNotifications}
              onToggle={(v) => void toggleTeamNotifications(v)}
            />
            <Row
              icon="eye"
              title="Let athletes find me"
              subtitle="Off by default. Anyone signed in can find you by name and see your photo, level, rank, sessions and streak. Turning it off removes your followers."
              toggle={discoverable}
              onToggle={(v) => void toggleDiscoverable(v)}
            />
            {teamCount > 0 ? (
              <Row
                icon="flag"
                title="Post finished workouts"
                subtitle="Off by default. Sends the workout name, time and set count to your private teams' chat when you finish. Weights and reps are not sent."
                toggle={shareWorkouts}
                onToggle={(v) => setField('shareWorkoutsWithTeams', v)}
              />
            ) : null}
            {teamCount > 0 && military ? (
              <Row
                icon="chart"
                title="Share test readiness"
                subtitle="Off by default. Every team you are in, communities included, sees your test name, estimated chart points and whether you are passing. Event scores, measurements, age and sex are not sent."
                toggle={shareTest}
                onToggle={(v) => {
                  setField('shareTestWithTeams', v);
                  if (v && !localTestShare()) toast('Add your age and sex in Service profile and log a score, then your teams will see it.', { tone: 'info', icon: 'info' });
                  void syncTeamTest().then((r) => { if (!r.ok) toast('Could not update your teams. It will retry next time.', { tone: 'info', icon: 'alert' }); });
                }}
              />
            ) : null}
          </Group>
        ) : null}

        {measurement.available ? (
          <Group label="Privacy" style={styles.group}>
            <Row
              icon="eye"
              title="Ad measurement"
              subtitle="Optional. Share installs, app openings and basic device information with Meta to measure and improve Gruntz ads. Workouts, health data, GPS routes and purchases are not shared."
              toggle={measurement.enabled}
              onToggle={(enabled) => void toggleMeasurement(enabled)}
            />
          </Group>
        ) : null}

        <Group label="Legal" style={styles.group}>
          <Row icon="doc" title="Privacy policy" onPress={() => void open(GRUNTZ_PRIVACY_POLICY_URL, 'Privacy Policy')} external />
          <Row icon="book" title="Terms of use" onPress={() => void open(GRUNTZ_TERMS_OF_USE_URL, 'Terms of Use')} external />
        </Group>

        <Group style={styles.group}>
          <Row icon="trash" title="Delete all data" tone="danger" onPress={deleteAll} />
        </Group>

        <View style={styles.footer}>
          <Wordmark height={40} />
          <Text variant="footnote" tone="tertiary" style={{ marginTop: space.sm }}>
            Version {Constants.expoConfig?.version ?? '1.0'}
          </Text>
        </View>
      </ScrollView>

      <Sheet visible={timeSheet} onClose={() => setTimeSheet(false)} title="Reminder time">
        <View style={{ paddingBottom: space.sm }}>
          {REMINDER_TIMES.map((t) => {
            const active = (profile?.settings.reminder_time ?? '07:00') === t;
            return (
              <Tap
                key={t}
                feedback="highlight"
                baseColor={color.bgRaised}
                pressedColor={color.surface}
                style={styles.timeRow}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                disabled={remindersBusy}
                onPress={async () => {
                  if (remindersBusy) return;
                  setRemindersBusy(true);
                  haptic.selection();
                  const [h, m] = t.split(':').map(Number);
                  try {
                    const scheduled = await scheduleDailyReminder(h, m, notificationWeekdays(currentSchedule(profile)));
                    if (!scheduled) {
                      updateSettings({ notifications_enabled: false });
                      await cancelTrainingReminders();
                      Alert.alert('Couldn’t change reminder time', 'Your reminders are off. Turn them on again to retry.');
                      return;
                    }
                    updateSettings({ reminder_time: t });
                    setTimeSheet(false);
                    toast(`Reminders at ${formatTime(t)}`, { icon: 'bell' });
                  } catch {
                    Alert.alert('Couldn’t change reminder time', 'Try again in a moment.');
                  } finally {
                    setRemindersBusy(false);
                  }
                }}
              >
                <Text variant="bodyMedium" style={{ flex: 1 }}>
                  {formatTime(t)}
                </Text>
                {active ? <Icon name="check" size={18} color={color.accent} weight="semibold" /> : null}
              </Tap>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  timeRow: { height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.gutter },
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.md, paddingTop: space.lg },
  group: { marginTop: space.xl },
  footer: { alignItems: 'center', marginTop: space.xxxl },
});
