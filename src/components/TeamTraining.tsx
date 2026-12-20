import { Alert, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { isMilitaryProfile } from '../features/serviceAudience';
import { dayMinutesLabel } from '../features/planDisplay';
import { teamAssignment, teamTrainingStats } from '../features/teamTraining';
import type { Team } from '../services/teams';
import { useUserStore } from '../store/useUserStore';
import { Button } from '../ui/Button';
import { ExerciseThumb } from '../ui/ExerciseArt';
import { Icon } from '../ui/Icon';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { color, radius, space } from '../ui/tokens';

type Props = {
  team: Team;
  busy: boolean;
  onClear: () => void;
  onMembers: () => void;
  onChat: () => void;
};

export function TeamTraining({ team, busy, onClear, onMembers, onChat }: Props) {
  const navigation = useNavigation();
  const military = useUserStore((s) => isMilitaryProfile(s.profile));
  const assignment = teamAssignment(team, military);
  const plan = assignment?.plan;
  const day = assignment?.day;
  const stats = teamTrainingStats(team.members);
  const clear = () => Alert.alert(
    'Remove the team workout?',
    'Everyone will lose the pinned workout. Individual training logs and personal plans stay in place.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: onClear }],
  );

  return (
    <View style={styles.body}>
      <View style={styles.panel}>
        <View style={styles.line}>
          <Icon name="flag" size={18} color={color.accent} />
          <Text variant="overline" tone="accent" accessibilityRole="header">Team workout</Text>
        </View>
        {plan ? (
          <>
            <Text variant="section">{plan.title}</Text>
            {day ? (
              <>
                <Text variant="subhead" tone="secondary">{day.label} · {day.title}</Text>
                <Text variant="callout" tone="secondary">
                  {[dayMinutesLabel(day.estimated_minutes), `${day.exercises.length} ${day.exercises.length === 1 ? 'exercise' : 'exercises'}`].filter(Boolean).join(' · ')}
                </Text>
                {day.exercises.slice(0, 3).map((slot) => (
                  <View key={slot.order} style={styles.line}>
                    <ExerciseThumb mediaKey={slot.video_key ?? undefined} size={36} />
                    <Text variant="bodyMedium" style={styles.name}>{slot.name}</Text>
                  </View>
                ))}
              </>
            ) : null}
            {assignment?.note ? (
              <View style={styles.note}>
                <Text variant="overline" tone="secondary">Leader’s note</Text>
                <Text variant="body">{assignment.note}</Text>
              </View>
            ) : null}
            {day ? <Button title="Open workout" icon="dumbbell" onPress={() => navigation.navigate('LibraryPlanDay', { planId: plan.id, dayId: day.id })} /> : null}
            <Button title="View full plan" variant={day ? 'outline' : 'primary'} size="md" onPress={() => navigation.navigate('LibraryPlanDetail', { planId: plan.id })} />
          </>
        ) : (
          <>
            <Text variant="headline">{team.ptPlanId ? 'Workout unavailable' : 'Plan your next session'}</Text>
            <Text variant="callout" tone="secondary">
              {!team.ptSupported ? 'Coordinate training in team chat. Shared workouts are unavailable on this server.'
                : team.ptPlanId ? 'This plan isn’t in your library. Ask the leader for an alternative in chat.'
                : team.isLeader ? 'Pick a plan and day for the team. Each member logs their own sets and keeps their personal plan.'
                : 'Your team leader can pin a workout here. Coordinate your next session in chat.'}
            </Text>
          </>
        )}
        {team.ptSupported && team.isLeader ? (
          <>
            <Button
              title={team.ptPlanId ? 'Change team workout' : 'Choose team workout'}
              variant={plan ? 'outline' : 'primary'}
              size="md"
              disabled={busy}
              onPress={() => navigation.navigate('TeamWorkout', { teamId: team.id })}
            />
            {team.ptPlanId ? (
              <Tap feedback="opacity" disabled={busy} style={styles.remove} onPress={clear} accessibilityLabel="Remove team workout">
                <Text variant="subhead" tone="secondary">Remove team workout</Text>
              </Tap>
            ) : null}
          </>
        ) : null}
      </View>
      <Tap style={styles.panel} feedback="highlight" onPress={onMembers} accessibilityRole="button">
        <View style={styles.line}>
          <Text variant="overline" style={styles.name}>Team progress</Text>
          <Icon name="chevronRight" size={16} color={color.textTertiary} />
        </View>
        <Text variant="headline" tabular>{stats.trained} of {team.members.length} trained today</Text>
        <Text variant="callout" tone="secondary" tabular>
          {stats.sessions} {stats.sessions === 1 ? 'session' : 'sessions'} this week across all workouts
        </Text>
        <Text variant="callout" tone="secondary" tabular>
          {stats.checkedIn ? `${stats.checkedIn} checked in today · ${stats.green} green` : 'No readiness check-ins today'}
        </Text>
      </Tap>
      <Button title="Open team chat" variant="secondary" icon="chat" onPress={onChat} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md },
  panel: { padding: space.md, gap: space.sm, backgroundColor: color.surface, borderRadius: radius.lg, borderCurve: 'continuous' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flex: 1 },
  note: { backgroundColor: color.accentSoft, padding: space.md, gap: space.xs, borderRadius: radius.md },
  remove: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
});
