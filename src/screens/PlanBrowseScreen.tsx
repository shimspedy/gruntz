import { useCallback, useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, TextInput, View } from 'react-native';
import { StackActions, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlanRow } from '../components/PlanCards';
import { GRUNTZ_PLANS } from '../data/gruntzPlans';
import { getWorkoutPlan, isPlanVisible, type PlanLevel, type WorkoutPlan } from '../data/workoutPlans';
import { isMilitaryProfile } from '../features/serviceAudience';
import { usePlanLibraryStore } from '../store/usePlanLibraryStore';
import { useUserStore } from '../store/useUserStore';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Chip, EmptyState, Group, NavHeader, Row, SectionTitle } from '../ui/Layout';
import { color, radius, space } from '../ui/tokens';

const LEVELS: PlanLevel[] = ['beginner', 'intermediate', 'advanced'];
const MISSION_IDS = new Set(GRUNTZ_PLANS.map((p) => p.id));

export default function PlanBrowseScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const military = useUserStore((s) => isMilitaryProfile(s.profile));
  const activeId = usePlanLibraryStore((s) => s.activePlanId);
  const progress = usePlanLibraryStore((s) => s.progressByPlan);
  const [level, setLevel] = useState<PlanLevel | null>(null);
  const [query, setQuery] = useState('');
  const clear = () => {
    setLevel(null);
    setQuery('');
  };

  // Older plans have their own day IDs and progress. Keep them playable where they
  // were started, without offering a second copy of the general training library.
  const saved = useMemo(() => {
    const ids = new Set([activeId, ...Object.keys(progress)]);
    const plans: WorkoutPlan[] = [];
    for (const id of ids) {
      if (!id || MISSION_IDS.has(id)) continue;
      const plan = getWorkoutPlan(id);
      if (plan && isPlanVisible(plan, military)) plans.push(plan);
    }
    return plans;
  }, [activeId, military, progress]);

  const sections = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/);
    const matches = (plan: WorkoutPlan) => {
      if (level && plan.summary.level !== level) return false;
      const text = [plan.title, ...plan.match.goals, ...plan.summary.equipment, plan.summary.main_goal].join(' ').toLowerCase();
      return terms.every((term) => text.includes(term));
    };
    const missions = GRUNTZ_PLANS.filter((plan) => isPlanVisible(plan, military) && matches(plan));
    return [
      { title: 'Current plan', data: saved.filter((p) => p.id === activeId && matches(p)) },
      { title: military ? 'Field and running plans' : 'Running plans', data: missions },
      { title: 'Saved plans', data: saved.filter((p) => p.id !== activeId && matches(p)) },
    ].filter((section) => section.data.length);
  }, [activeId, level, military, query, saved]);

  const open = useCallback((plan: WorkoutPlan) => navigation.navigate('LibraryPlanDetail', { planId: plan.id }), [navigation]);
  const header = (
    <View>
      <Group style={styles.links}>
        <Row
          icon="shield"
          title={military ? 'Tactical programs' : 'Base Camp'}
          subtitle={military ? 'Base Camp, Raider and Recon' : 'Strength and conditioning'}
          onPress={() => navigation.navigate('ProgramSelect')}
        />
        <Row
          icon="book"
          title="Routine library"
          subtitle="Browse all 614 training plans"
          onPress={() => navigation.dispatch(StackActions.popTo('Tabs', { screen: 'Train', params: { entry: 'plans' } }))}
        />
      </Group>
      {military || saved.length > 0 || query || level ? (
        <>
          <View style={styles.search}>
            <Icon name="scope" size={16} color={color.textTertiary} />
            <TextInput
              maxFontSizeMultiplier={1.8}
              value={query}
              onChangeText={setQuery}
              placeholder="Search plans or equipment"
              placeholderTextColor={color.textTertiary}
              style={styles.searchInput}
              selectionColor={color.accent}
              returnKeyType="search"
              clearButtonMode="while-editing"
              autoCorrect={false}
              accessibilityLabel="Search mission and saved plans"
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="Any level" active={!level} onPress={() => setLevel(null)} />
            {LEVELS.map((value) => (
              <Chip
                key={value}
                label={value[0].toUpperCase() + value.slice(1)}
                active={level === value}
                onPress={() => setLevel(level === value ? null : value)}
              />
            ))}
          </ScrollView>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <NavHeader title="Mission plans" />
      <SectionList
        sections={sections}
        keyExtractor={(plan) => plan.id}
        ListHeaderComponent={header}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <SectionTitle title={section.title} style={styles.section} />}
        renderItem={({ item, index, section }) => (
          <PlanRow plan={item} last={index === section.data.length - 1} badge={item.id === activeId ? 'Following' : null} onOpen={open} />
        )}
        ListEmptyComponent={
          <EmptyState icon="list" title="No plans match" body="Try another search or level.">
            <Button title="Clear filters" variant="secondary" onPress={clear} />
          </EmptyState>
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  links: { marginHorizontal: space.gutter, marginBottom: space.md, marginTop: space.sm },
  section: { paddingHorizontal: space.gutter, paddingVertical: space.sm },
  chips: { paddingHorizontal: space.gutter, gap: 10, paddingBottom: space.sm },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginHorizontal: space.gutter,
    marginBottom: space.md,
    paddingHorizontal: space.md,
    height: 44,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: color.surface,
  },
  searchInput: { flex: 1, color: color.text, fontSize: 16 },
});
