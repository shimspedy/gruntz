import { useEffect, useMemo, useState } from 'react';
import { FlatList, Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlanRow } from '../components/PlanCards';
import type { PlanDay, WorkoutPlan } from '../data/workoutPlans';
import { dayMinutesLabel, slotPrescription } from '../features/planDisplay';
import { isMilitaryProfile } from '../features/serviceAudience';
import { MAX_TEAM_NOTE, teamAssignment, trainingChoices, workoutNote } from '../features/teamTraining';
import { fetchMyTeams, setTeamPtPlan, type Team } from '../services/teams';
import { usePlanLibraryStore } from '../store/usePlanLibraryStore';
import { useUserStore } from '../store/useUserStore';
import type { RootStackParamList } from '../types/navigation';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { NavHeader } from '../ui/Layout';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { toast } from '../ui/Toast';
import { color, font, radius, space } from '../ui/tokens';
import { FAILURE_MESSAGE } from './LeaderToolsScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'TeamWorkout'>;

/** The editor gets only the team ID. Reload permissions and keep drafts out of saved navigation. */
export default function TeamWorkoutScreen({ navigation, route }: Props) {
  const teamId = route.params.teamId;
  const [team, setTeam] = useState<Team>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void fetchMyTeams().then((result) => {
      if (!current) return;
      if (!result.ok) return setError(FAILURE_MESSAGE[result.reason]);
      const found = result.value.find((item) => item.id === teamId);
      if (!found?.isLeader || !found.ptSupported) return setError('Only a team leader can pin a workout for this team.');
      setTeam(found);
    });
    return () => { current = false; };
  }, [teamId, attempt]);

  return (
    <View style={styles.screen}>
      <NavHeader title={team?.name ?? 'Team workout'} />
      {team ? (
        <WorkoutEditor team={team} close={() => { if (navigation.isFocused()) navigation.goBack(); }} />
      ) : (
        <View style={styles.section}>
          <Text variant="callout" tone="secondary">{error || 'Loading team…'}</Text>
          {error ? <Button title="Try again" variant="secondary" onPress={() => { setError(''); setAttempt((n) => n + 1); }} /> : null}
        </View>
      )}
    </View>
  );
}

function WorkoutEditor({ team, close }: { team: Team; close: () => void }) {
  const insets = useSafeAreaInsets();
  const military = useUserStore((s) => isMilitaryProfile(s.profile));
  const activeId = usePlanLibraryStore((s) => s.activePlanId);
  const current = teamAssignment(team, military);
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState<WorkoutPlan | null>(null);
  const [day, setDay] = useState<PlanDay | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const plans = useMemo(() => trainingChoices(military, team.ptPlanId ?? null, activeId, search), [activeId, military, search, team.ptPlanId]);
  const paddingBottom = insets.bottom + space.xl;

  const pin = async () => {
    if (busy || !plan || !day || !plans.includes(plan) || !plan.days.includes(day)) return;
    Keyboard.dismiss();
    setBusy(true);
    const result = await setTeamPtPlan(team.id, plan.id, workoutNote(day, note));
    setBusy(false);
    if (!result.ok) return toast(FAILURE_MESSAGE[result.reason], { tone: 'error', icon: 'alert' });
    toast('Team workout pinned', { icon: 'check' });
    close();
  };

  if (!plan) return (
    <>
      <View style={styles.section}>
        <Text variant="section" accessibilityRole="header">Choose a plan or workout</Text>
        <TextInput
          accessibilityLabel="Search plans and workouts"
          placeholder="Search by title, equipment or goal"
          placeholderTextColor={color.textTertiary}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={styles.field}
        />
      </View>
      <FlatList
        data={plans}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom }}
        ListEmptyComponent={<Text style={styles.empty} tone="secondary">No matches. Try a different search.</Text>}
        renderItem={({ item }) => (
          <PlanRow
            plan={item}
            badge={item.id === team.ptPlanId ? 'Team plan' : item.id === activeId ? 'Your plan' : null}
            onOpen={(selected) => { Keyboard.dismiss(); setPlan(selected); }}
          />
        )}
      />
    </>
  );

  const header = (
    <View style={styles.section}>
      <Text variant="section" accessibilityRole="header">{plan.title}</Text>
      <Tap feedback="opacity" disabled={busy} onPress={() => { setDay(null); setPlan(null); }} style={styles.link}>
        <Text variant="subhead" tone="accent">Choose a different plan</Text>
      </Tap>
    </View>
  );

  if (!day) return (
    <FlatList
      data={plan.days}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ paddingBottom }}
      ListHeaderComponent={header}
      renderItem={({ item }) => (
        <Tap
          feedback="highlight"
          style={styles.row}
          onPress={() => { setDay(item); setNote(item.id === current?.day?.id ? current.note : ''); }}
          accessibilityLabel={`${item.label}, ${item.title}`}
        >
          <View style={styles.grow}>
            <Text variant="subhead" tone="accent">{item.label}{item.id === current?.day?.id ? ' · Pinned' : ''}</Text>
            <Text variant="headline">{item.title}</Text>
            <Text variant="footnote" tone="secondary">{dayMinutesLabel(item.estimated_minutes)}</Text>
          </View>
          <Icon name="chevronRight" size={18} color={color.textTertiary} />
        </Tap>
      )}
    />
  );

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom }}>
      {header}
      <View style={styles.section}>
        <Text variant="subhead" tone="accent">{day.label}</Text>
        <Text variant="headline">{day.title}</Text>
        <Tap feedback="opacity" style={styles.link} disabled={busy} onPress={() => setDay(null)}>
          <Text variant="subhead" tone="accent">Choose a different day</Text>
        </Tap>
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={MAX_TEAM_NOTE}
          placeholder="Optional note for teammates"
          accessibilityLabel="Optional team note"
          placeholderTextColor={color.textTertiary}
          style={[styles.field, styles.note]}
        />
        <Text variant="footnote" tone="secondary">
          {team.isPublic ? 'Anyone can join this public team. ' : ''}All members can see the workout and note. Keep locations and personal details private.
        </Text>
        <Button title={team.ptPlanId ? 'Replace pinned workout' : 'Pin team workout'} loading={busy} onPress={() => void pin()} />
      </View>
      {day.exercises.map((slot) => (
        <View style={styles.row} key={slot.order}>
          <View style={styles.grow}>
            <Text variant="bodyMedium">{slot.name}</Text>
            <Text variant="callout" tone="secondary">{slotPrescription(slot)}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  section: { padding: space.md, gap: space.sm },
  field: { color: color.text, backgroundColor: color.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12, fontFamily: font.medium, fontSize: 16, minHeight: 48 },
  note: { minHeight: 84, textAlignVertical: 'top' },
  empty: { padding: space.md },
  link: { minHeight: 44, justifyContent: 'center' },
  grow: { flex: 1, gap: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderBottomColor: color.line, borderBottomWidth: StyleSheet.hairlineWidth },
});
