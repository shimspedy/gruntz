import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../types/navigation';
import { isBackupAvailable, OTP_CODE_LENGTH } from '../config/backup';
import {
  deleteAccount,
  deleteBackup,
  checkBackup,
  isBackupPaused,
  onBackupPausedChange,
  getSignedInEmail,
  pushBackup,
  requestSignInCode,
  type ProviderSignInResult,
  reconcileTrialStart,
  restoreBackup,
  scheduleBackup,
  signOut,
  suspendAutomaticBackups,
  type BackupMeta,
} from '../services/backup';
import { verifySignInCode } from '../services/backup';
import * as AppleAuthentication from 'expo-apple-authentication';
import { appleSignInAvailable, signInWithApple } from '../services/appleSignIn';
import { googleSignInAvailable, signInWithGoogle } from '../services/googleSignIn';
import { flushReadinessPersistence, useReadinessStore } from '../store/useReadinessStore';
import { useUserStore } from '../store/useUserStore';
import { Button } from '../ui/Button';
import { EmptyState, Group, NavHeader, Row } from '../ui/Layout';
import { Text } from '../ui/Text';
import { haptic } from '../ui/haptics';
import { toast } from '../ui/Toast';
import { color, font, radius, space } from '../ui/tokens';
import { relativeTime } from '../utils/relativeTime';

/**
 * Optional progress backup.
 *
 * Nothing in Gruntz requires an account. This screen exists so that losing a phone
 * does not lose a training history, and it is reached from Profile — after someone
 * already has something worth keeping, never before. The app is fully usable, for
 * as long as anyone likes, without ever opening it.
 *
 * The one exception is the first setup screen, which opens it with `onboarding` so
 * someone on a new phone can restore before answering any questions. That mode only
 * signs in and restores: this phone has nothing worth backing up yet.
 */
