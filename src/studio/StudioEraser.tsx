import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { studioIndex } from './origin';
import { finishStudioErase, observeStudioErase, startStudioErase, studioEraseState } from './erase';

export const useStudioErase = () => useSyncExternalStore(observeStudioErase, studioEraseState);
const uri = studioIndex + '#erase';
const source = { uri };
// WKWebView can omit the fragment from the frame request URL. The injected
// script still checks the exact document hash and uses a per-job nonce.
const isEraseFrame = (url: string) => url === uri || url === studioIndex;

/** Mounted beside navigation so deletion also works with Studio closed. */
export function StudioEraser() {
  const job = useStudioErase();
  useEffect(() => {
    void startStudioErase();
    const sub = AppState.addEventListener('change', value => {
      if (value === 'active') void startStudioErase();
    });
    return () => sub.remove();
  }, []);
  if (job.status !== 'erasing') return null;
  return <EraseView key={job.revision} job={job} />;
}

function EraseView({ job }: { job: ReturnType<typeof studioEraseState> }) {
  const [nonce] = useState(() => randomUUID());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Let React unmount any normal WebView and release its database handles.
    const delay = setTimeout(() => setReady(true), 100);
    const timer = setTimeout(() => void finishStudioErase(job, false), 45000);
    return () => { clearTimeout(delay); clearTimeout(timer); };
  }, [job]);
  const failed = () => { void finishStudioErase(job, false); };
  function onMessage({ nativeEvent: event }: WebViewMessageEvent) {
    if (!isEraseFrame(event.url)) return;
    if (event.data === 'erased:' + nonce) void finishStudioErase(job, true);
    else if (event.data === 'failed:' + nonce) failed();
  }
  // The URI carries neither an identity nor an instruction to delete. Only this
  // dedicated native WebView supplies the job. No account or service bridge here.
  const inject = 'if(window.top===window && location.href===' + JSON.stringify(uri) +
    '){window.__GRUNTZ_ERASE__=' + JSON.stringify({ nonce, owners: job.owners }) +
    ';window.dispatchEvent(new Event("gruntz-erase"));}true;';
  if (!ready) return null;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.hidden}>
    <WebView source={source} domStorageEnabled originWhitelist={['*']} allowFileAccess={false}
      mixedContentMode="never" allowUniversalAccessFromFileURLs={false} allowFileAccessFromFileURLs={false}
      onShouldStartLoadWithRequest={request => isEraseFrame(request.url)}
      injectedJavaScript={inject} onMessage={onMessage} onError={failed}
      onContentProcessDidTerminate={failed} onRenderProcessGone={failed} />
  </View>;
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
