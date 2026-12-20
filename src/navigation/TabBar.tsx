import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { ChallengePill, useChallengePillVisible } from '../components/ChallengeSheet';
import { MissionActions, ToolScreen } from '../components/TabHeader';
import { SessionMiniBar } from '../components/session/SessionMiniBar';
import { useSessionStore } from '../store/useSessionStore';
import { useUiStore } from '../store/useUiStore';
import { Icon, type IconName } from '../ui/Icon';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { color, motion, radius, space } from '../ui/tokens';
import { useCreateActions, type CreateAction } from './createActions';

/** Keep the challenge in the scroll area so short windows can still reach every tool. */
export function MissionChrome({ lead, tools, trackerActive, children }: React.PropsWithChildren<{
  lead: React.ReactNode;
  tools: CreateAction[];
  trackerActive: boolean;
}>) {
  const insets = useSafeAreaInsets();
  const menuOpen = useUiStore((s) => s.createMenuOpen);
  const setMenu = useUiStore((s) => s.setCreateMenu);
  const sessionMin = useSessionStore((s) => s.active && s.minimized);
  const pillVisible = useChallengePillVisible();
  useFocusEffect(React.useCallback(() => () => setMenu(false), [setMenu]));

  return (
    <View style={styles.screen}>
      <View
        style={styles.screen}
        accessibilityElementsHidden={menuOpen}
        importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}
      >
        <ToolScreen title="Missions" right={<MissionActions />} footer={sessionMin ? <SessionMiniBar /> : null}>
          <View style={styles.content}>
            {sessionMin ? null : lead}
            {pillVisible ? <ChallengePill /> : null}
            {children}
          </View>
        </ToolScreen>
      </View>
      <CreateMenu bottom={insets.bottom} tools={tools} challengeVisible={pillVisible} trackerActive={trackerActive} />
    </View>
  );
}

function CreateMenu({ bottom, tools = [], challengeVisible, trackerActive }: {
  bottom: number;
  tools?: CreateAction[];
  challengeVisible?: boolean;
  trackerActive?: boolean;
}) {
  const open = useUiStore((s) => s.createMenuOpen);
  const setMenu = useUiStore((s) => s.setCreateMenu);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // The current workout, readiness check-in and visible challenge already have
  // their own controls. Keep a dismissed or completed challenge reachable.
  const shortcuts = useCreateActions();
  const actions = [
    ...shortcuts.filter(a => !a.highlight && a.icon !== 'pulse' && !(challengeVisible && a.icon === 'flame')
      && !(trackerActive && a.icon === 'run')),
    ...tools.map(tool => ({ ...tool, onPress: () => { setMenu(false); tool.onPress(); } })),
  ];
  const t = useSharedValue(0);
  const [mounted, setMounted] = React.useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      t.set(withSpring(1, motion.sheet));
      return undefined;
    } else {
      t.set(withTiming(0, { duration: 180, easing: motion.easeOut }));
      const id = setTimeout(() => setMounted(false), 190);
      return () => clearTimeout(id);
    }
  }, [open, t]);

  const scrim = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [0, 1], [0, 1]) }));
  const card = useAnimatedStyle(() => ({
    opacity: interpolate(t.get(), [0, 0.6], [0, 1], 'clamp'),
    transform: [{ translateY: interpolate(t.get(), [0, 1], [28, 0]) }, { scale: interpolate(t.get(), [0, 1], [0.94, 1]) }],
  }));

  if (!mounted) return null;
  return (
    <View accessibilityViewIsModal={open} onAccessibilityEscape={() => setMenu(false)} style={[StyleSheet.absoluteFill, { bottom }]} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]}>
        <Tap feedback="none" style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View style={[styles.menu, { maxHeight: Math.max(0, Math.min(height * 0.7, height - bottom - insets.top - 12 - space.sm)), transformOrigin: 'bottom center' }, card]}>
        <ScrollView accessibilityLabel="Training tools" style={styles.menuScroll} contentContainerStyle={styles.menuContent} bounces={false} keyboardShouldPersistTaps="handled">
          {actions.map((a, i) => (
            <MenuRow key={a.title} index={i} open={open} {...a} />
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function MenuRow({
  icon,
  title,
  subtitle,
  onPress,
  index,
  open,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  onPress: () => void;
  index: number;
  open: boolean;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(open ? withDelay(Math.min(index, 3) * motion.stagger, withTiming(1, { duration: 180, easing: motion.easeOut })) : withTiming(0, { duration: 120 }));
  }, [open, index, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.get(),
    transform: [{ translateY: interpolate(t.get(), [0, 1], [10, 0]) }],
  }));
  return (
    <Animated.View style={style}>
      <Tap feedback="highlight" baseColor={color.surface} pressedColor={color.surfacePressed} onPress={onPress} style={styles.menuRow} accessibilityLabel={title}>
        <View style={styles.menuIcon}>
          <Icon name={icon} size={20} color={color.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="bodyMedium">
            {title}
          </Text>
          <Text variant="footnote" tone="secondary" style={{ marginTop: 2 }}>
            {subtitle}
          </Text>
        </View>
      </Tap>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.md, paddingTop: space.sm, gap: space.md },
  scrim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  menu: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    bottom: 12,
    backgroundColor: color.surface,
    borderRadius: radius.xl + 4,
    borderCurve: 'continuous',
    overflow: 'hidden',
    boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
  },
  menuScroll: { flexGrow: 0 },
  menuContent: { paddingVertical: space.sm },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: 10, gap: space.md },
  menuIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: color.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
