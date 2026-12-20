import { BackHandler, Linking, Platform } from 'react-native';
import { scheduleRestDone, cancelRestDone } from '../services/notifications';
import { guestId } from './origin';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../types/navigation';
import { useUserStore } from '../store/useUserStore';
import { getSupabase } from '../services/supabaseClient';
import { studioRequest } from '../services/studioServices';
import { openTrainingTool } from './tools';
import { studioHistory } from './history';
import { studioMission } from './mission';

export { guestId, studioIndex, studioRoot, isStudioDocument } from './origin';

async function shareExport(payload: Record<string, unknown>) {
  const { name, base64 } = payload;
  const dir = FileSystem.cacheDirectory;
  if (!dir || typeof name !== 'string' || !/^[^/\\:\x00-\x1f]{1,130}\.(json|zip|csv|pdf|txt|fit|png|jpe?g)$/i.test(name) ||
      typeof base64 !== 'string' || base64.length > 32 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64))
    throw new Error('Could not prepare this export.');
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing is unavailable.');
  const folder = dir + 'studio-export-' + Date.now() + '/';
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const path = folder + encodeURIComponent(name);
  try {
    await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
    await Sharing.shareAsync(path);
  } finally {
    await FileSystem.deleteAsync(folder, { idempotent: true }).catch(() => undefined);
  }
}

type Navigation = NativeStackNavigationProp<RootStackParamList>;
export async function handleStudioMessage(raw: string, uid: string, navigation: Navigation) {
  if (raw.length > 34 * 1024 * 1024) return;
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg?.type !== 'gruntz' || typeof msg.id !== 'string' || !/^[\w-]{1,64}$/.test(msg.id)) return;
  const { action, payload, id } = msg;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  try {
    let result: unknown = null;
    switch (action) {
      case 'paywall': if (navigation.isFocused()) navigation.navigate('Paywall', { source: 'plan' }); break;
      case 'account': if (navigation.isFocused()) navigation.navigate('Backup'); break;
      case 'tool':
        if (!openTrainingTool(payload.tool, navigation)) throw new Error('Tool unavailable.');
        break;
      case 'history':
        if (!navigation.isFocused()) throw new Error('Inactive training screen.');
        result = await studioHistory(uid);
        break;
      case 'back':
        if (navigation.isFocused()) {
          if (navigation.canGoBack()) navigation.goBack();
          else if (Platform.OS === 'android') BackHandler.exitApp();
        }
        break;
      case 'coach':
      case 'cloud': result = await studioRequest(action, payload, uid); break;
      case 'share': if (navigation.isFocused()) await shareExport(payload); break;
      case 'rest': {
        const at = payload.at;
        if (at === 0) await cancelRestDone('studio-rest');
        else if (typeof at === 'number' && at > Date.now() && at <= Date.now() + 4 * 3600000)
          await scheduleRestDone(at, undefined, 'studio-rest');
        break;
      }
      case 'help': {
        const links = new Map([
          ['support', 'https://gruntzfit.com/support/'],
          ['policy', 'https://gruntzfit.com/privacy-policy/'],
          ['terms', 'https://gruntzfit.com/terms-of-use/'],
          ['source', 'https://github.com/DuarteSantos8/openGym'],
        ]);
        const url = links.get(payload.topic);
        if (url && navigation.isFocused()) await Linking.openURL(url);
        break;
      }
      case 'finished': {
        const mission = studioMission(payload);
        if (!mission) throw new Error('Invalid workout summary.');
        const user = useUserStore.getState();
        const session = await getSupabase()?.auth.getSession();
        const current = session?.data.session?.user.id ?? guestId(user.profile?.id);
        if (current !== uid || useUserStore.getState().profile?.id !== user.profile?.id) return;
        const claimed = user.progress.claimed_missions;
        if (![...claimed].some(key => key.endsWith(':' + mission.workout_day_id))) user.completeMission(mission);
        break;
      }
      default: return;
    }
    return { id, ok: true, result };
  } catch (error) {
    const e = error as { status?: number; code?: string; result?: unknown };
    return { id, ok: false, error: 'Gruntz could not complete this request.', status: e?.status ?? 503,
      code: e?.code || 'unavailable', result: e?.status === 409 ? e.result : undefined };
  }
}
