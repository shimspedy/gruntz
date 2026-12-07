import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EXERCISE_LIBRARY, type LibraryGroup, type LibraryItem } from '../data/exerciseLibrary';
import { ExerciseThumb } from '../ui/ExerciseArt';
import { Icon } from '../ui/Icon';
import { Chip, EmptyState, NavHeader } from '../ui/Layout';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { plural } from '../features/plan';
import { color, font, radius, space } from '../ui/tokens';
import type { RootStackParamList } from '../types/navigation';
import { useRoutineStore } from '../store/useRoutineStore';
import { useSessionStore } from '../store/useSessionStore';
import { toast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { haptic } from '../ui/haptics';

export const GROUP_LABEL: Record<LibraryGroup, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  kettlebell: 'Kettlebell',
  cable: 'Cable',
  machine: 'Machine',
  band: 'Band',
  bodyweight: 'Bodyweight',
  other: 'Other',
  cardio: 'Cardio',
  swim: 'Swim',
  mobility: 'Mobility',
};

const ROW = 84;

/** Every movement in the bundled video library, searchable and filterable by equipment. */
/** What people type vs what the library calls it. */
const SEARCH_SYNONYMS: Record<string, string> = {
  abs: 'core',
  ab: 'core',
  stomach: 'core',
  obliques: 'core',
  lats: 'back',
  pecs: 'chest',
  quads: 'quadriceps',
  hams: 'hamstrings',
  glute: 'glutes',
  bum: 'glutes',
  delts: 'shoulders',
  traps: 'trapezius',
  bi: 'biceps',
  tri: 'triceps',
  cardio: 'cardio',
  db: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
};

// Memoized, with key-based handlers: a keystroke or a tick used to re-render every mounted row.
const LibraryRow = React.memo(function LibraryRow({
  item,
  picking,
  selected,
  onPress,
  onLongPress,
}: {
  item: LibraryItem;
  picking: boolean;
  selected: boolean;
  onPress: (key: string) => void;
  onLongPress: (key: string) => void;
}) {
  return (
    <Tap
      feedback="highlight"
      baseColor={color.bg}
      pressedColor={color.bgRaised}
      style={styles.row}
      onPress={() => onPress(item.key)}
      onLongPress={() => onLongPress(item.key)}
      accessibilityLabel={item.name}
      accessibilityState={picking ? { checked: selected } : undefined}
    >
      <ExerciseThumb mediaKey={item.key} size={60} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <Text variant="headline" numberOfLines={1}>
          {item.name}
        </Text>
        <Text variant="subhead" tone="tertiary" style={{ marginTop: 2 }} numberOfLines={1}>
          {item.primary.slice(0, 2).join(', ')} · {GROUP_LABEL[item.group]}
        </Text>
      </View>
      {picking ? (
        <View style={[styles.check, selected && styles.checkOn]}>
          {selected ? <Icon name="check" size={14} color="#FFFFFF" weight="bold" /> : null}
        </View>
      ) : (
        <Icon name="chevronRight" size={15} color={color.textTertiary} weight="semibold" />
      )}
    </Tap>
  );
});

