import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { RootStackParamList, TabParamList } from '../types/navigation';
import { useUserStore } from '../store/useUserStore';
import { useTrainingAccess } from '../store/useSubscriptionStore';
import { getSupabase } from '../services/supabaseClient';
import { isMilitaryProfile } from '../features/serviceAudience';
import { SessionMiniBar } from '../components/session/SessionMiniBar';
import { useSessionStore } from '../store/useSessionStore';
import { useTeamInboxStore } from '../store/useTeamInboxStore';
import { totalUnread } from '../features/teamInbox';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { color } from '../ui/tokens';
import { useStudioErase } from './StudioEraser';
import { useMissionSchedule } from './missionSchedule';
import { startStudioErase } from './erase';
import { guestId, handleStudioMessage, isStudioDocument, studioIndex, studioRoot } from './bridge';

type Props = BottomTabScreenProps<TabParamList, 'Train'>;
const paths = { home: '/home', plans: '/plan', stats: '/stats', library: '/library', routines: '/plan?view=routines' } as const;
function useStudioAccount() {
  const [identity, setIdentity] = useState<string | null | undefined>(() => getSupabase() ? undefined : null);
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let disposed = false;
    const {data} = supabase.auth.onAuthStateChange((_, session) => {
      if (!disposed) setIdentity(session?.user.id ?? null);
    });
    return () => { disposed = true; data.subscription.unsubscribe(); };
  }, []);
  return identity;
}

export default function StudioScreen(props: Props) {
  const erase = useStudioErase();
  const identity = useStudioAccount();
  const profile = useUserStore(s => s.profile);
  const uid = identity ?? guestId(profile?.id);
  const minimized = useSessionStore(s => s.active && s.minimized);
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    {minimized && <SessionMiniBar />}
    {erase.status === 'failed' ?
      <Tap accessibilityRole="button" style={styles.retry} onPress={() => void startStudioErase()}>
        <Text align="center">Couldn’t finish clearing saved training data. Tap to retry.</Text>
      </Tap> : identity === undefined || erase.status !== 'ready' ? <ActivityIndicator color={color.accent} /> :
      <StudioView key={uid} {...props} uid={uid} signedIn={!!identity} />}
  </SafeAreaView>;
}

function StudioView({uid, signedIn, route}: Props & { uid: string; signedIn: boolean }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const unread = useTeamInboxStore(s => signedIn ? totalUnread(s.unread) : 0);
  const rank = useUserStore(s => s.progress.current_rank);
  const level = useUserStore(s => s.progress.current_level);
  const view = useRef<WebView>(null);
  const pro = useTrainingAccess();
  const mission = useMissionSchedule();
  const profile = useUserStore(s => s.profile);
  const requested = route.params?.entry;
  const entry = requested && Object.hasOwn(paths, requested) ? requested : 'home';
  const [failed, setFailed] = useState(false);
  // A second link should navigate the existing app, never re-load a running workout.
  const [source, setSource] = useState(() => ({uri: studioIndex + '#' + paths[entry]}));
  const previousParams = useRef(route.params);
  useEffect(() => {
    if (!route.params || previousParams.current === route.params) return;
    previousParams.current = route.params;
    view.current?.injectJavaScript('window.dispatchEvent(new CustomEvent("gruntz-entry",{detail:' +
      JSON.stringify(entry === 'plans' ? 'plans' : paths[entry]) + '}));true;');
  }, [entry, route.params]);
  // Never inject credentials, trial timestamps, unit names, location or private health data.
  const state = JSON.stringify({uid, name: profile?.display_name, signedIn, pro, entry, rank, level, unread, mission,
    military: isMilitaryProfile(profile), units: profile?.settings.units, platform: Platform.OS});
  const inject = 'if(window.top===window && location.href.split("#")[0]===' + JSON.stringify(studioIndex) +
    '){window.__GRUNTZ_HOST__=' + state + ';window.dispatchEvent(new Event("gruntz-host"));}true;';
  useEffect(() => { view.current?.injectJavaScript(inject); }, [inject]);
  useFocusEffect(useCallback(() => {
    view.current?.injectJavaScript('window.dispatchEvent(new Event("gruntz-refresh"));true;');
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const session = useSessionStore.getState();
      if (!view.current || (session.active && !session.minimized)) return false;
      view.current.injectJavaScript('window.dispatchEvent(new Event("gruntz-back"));true;');
      return true;
    });
    return () => sub.remove();
  }, []));
  const onMessage = async ({ nativeEvent }: WebViewMessageEvent) => {
    if (!isStudioDocument(nativeEvent.url)) return;
    const reply = await handleStudioMessage(nativeEvent.data, uid, navigation);
    if (!reply || !view.current) return;
    view.current.injectJavaScript('if(window.__GRUNTZ_HOST__?.uid===' + JSON.stringify(uid) +
      '){window.dispatchEvent(new CustomEvent("gruntz-reply",{detail:' + JSON.stringify(reply) + '}));}true;');
  };
  if (failed) return <Tap accessibilityRole="button" style={styles.retry} onPress={() => {
    setSource({uri: studioIndex + '#' + paths[entry]});
    setFailed(false);
  }}>
    <Text align="center">Training could not open. Tap to retry.</Text>
  </Tap>;
  return <WebView style={styles.screen} source={source} domStorageEnabled
    allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} sharedCookiesEnabled={false}
    setSupportMultipleWindows={false} allowFileAccess={false} allowFileAccessFromFileURLs={false}
    allowUniversalAccessFromFileURLs={false} mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
    originWhitelist={['*']} onShouldStartLoadWithRequest={r => isStudioDocument(r.url) ||
      (r.isTopFrame !== true && r.url.startsWith(studioRoot + 'nutrition-app/'))}
    onMessage={onMessage} ref={view}
    injectedJavaScriptBeforeContentLoaded={inject} injectedJavaScript={inject}
    onLoadEnd={() => view.current?.injectJavaScript(inject)}
    onError={() => setFailed(true)} onContentProcessDidTerminate={() => setFailed(true)}
    onRenderProcessGone={() => setFailed(true)} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  retry: { flex: 1, justifyContent: 'center' },
});
