import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { badgeLabel, pickInboxTarget, totalUnread } from '../features/teamInbox';
import { useSignedIn } from '../hooks/useSignedIn';
import { useReadinessStore } from '../store/useReadinessStore';
import { useTeamInboxStore } from '../store/useTeamInboxStore';
import { Icon } from '../ui/Icon';
import { NavHeader } from '../ui/Layout';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { haptic } from '../ui/haptics';
import { color, font, space } from '../ui/tokens';

/** NavHeader owns the top inset. Keep the Back button and any active session in view. */
export function ToolScreen({ title, right, children, footer }: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <NavHeader title={title} right={right} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

export function MissionActions() {
  const navigation = useNavigation();
  const signedIn = useSignedIn();
  const teamCount = useReadinessStore((s) => s.teamCount);
  const inTeam = teamCount > 0 && (signedIn !== false || __DEV__);
  const unread = useTeamInboxStore((s) => s.unread);
  const latestAt = useTeamInboxStore((s) => s.latestAt);
  const teamIds = useTeamInboxStore((s) => s.teamIds);
  const unreadCount = totalUnread(unread);
  if (!inTeam) return null;
  const openMessages = () => {
    haptic.light();
    const target = pickInboxTarget(teamIds, { unread, latestAt });
    if (target.kind === 'chat') navigation.navigate('Team', { teamId: target.teamId, tab: 'chat' });
    else navigation.navigate('Tabs', { screen: 'Groups' });
  };

  return (
    <Tap
      feedback="opacity"
      onPress={openMessages}
      accessibilityLabel={unreadCount ? `Team messages, ${unreadCount} unread` : 'Team messages'}
      style={styles.messages}
    >
      <Icon name="send" size={23} color={color.text} />
      {unreadCount ? (
        <View style={styles.badge} accessibilityElementsHidden>
          <Text style={styles.badgeText} tabular>{badgeLabel(unreadCount)}</Text>
        </View>
      ) : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingBottom: space.xxl },
  messages: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9,
    backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: color.bg,
  },
  badgeText: { fontFamily: font.bold, fontSize: 11, lineHeight: 13, color: color.text },
});
