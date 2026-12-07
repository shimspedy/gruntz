import { useEffect, useReducer, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { militaryTests } from '../data/militaryTests';
import { initialMockTest, mockTestReducer, stopwatchSeconds, withinRange, type MockTestAction, type MockTestState } from '../features/mockTest';
import { estimateOfficialScore, scoringAge } from '../features/officialScoring';
import { formatEventValue } from '../features/shareCards';
import { parseTestScoreValue } from '../features/testScoreEntry';
import { useNow } from '../hooks/useNow';
import { scheduleBackup } from '../services/backup';
import { trackRetentionEvent } from '../services/retentionAnalytics';
import { syncTeamTest } from '../services/teams';
import { useReadinessStore } from '../store/useReadinessStore';
import { useUserStore } from '../store/useUserStore';
import type { RootStackParamList } from '../types/navigation';
import { Button } from '../ui/Button';
import { Hairline, NavHeader } from '../ui/Layout';
import { Tap } from '../ui/Pressable';
import { Bar } from '../ui/Progress';
import { Text } from '../ui/Text';
import { haptic } from '../ui/haptics';
import { toast } from '../ui/Toast';
import { color, font, radius, space } from '../ui/tokens';

const KEEP_AWAKE = 'mock-test';
const unitWord = (unit: string) => (unit === 'seconds' ? 'min:sec' : unit === 'pounds' ? 'lb' : unit);

/**
 * The test, event by event, in its own order: one clock for the whole thing, a stopwatch
 * for timed events and a number for the rest. Saved as a dated progress check at the end.
 */
export default function MockTestScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const testId = useRoute<RouteProp<RootStackParamList, 'MockTest'>>().params?.testId;
  const test = testId ? militaryTests[testId] : undefined;
  const events = test?.events ?? [];
  const profile = useUserStore((s) => s.profile);
  const targets = useReadinessStore((s) => s.targetScores);
  const [state, dispatch] = useReducer(
    (current: MockTestState, action: MockTestAction) => mockTestReducer(current, action, events.length),
    initialMockTest,
  );
  const [typed, setTyped] = useState('');
  const over = state.index >= events.length;
  const event = events[state.index];
  const running = state.runningSince !== null;
  // The clock only needs to tick while something is being timed.
  const now = useNow(running || (state.startedAt !== null && !over), running ? 200 : 1000);

  // The screen stays on while a test is under way: hands are busy, not tapping.
  useEffect(() => {
    if (state.startedAt === null || over) return undefined;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => { void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined); };
  }, [state.startedAt, over]);

  // A new event starts with an empty field.
  useEffect(() => { setTyped(''); }, [state.index]);

  if (!test || !events.length) {
    return (
      <View style={styles.screen}>
        <NavHeader title="Mock test" />
        <Text variant="callout" tone="secondary" align="center" style={{ marginTop: space.xxl, paddingHorizontal: space.gutter }}>Choose your test on the Test tab first.</Text>
      </View>
    );
  }

  const leave = () => {
    if (state.startedAt === null || (over && !Object.keys(state.scores).length)) { navigation.goBack(); return; }
    Alert.alert('Leave this mock test?', 'The results from this run will not be saved.', [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => navigation.goBack() },
    ]);
  };

  const record = (value: number | null) => {
    if (!event) return;
    if (value === null || !withinRange(event, value)) {
      haptic.warning();
      toast(event.unit === 'seconds' ? 'Enter a time like 2:14' : `Enter your ${unitWord(event.unit)}`, { tone: 'error', icon: 'alert' });
      return;
    }
    haptic.success();
    dispatch({ type: 'record', eventId: event.id, value, at: Date.now() });
  };

  const save = () => {
    const first = !useReadinessStore.getState().testAttempts.some((attempt) => attempt.testId === test.id);
    if (!useReadinessStore.getState().saveTestAttempt(test.id, state.scores)) {
      toast('Could not save this progress check', { tone: 'error', icon: 'alert' });
      return;
    }
    scheduleBackup();
    if (useReadinessStore.getState().shareTestWithTeams) void syncTeamTest().catch(() => undefined);
    trackRetentionEvent('test_attempt_saved', { source: first ? 'baseline' : 'retest', mode: 'mock' });
    haptic.success();
    toast('Mock test saved as a progress check', { icon: 'check' });
    navigation.goBack();
  };

  const elapsed = state.startedAt === null ? 0 : Math.max(0, Math.round((now - state.startedAt) / 1000));
  const header = (
    <View style={styles.head}>
      <View style={styles.headRow}>
        <Text variant="subhead" tone="secondary">{over ? 'Finished' : `Event ${state.index + 1} of ${events.length}`}</Text>
        <Text variant="subhead" tone="secondary" tabular accessibilityLabel={`Test clock ${formatEventValue(elapsed, 'seconds')}`}>{state.startedAt === null ? '0:00' : formatEventValue(elapsed, 'seconds') === '–' ? '0:00' : formatEventValue(elapsed, 'seconds')}</Text>
      </View>
      <Bar progress={Math.min(1, state.index / events.length)} height={4} trackColor={color.surfaceHigh} style={{ marginTop: space.xs }} />
    </View>
  );

  if (over) {
    const logged = events.filter((e) => state.scores[e.id] > 0);
    const estimate = estimateOfficialScore(test.id, state.scores, { sex: profile?.scoring_sex, age: scoringAge(profile), combat: profile?.combat_standard });
    return (
      <View style={styles.screen}>
        <NavHeader title="Mock test" onBack={leave} />
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + space.xl }]} showsVerticalScrollIndicator={false}>
          {header}
          <Text variant="title" style={{ marginTop: space.lg }}>{logged.length ? 'Your results' : 'No results recorded'}</Text>
          <Text variant="callout" tone="secondary" style={{ marginTop: space.xs }}>
            {logged.length ? `${test.name} · ${logged.length} of ${events.length} events. Skipped events are left out, not counted as zero.` : 'Every event was skipped, so there is nothing to save.'}
          </Text>
          {estimate && logged.length ? (
            <View style={styles.total}>
              <Text variant="footnote" tone="tertiary">Chart points{estimate.combat ? ' · combat standard' : ''}{logged.length < events.length ? ' · logged events only' : ''}</Text>
              <Text style={styles.totalValue} tabular>{estimate.total} <Text variant="subhead" tone="tertiary">/ {estimate.maxPoints}</Text></Text>
            </View>
          ) : null}
          <View style={styles.list}>
            {events.map((e, i) => (
              <View key={e.id}>
                {i ? <Hairline /> : null}
                <View style={styles.row}>
                  <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={2}>{e.name}</Text>
                  <Text variant="headline" tone={state.scores[e.id] ? 'primary' : 'tertiary'} tabular>
                    {state.scores[e.id] ? `${formatEventValue(state.scores[e.id], e.unit)}${e.unit === 'pounds' ? ' lb' : ''}` : 'Skipped'}
                  </Text>
                </View>
              </View>
            ))}
          </View>
          <Text variant="footnote" tone="tertiary" style={{ marginTop: space.md }}>An unofficial practice run. Your command’s scored test is the one that counts.</Text>
          {logged.length ? <Button title="Save as a progress check" onPress={save} style={{ marginTop: space.lg }} /> : null}
          <Button title={logged.length ? 'Discard this run' : 'Done'} variant="outline" size="md" onPress={logged.length ? leave : () => navigation.goBack()} style={{ marginTop: space.sm }} />
        </ScrollView>
      </View>
    );
  }

  const target = targets[`${test.id}:${event!.id}`] ?? event!.target;
  const timed = event!.unit === 'seconds';
  const reading = running ? stopwatchSeconds(state.runningSince!, now) : state.stopped;
  return (
    <View style={styles.screen}>
      <NavHeader title="Mock test" onBack={leave} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + space.xl }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {header}
          <Text variant="title" style={{ marginTop: space.lg }}>{event!.name}</Text>
          <Text variant="callout" tone="secondary" style={{ marginTop: space.xs }}>
            {event!.direction === 'higher' ? 'Higher is better' : 'Lower is better'} · your target {formatEventValue(target, event!.unit)}{event!.unit === 'pounds' ? ' lb' : ''}
          </Text>

          {timed ? (
            <View style={styles.panel}>
              <Text style={styles.clock} tabular accessibilityLabel={`Stopwatch ${reading ? formatEventValue(reading, 'seconds') : 'zero'}`}>{reading ? formatEventValue(reading, 'seconds') : '0:00'}</Text>
              {running ? (
                <Button title="Stop" onPress={() => { haptic.light(); dispatch({ type: 'stop', at: Date.now() }); }} style={{ marginTop: space.md }} />
              ) : state.stopped ? (
                <>
                  <Button title={`Keep ${formatEventValue(state.stopped, 'seconds')}`} onPress={() => record(state.stopped)} style={{ marginTop: space.md }} />
                  <Button title="Redo this event" variant="outline" size="md" onPress={() => dispatch({ type: 'redo' })} style={{ marginTop: space.sm }} />
                </>
              ) : (
                <Button title="Start stopwatch" icon="play" onPress={() => { haptic.light(); dispatch({ type: 'start', at: Date.now() }); }} style={{ marginTop: space.md }} />
              )}
            </View>
          ) : null}

          {!running && !state.stopped ? (
            <View style={styles.panel}>
              <Text variant="subhead" tone="secondary">{timed ? 'Or enter the time' : `Enter your result in ${unitWord(event!.unit)}`}</Text>
              <TextInput
                maxFontSizeMultiplier={1.6}
                value={typed}
                onChangeText={(t) => setTyped(t.slice(0, 8))}
                placeholder={timed ? '0:00' : '0'}
                placeholderTextColor={color.textTertiary}
                keyboardType={timed ? 'numbers-and-punctuation' : 'decimal-pad'}
                returnKeyType="done"
                onSubmitEditing={() => record(parseTestScoreValue(typed, event!.unit, event!.target))}
                selectionColor={color.accent}
                style={styles.input}
                accessibilityLabel={`${event!.shortName} result`}
              />
              <Button title="Save result" variant={timed ? 'secondary' : 'primary'} size={timed ? 'md' : undefined} disabled={!typed.trim()} onPress={() => record(parseTestScoreValue(typed, event!.unit, event!.target))} style={{ marginTop: space.md }} />
            </View>
          ) : null}

          {!running ? (
            <View style={styles.links}>
              {state.index > 0 ? (
                <Tap feedback="opacity" hitSlop={10} onPress={() => dispatch({ type: 'back', eventId: events[state.index - 1]!.id })} style={styles.link} accessibilityRole="button">
                  <Text variant="subhead" tone="secondary">Redo previous event</Text>
                </Tap>
              ) : <View />}
              <Tap feedback="opacity" hitSlop={10} onPress={() => dispatch({ type: 'skip', at: Date.now() })} style={styles.link} accessibilityRole="button">
                <Text variant="subhead" tone="secondary">Skip this event</Text>
              </Tap>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: space.sm },
  head: { marginTop: space.xs },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  panel: { marginTop: space.lg, padding: space.lg, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: color.surface },
  clock: { fontFamily: font.bold, fontSize: 64, lineHeight: 72, color: color.text, letterSpacing: -1.5, textAlign: 'center' },
  input: { marginTop: space.sm, height: 56, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: color.surfaceHigh, paddingHorizontal: space.md, color: color.text, fontFamily: font.semibold, fontSize: 24 },
  links: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.lg },
  link: { minHeight: 44, justifyContent: 'center' },
  total: { marginTop: space.lg },
  totalValue: { fontFamily: font.bold, fontSize: 40, lineHeight: 46, color: color.text, letterSpacing: -0.8, marginTop: 2 },
  list: { marginTop: space.lg, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: color.surface, paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm },
});