export default function BackupScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // Setup mode only while setup is still running: once a restore finishes it, this is the normal screen.
  const isOnboarded = useUserStore((s) => s.isOnboarded);
  const params = useRoute<RouteProp<RootStackParamList, 'Backup'>>().params;
  const onboarding = params?.onboarding === true && !isOnboarded;
  // Filled in from iCloud when this Apple ID backed up before; still needs the emailed code.
  const [email, setEmail] = useState(params?.email ?? '');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [appleReady, setAppleReady] = useState(false);
  const googleReady = googleSignInAvailable();
  useEffect(() => {
    let live = true;
    void appleSignInAvailable().then((ready) => { if (live) setAppleReady(ready); });
    return () => { live = false; };
  }, []);
  const [meta, setMeta] = useState<BackupMeta | null>(null);
  const [unchecked, setUnchecked] = useState(false);
  const paused = useSyncExternalStore(onBackupPausedChange, isBackupPaused);
  const [busy, setBusy] = useState(false);
  const includeRoutes = useReadinessStore((state) => state.includeActivityRoutesInBackup);
  const setIncludeRoutes = useReadinessStore((state) => state.setIncludeActivityRoutesInBackup);

  const refreshTicket = useRef(0);
  const refresh = useCallback(async () => {
    // Only the newest request may write: an older answer arriving late put a signed-out
    // email back on screen.
    const ticket = ++refreshTicket.current;
    const current = await getSignedInEmail();
    const checked = current ? await checkBackup() : { ok: true as const, meta: null };
    if (ticket !== refreshTicket.current) return;
    setSignedInEmail(current);
    // Could not ask: keep what was last known and say so, never "Not yet".
    setUnchecked(!checked.ok);
    if (checked.ok) setMeta(checked.meta);
  }, []);

  // Focus covers the first mount too; a second fetch there could land out of order.
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  // A build without Supabase keys is a supported state, not a broken one.
  if (!isBackupAvailable()) {
    return (
      <View style={styles.screen}>
        <NavHeader title={onboarding ? 'Restore progress' : 'Account and backup'} />
        <EmptyState
          icon="alert"
          title="Backup isn’t available"
          body="This build of Gruntz doesn’t have progress backup configured. Your training is still saved on this device."
        />
      </View>
    );
  }

  const sendCode = async () => {
    const trimmed = email.trim();
    if (!trimmed.includes('@')) {
      toast('Enter your email address', { tone: 'error', icon: 'alert' });
      return;
    }
    setBusy(true);
    const result = await requestSignInCode(trimmed);
    setBusy(false);
    if (result === 'sent') {
      haptic.success();
      setEmail(trimmed);
      setCode('');
      setStage('code');
      toast(`Check your email for a ${OTP_CODE_LENGTH}-digit code`, { icon: 'check' });
      return;
    }
    Alert.alert(
      'Couldn’t send the code',
      result === 'unavailable'
        ? 'Backup isn’t available in this build.'
        : result === 'rate-limited'
          ? 'Please wait a minute before requesting another code, then try again.'
        : 'We couldn’t reach the server. Check your connection and try again — your training is safe on this device either way.',
    );
  };

  const showBackupTooLarge = () => Alert.alert(
    'Backup is too large',
    'This backup exceeds the 32 MB limit. Turn off “Include GPS routes in backup” if enabled, then try Back up now again. All activity history and routes remain on this device, and your existing cloud backup is unchanged.',
  );

  const changeRouteBackup = async (include: boolean) => {
    setBusy(true);
    const resume = suspendAutomaticBackups();
    let saved = false;
    try {
      setIncludeRoutes(include);
      await flushReadinessPersistence();
      saved = true;
    } catch {
      // Keep the visible choice aligned with the previously durable consent.
      setIncludeRoutes(includeRoutes);
      await flushReadinessPersistence().catch(() => undefined);
      Alert.alert('Setting couldn’t be saved', 'Try changing this setting again before backing up. Your local routes are still safe.');
    } finally {
      resume();
      setBusy(false);
    }
    if (!saved) return;
    scheduleBackup();
    if (!include) {
      Alert.alert('Routes excluded from future backups', 'Your local routes are kept. Any routes already in your cloud backup remain there until a new backup succeeds or you delete that backup. Choose Back up now to replace it now.');
    }
  };

  const toggleRouteBackup = () => {
    if (busy) return;
    if (includeRoutes) {
      void changeRouteBackup(false);
      return;
    }
    Alert.alert(
      'Include precise GPS routes?',
      'Saved run, ruck and hike routes, including precise start and end locations, will be uploaded to Supabase in your account’s private backup. Activity totals are backed up even when this setting is off.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Include routes', onPress: () => void changeRouteBackup(true) },
      ],
    );
  };

  /** Everything that follows a new session, however the athlete signed in. `busy` is on when called. */
  const afterSignIn = async () => {
    haptic.success();
    setCode('');
    setStage('email');
    // Before the first push, so a reinstall resumes the real trial instead of
    // overwriting the server's earlier start with this device's fresh one.
    await reconcileTrialStart();
    await refresh();
    if (onboarding) {
      // Nothing on a phone mid-setup is worth uploading; go straight to the restore.
      const looked = await checkBackup();
      setBusy(false);
      const found = looked.ok ? looked.meta : null;
      if (!looked.ok) {
        Alert.alert('Couldn’t check for a backup', 'You’re signed in, but the account couldn’t be reached. Check your connection and try again before starting fresh.', [
          { text: 'Try again', onPress: () => void refresh() },
        ]);
      } else if (found) {
        confirmRestore(found);
      } else {
        Alert.alert(
          'No backup on this account',
          'You’re signed in, so the training you log from now on will back up to this account. Let’s set up your plan.',
          [{ text: 'Continue', onPress: () => navigation.goBack() }],
        );
      }
      return;
    }
    // First sign-in on a device that has been training: get it safe immediately,
    // rather than waiting for the next debounced push.
    const backupResult = await pushBackup();
    await refresh();
    setBusy(false);
    if (backupResult === 'needs-review') {
      Alert.alert('Your existing backup is safe', 'Restore it onto this phone, or choose Back up now to replace it with the progress on this phone. Automatic backup is paused until you choose.');
    } else if (backupResult === 'too-large') {
      showBackupTooLarge();
    } else {
      toast(backupResult === 'ok' ? 'Signed in · progress backed up' : 'Signed in · backup will retry after you train', { icon: 'check' });
    }
  };

  const continueWith = async (signIn: () => Promise<ProviderSignInResult>) => {
    setBusy(true);
    const result = await signIn();
    if (result === 'signed-in') {
      await afterSignIn();
      return;
    }
    setBusy(false);
    if (result === 'cancelled') return;
    Alert.alert('Couldn’t sign in', result === 'unavailable' ? 'Sign-in isn’t available right now. Your training is safe on this device.' : 'Something went wrong. Your training is safe on this device.');
  };

  const verify = async () => {
    if (!new RegExp(`^\\d{${OTP_CODE_LENGTH}}$`).test(code.trim())) {
      toast(`Enter the ${OTP_CODE_LENGTH}-digit code`, { tone: 'error', icon: 'alert' });
      return;
    }
    setBusy(true);
    const result = await verifySignInCode(email, code);
    if (result === 'signed-in') {
      await afterSignIn();
      return;
    }
    setBusy(false);
    if (result === 'invalid-code') {
      haptic.error();
      Alert.alert('That code didn’t work', 'Codes expire after a few minutes. Send a new one and try again.');
      return;
    }
    Alert.alert('Couldn’t sign in', 'Something went wrong. Your training is safe on this device.');
  };

  const backUpNow = async (replaceExisting = false) => {
    setBusy(true);
    const result = await pushBackup(undefined, { replaceExisting });
    setBusy(false);
    if (result === 'needs-review') {
      Alert.alert('Replace the server backup?', 'This uploads the progress on this phone. Any existing backup on your account will be replaced. To keep that backup, cancel and choose Restore on this phone.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace backup', style: 'destructive', onPress: () => void backUpNow(true) },
      ]);
      return;
    }
    if (result === 'ok') {
      haptic.success();
      await refresh();
      toast('Progress backed up', { icon: 'check' });
      return;
    }
    if (result === 'too-large') {
      showBackupTooLarge();
      return;
    }
    Alert.alert('Backup didn’t finish', 'We couldn’t reach the server. Nothing on this device has changed.');
  };

  const confirmRestore = (backup: BackupMeta | null = meta) => {
    Alert.alert(
      'Restore from backup?',
      onboarding && backup
        ? `This brings back your backup from ${relativeTime(backup.updatedAt)} (${backup.workoutCount} workouts), with your plan, streak and history.`
        : backup
        ? `This replaces everything on this phone with the backup from ${relativeTime(backup.updatedAt)} (${backup.workoutCount} workouts). Anything logged here since then will be lost.`
        : 'This replaces everything on this phone with your backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: onboarding ? 'Restore' : 'Replace my data',
          style: onboarding ? 'default' : 'destructive',
          onPress: () => void doRestore(),
        },
      ],
    );
  };

  const doRestore = async () => {
    setBusy(true);
    const result = await restoreBackup();
    setBusy(false);
    if (result === 'restored') {
      haptic.success();
      // A restored profile that finished setup swaps onboarding for the app on its own;
      // one that never did returns to setup with its history in place.
      if (onboarding && !useUserStore.getState().isOnboarded) navigation.goBack();
      Alert.alert(
        'Progress restored',
        'Your training history, plan and streak are ready on this phone.',
      );
      return;
    }
    const message = result === 'no-backup'
      ? 'There’s no backup on this account yet.'
      : result === 'too-new'
        ? 'That backup was made by a newer version of Gruntz. Update the app, then restore.'
        : result === 'too-large'
          ? 'That backup exceeds the 32 MB restore limit. On your original device, turn off GPS route backup and choose Back up now, then retry here. Keep your original device; nothing on this phone has changed.'
        : 'We couldn’t reach the server. Nothing on this device has changed.';
    Alert.alert('Nothing restored', message);
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete my backup?',
      'This removes your progress backup. Your local records and account stay on this phone. To remove a separate training and nutrition backup, open Home → Settings → Account → Delete cloud copy.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete backup',
          style: 'destructive',
          onPress: () => void deleteBackup().then(async (result) => {
            if (result === 'deleted') {
              await refresh();
              toast('Backup deleted');
            } else {
              Alert.alert('Couldn’t delete', 'We couldn’t reach the server. Try again in a moment.');
            }
          }),
        },
      ],
    );
  };

  /**
   * Deleting the account, which is not the same as deleting the backup.
   *
   * Required to exist by Apple guideline 5.1.1(v), but the reason to make it plain
   * rather than merely present is that "Delete my backup" leaves the email address
   * on the server forever, and most people would reasonably assume it did not.
   *
   * Two taps, because it cannot be undone and it sits next to an action whose name
   * is one word different.
   */
  const confirmDeleteAccount = () => {
    Alert.alert(
      'Delete my account?',
      'This permanently deletes your Gruntz account, email address and cloud backups. It also removes this account’s training and nutrition diary from this phone.\n\nYour device profile and activity history stay here. Store subscriptions must be canceled separately. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Permanently delete?', 'Last check — this cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete forever', style: 'destructive', onPress: () => void doDeleteAccount() },
            ]);
          },
        },
      ],
    );
  };

  const doDeleteAccount = async () => {
    setBusy(true);
    const result = await deleteAccount();
    setBusy(false);
    // Refresh after deletion so the screen cannot keep showing a removed account.
    await refresh();
    if (result === 'deleted') {
      haptic.success();
      setEmail('');
      setCode('');
      setStage('email');
      toast('Account deleted', { icon: 'check' });
      return;
    }
    haptic.error();
    Alert.alert(
      'Couldn’t delete your account',
      result === 'signed-out'
        ? 'You’re already signed out.'
        // Leaving teams is the first step and may already have gone through: say so, and
        // bring the cached team list back in line with the server.
        : 'We couldn’t reach the server, so your account and your training were not deleted. If you were in a team you may already have left it. Check your connection and try again.',
    );
    if (result !== 'signed-out') void import('../services/teams').then((teams) => teams.fetchMyTeams()).catch(() => undefined);
  };

  return (
    <View style={styles.screen}>
      <NavHeader title={onboarding ? 'Restore progress' : 'Account and backup'} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {signedInEmail && onboarding ? (
          <>
            <Group style={styles.group}>
              <Row icon="check" title="Signed in" value={signedInEmail} />
              <Row icon="restart" title="Last backup" value={meta ? relativeTime(meta.updatedAt) : 'None yet'} />
            </Group>
            <Text variant="callout" tone="secondary" style={styles.note}>
              {meta
                ? `Your backup has ${meta.workoutCount} workouts. Restore it to pick up where you left off.`
                : unchecked
                  ? 'Couldn’t check this account for a backup. Check your connection and try again before starting fresh.'
                  : 'There’s no backup on this account yet. Set up your plan and new training will back up to this email.'}
            </Text>
            {meta ? <Button title="Restore my progress" onPress={() => confirmRestore()} loading={busy} /> : unchecked ? <Button title="Check again" variant="outline" onPress={() => void refresh()} /> : null}
            <View style={styles.spacer} />
            <Button title="Set up a new plan instead" variant="secondary" onPress={() => navigation.goBack()} disabled={busy} />
            <Group style={styles.group}>
              <Row icon="back" title="Sign out" onPress={busy ? undefined : () => void signOut().then(refresh)} />
            </Group>
          </>
        ) : signedInEmail ? (
          <>
            <Group style={styles.group}>
              <Row icon="check" title="Signed in" value={signedInEmail} />
              <Row
                icon="restart"
                title="Last backup"
                value={meta ? relativeTime(meta.updatedAt) : unchecked ? 'Couldn’t check' : 'Not yet'}
              />
              {/* The only other thing an account unlocks. Nobody without one is shown it. */}
              <Row icon="people" title="Group training" subtitle="Join by code or start a team" onPress={() => navigation.navigate('LeaderTools')} />
            </Group>

            <Text variant="callout" tone="secondary" style={styles.note}>
              {paused
                ? 'Automatic backup is paused: the copy on this account was not made by this phone, or was changed since. Back up now to keep this phone’s training, or restore to take the account’s copy.'
                : 'Your progress backs up automatically after you train. You can restore it on any phone by signing in with this email.'}
            </Text>

            <Group style={styles.group}>
              <Row
                icon="location"
                title="Include GPS routes in backup"
                subtitle="Uploads precise saved locations to Supabase in your account’s private backup."
                toggle={includeRoutes}
                onToggle={toggleRouteBackup}
              />
            </Group>
            <Text variant="callout" tone="secondary" style={styles.note}>
              {includeRoutes
                ? 'Backups include your activity totals and precise GPS routes, including start and end locations.'
                : 'Backups include activity totals. GPS routes stay on this device unless you turn this setting on.'}
            </Text>

            <Button title="Back up now" onPress={() => void backUpNow()} loading={busy} />
            <View style={styles.spacer} />
            <Button
              title="Restore on this phone"
              variant="secondary"
              onPress={() => confirmRestore()}
              disabled={busy || !meta}
            />

            <Group style={styles.group}>
              <Row icon="back" title="Sign out" onPress={busy ? undefined : () => void signOut().then(refresh)} />
              <Row icon="alert" title="Delete my backup" onPress={busy ? undefined : confirmDelete} />
              {/* Required by Apple 5.1.1(v), and materially different from the row
                  above: this removes the identity and the email, not just the copy. */}
              <Row icon="trash" tone="danger" title="Delete my account" onPress={busy ? undefined : confirmDeleteAccount} />
            </Group>
          </>
        ) : (
          <>
            <Text variant="title" style={styles.heading}>
              {onboarding ? 'Pick up where you left off' : 'Keep your training if you lose your phone'}
            </Text>
            <Text variant="callout" tone="secondary" style={styles.note}>
              {onboarding
                ? 'Enter the email you used for backup on your old phone. We’ll email you a code, then bring back your plan, streak and training history. No password needed.'
                : 'Sign in to back up your progress. GPS routes stay on this phone unless you turn on route backup. Gruntz Pro members can also enable training and food diary sync in Home → Settings → Account.'}
            </Text>

            {stage === 'email' ? (
              <>
                {appleReady ? (
                  <>
                    {/* Apple's own button: its label, mark and press states are theirs to draw. */}
                    <AppleAuthentication.AppleAuthenticationButton
                      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                      cornerRadius={radius.md}
                      style={[styles.provider, busy && styles.providerBusy]}
                      onPress={() => { if (!busy) void continueWith(signInWithApple); }}
                    />
                  </>
                ) : null}
                {googleReady ? (
                  <Button title="Continue with Google" variant="secondary" onPress={() => void continueWith(signInWithGoogle)} disabled={busy} style={styles.providerButton} />
                ) : null}
                {appleReady || googleReady ? (
                  <Text variant="footnote" tone="tertiary" style={styles.or}>or use your email</Text>
                ) : null}
                <TextInput
                  value={email}
                  editable={!busy}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={color.textTertiary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  maxFontSizeMultiplier={1.8}
                  style={styles.input}
                  selectionColor={color.accent}
                  accessibilityLabel="Email address"
                />
                <Button title="Email me a code" onPress={() => void sendCode()} loading={busy} />
              </>
            ) : (
              <>
                <Text variant="callout" tone="secondary" style={styles.note}>
                  {`We sent a ${OTP_CODE_LENGTH}-digit code to ${email.trim()}.`}
                </Text>
                <TextInput
                  value={code}
                  editable={!busy}
                  onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH))}
                  placeholder={'0'.repeat(OTP_CODE_LENGTH)}
                  placeholderTextColor={color.textTertiary}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  maxFontSizeMultiplier={1.8}
                  style={[styles.input, styles.codeInput]}
                  selectionColor={color.accent}
                  accessibilityLabel={`${OTP_CODE_LENGTH} digit code`}
                />
                <Button title="Sign in" onPress={() => void verify()} loading={busy} />
                <View style={styles.spacer} />
                <Button title="Send another code" variant="secondary" onPress={() => void sendCode()} disabled={busy} />
                <View style={styles.spacer} />
                <Button
                  title="Use a different email"
                  disabled={busy}
                  variant="secondary"
                  onPress={() => { setStage('email'); setCode(''); }}
                />
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { padding: space.md, paddingBottom: space.xl },
  heading: { marginBottom: space.sm },
  note: { marginBottom: space.md, lineHeight: 21 },
  group: { marginVertical: space.md },
  spacer: { height: space.sm },
  provider: { height: 50, marginBottom: space.sm },
  providerButton: { marginBottom: space.sm },
  providerBusy: { opacity: 0.5 },
  or: { textAlign: 'center', marginTop: space.xs, marginBottom: space.md },
  input: {
    height: 50,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    paddingHorizontal: space.md,
    color: color.text,
    fontFamily: font.medium,
    fontSize: 17,
    marginBottom: space.md,
  },
  codeInput: { letterSpacing: 6, textAlign: 'center' },
});