export default function ExerciseLibraryScreen() {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'ExerciseLibrary'>>();
  const picking = !!params?.pick;
  const toSession = params?.target === 'session';

  // Picking for a live workout: the session was minimized to open this sheet, so bring it back on close.
  React.useEffect(() => {
    if (!toSession) return;
    return () => useSessionStore.getState().expand();
  }, [toSession]);
  const [picked, setPicked] = useState<string[]>([]);
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<LibraryGroup | 'all'>('all');

  const groups = useMemo(() => {
    const present = new Set(EXERCISE_LIBRARY.map((i) => i.group));
    return (Object.keys(GROUP_LABEL) as LibraryGroup[]).filter((g) => present.has(g));
  }, []);

  const items = useMemo(() => {
    const raw = query.trim().toLowerCase();
    // "abs" used to miss most core work, and "dumbbell" matched nothing.
    const q = SEARCH_SYNONYMS[raw] ?? raw;
    return EXERCISE_LIBRARY.filter(
      (i) =>
        (group === 'all' || i.group === group) &&
        (!q ||
          i.name.toLowerCase().includes(q) ||
          i.primary.some((m) => m.toLowerCase().includes(q)) ||
          i.secondary.some((m) => m.toLowerCase().includes(q)) ||
          i.equipment.some((e) => e.toLowerCase().includes(q)) ||
          i.tags.some((t) => t.toLowerCase().includes(q))),
    );
  }, [query, group]);

  // 412 names in one unbroken A-Z run gave no sense of place while scrolling.
  // Letter headers appear only when actually browsing A-Z: a search or a group
  // filter produces a short list where they would just be noise.
  const rows = useMemo(() => {
    if (query || group !== 'all') return items;
    const out: (LibraryItem | { letter: string })[] = [];
    let last = '';
    for (const item of items) {
      const letter = (item.name[0] ?? '#').toUpperCase();
      if (letter !== last) {
        last = letter;
        out.push({ letter });
      }
      out.push(item);
    }
    return out;
  }, [items, query, group]);
  const stickyIndices = useMemo(
    () => rows.flatMap((r, i) => ('letter' in r ? [i] : [])),
    [rows],
  );

  const openDetail = useCallback((key: string) => navigation.navigate('ExerciseDetail', { mediaKey: key }), [navigation]);
  const onRowPress = useCallback(
    (key: string) => {
      if (!picking) return openDetail(key);
      haptic.selection();
      setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
    },
    [picking, openDetail],
  );
  const onRowLongPress = useCallback(
    (key: string) => {
      haptic.light();
      openDetail(key);
    },
    [openDetail],
  );
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const renderRow = useCallback(
    ({ item }: { item: LibraryItem | { letter: string } }) =>
      'letter' in item ? (
        <View style={styles.letter}>
          <Text variant="overline" tone="tertiary">
            {item.letter}
          </Text>
        </View>
      ) : (
        <LibraryRow item={item} picking={picking} selected={pickedSet.has(item.key)} onPress={onRowPress} onLongPress={onRowLongPress} />
      ),
    [picking, pickedSet, onRowPress, onRowLongPress],
  );

  return (
    <View style={styles.screen}>
      <NavHeader title={picking ? 'Add exercises' : 'Exercise library'} icon={picking ? 'close' : 'back'} inSheet={picking} />
      <View style={styles.search}>
        <Icon name="scope" size={18} color={color.textTertiary} />
        <TextInput
          maxFontSizeMultiplier={1.8}
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${EXERCISE_LIBRARY.length} exercises or muscles`}
          accessibilityLabel="Search exercises or muscles"
          placeholderTextColor={color.textTertiary}
          style={styles.input}
          selectionColor={color.accent}
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          <Chip label="All" active={group === 'all'} onPress={() => setGroup('all')} />
          {groups.map((g) => (
            <Chip key={g} label={GROUP_LABEL[g]} active={group === g} onPress={() => setGroup(g)} />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(i) => ('letter' in i ? `letter:${i.letter}` : i.key)}
        renderItem={renderRow}
        stickyHeaderIndices={stickyIndices.length ? stickyIndices : undefined}
        extraData={picked}
        initialNumToRender={12}
        windowSize={7}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + (picking ? 110 : space.xl) }}
        ListEmptyComponent={<EmptyState icon="scope" title="No matches" body="Try a different name, or tap All to clear the filter." />}
      />
      {picking ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
          <Button
            title={picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'exercise' : 'exercises'}` : 'Select exercises'}
            disabled={!picked.length}
            onPress={() => {
              if (toSession) {
                const at = useSessionStore.getState().exercises.length;
                useSessionStore.getState().addExercises(picked);
                toast(`Added ${plural(picked.length, 'exercise')} to the end of your workout`, {
                  icon: 'check',
                  action: { label: 'Go to it', onPress: () => { useSessionStore.getState().setIndex(at); useSessionStore.getState().expand(); } },
                });
              } else useRoutineStore.getState().addToDraft(picked);
              navigation.goBack();
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  letter: { paddingHorizontal: space.gutter, paddingTop: space.md, paddingBottom: 6, backgroundColor: color.bg },
  screen: { flex: 1, backgroundColor: color.bg },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: space.md,
    paddingHorizontal: space.md,
    height: 48,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: color.surface,
  },
  input: { flex: 1, color: color.text, fontFamily: font.medium, fontSize: 17, height: 48 },
  chips: { paddingHorizontal: space.md, gap: 8, paddingVertical: space.md },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: color.lineStrong, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: color.accent, borderColor: color.accent },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.md, paddingTop: space.md, backgroundColor: color.bg },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.gutter },
});
