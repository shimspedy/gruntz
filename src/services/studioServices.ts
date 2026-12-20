import { Alert, AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config/backup';
import { REVENUECAT_ENTITLEMENT_ID } from '../config/monetization';
import { useSubscriptionStore } from '../store/useSubscriptionStore';
import { configureRevenueCat } from './subscription';
import { getSupabase } from './supabaseClient';

type Action = 'cloud' | 'coach';
type Data = Record<string, unknown>;
type Binding = { device: string; alias: string; prior: string };
const record = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v);
const failure = (status: number, code: string, result?: Data) => Object.assign(
  Error(code), {status, code, ...(result && {result})},
);
const unauthorized = () => failure(401, 'unauthorized');
const unavailable = () => failure(503, 'unavailable');
const denied = () => failure(402, 'entitlement_required');
const key = (uid: string) => 'gruntz.studio.billing.' + uid;
const keyOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const aliasPattern = /^gzs_[0-9a-f-]{36}$/;

async function sessionFor(uid: string) {
  if (!uid) throw unauthorized();
  const client = getSupabase();
  if (!client) throw unavailable();
  const {data: {session}, error} = await client.auth.getSession();
  if (error || !session?.access_token || session.user.id !== uid || session.user.is_anonymous) throw unauthorized();
  return session;
}

// Capture the specific native account for the whole operation. Do not use a
// later session to upload a previous account's diary after a sign-out or switch.
async function send(uid: string, body: Data): Promise<Data> {
  const session = await sessionFor(uid);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), body.action === 'coach' ? 118_000 : 38_000);
  try {
    const response = await fetch(SUPABASE_URL.replace(/\/+$/, '') + '/functions/v1/gruntz-studio', {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: { Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => null);
    await sessionFor(uid);
    if (!record(data)) throw unavailable();
    if (!response.ok) {
      const code = typeof data.code === 'string' && /^[a-z_]{1,48}$/.test(data.code)
        ? data.code : response.status === 401 ? 'unauthorized' : 'unavailable';
      throw failure(response.status, code, response.status === 409 ? data : undefined);
    }
    return data;
  } catch (error) {
    if (error instanceof Error && 'status' in error) throw error;
    throw controller.signal.aborted ? failure(504, 'timeout') : unavailable();
  } finally {
    clearTimeout(timer);
  }
}

async function binding(uid: string): Promise<Binding | null> {
  const raw = await SecureStore.getItemAsync(key(uid), keyOptions);
  if (!raw) return null;
  const saved: unknown = JSON.parse(raw);
  if (!record(saved) || typeof saved.alias !== 'string' || !aliasPattern.test(saved.alias) ||
    typeof saved.prior !== 'string' || typeof saved.device !== 'string') throw unavailable();
  return {device: saved.device, alias: saved.alias, prior: saved.prior};
}

let connection: { uid: string; pending: Promise<string> } | undefined;
let declined: { uid: string; until: number } | undefined;
/** Only after account deletion. Never clear the receipt on sign-out or a backup reset. */
export async function forgetStudioBilling(uid: string) {
  if (!uid) return;
  if (declined?.uid === uid) declined = undefined;
  if (connection?.uid === uid) connection = undefined;
  await SecureStore.deleteItemAsync(key(uid), keyOptions);
}

function confirmLink(account: string) {
  return new Promise<boolean>((resolve) => {
    Alert.alert('Connect Gruntz Pro?',
      'Link the subscription on this device to ' + account +
      ' for Coach and optional workout and nutrition backup. This will not purchase or restore a subscription.',
      [
        {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
        {text: 'Connect', onPress: () => resolve(true)},
      ], {cancelable: true, onDismiss: () => resolve(false)});
  });
}

async function connect(uid: string) {
  const session = await sessionFor(uid);
  if (AppState.currentState !== 'active' ||
      (declined?.uid === uid && declined.until > Date.now())) throw denied();
  if (!await configureRevenueCat()) throw unavailable();
  const {default: purchases} = await import('react-native-purchases');
  const prior = await purchases.getAppUserID();
  const saved = await binding(uid);
  if (saved?.alias === prior) return saved.device;
  // Never switch a signed-in RevenueCat user, transfer a receipt or restore a
  // subscription implicitly. An alias must be issued for this account by the server.
  if (!prior.startsWith('$RCAnonymousID:') || !await purchases.isAnonymous()) {
    throw failure(403, 'billing_account_mismatch');
  }
  if (!(await purchases.getCustomerInfo()).entitlements.active[REVENUECAT_ENTITLEMENT_ID]) throw denied();
  if (!await confirmLink(session.user.email || 'this Gruntz account')) {
    declined = {uid, until: Date.now() + 10 * 60_000};
    throw failure(403,'declined');
  }
  await sessionFor(uid);
  if (connection?.uid !== uid) throw unauthorized();
  let link = saved;
  if (!link || link.prior !== prior) {
    // A reinstallation has a new anonymous store identity. Never replay the
    // previous installation's alias merely because the keychain survived.
    const device = randomUUID();
    const {alias} = await send(uid,{ action: 'link', device });
    if (typeof alias !== 'string' || !aliasPattern.test(alias)) throw unavailable();
    link = {device, alias, prior};
    await SecureStore.setItemAsync(key(uid), JSON.stringify(link), keyOptions);
    if (connection?.uid !== uid) {
      await SecureStore.deleteItemAsync(key(uid), keyOptions);
      throw unauthorized();
    }
  }
  if (await purchases.getAppUserID() !== prior || !await purchases.isAnonymous()) throw denied();
  await sessionFor(uid);
  if (connection?.uid !== uid) throw unauthorized();
  const {customerInfo} = await purchases.logIn(link.alias);
  await sessionFor(uid);
  if (await purchases.getAppUserID() !== link.alias ||
      !customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID]) throw denied();
  return link.device;
}

async function connectOnce(uid: string) {
  if (connection) {
    if (connection.uid !== uid) throw unauthorized();
    return connection.pending;
  }
  const pending = connect(uid);
  connection = {uid,pending};
  try { return await pending; } finally { if (connection?.pending === pending) connection = undefined; }
}

async function deviceFor(uid: string) {
  const saved = await binding(uid);
  if (!saved || !await configureRevenueCat()) return undefined;
  const {default: purchases} = await import('react-native-purchases');
  return await purchases.getAppUserID() === saved.alias ? saved.device : undefined;
}

/** Only the two Studio actions cross the bridge. Tokens and store identifiers never do. */
export async function studioRequest(action: Action, payload: unknown, expectedUid: string): Promise<Data> {
  if (!record(payload) || (action !== 'coach' && action !== 'cloud')) throw failure(400, 'invalid_request');
  await sessionFor(expectedUid);
  if (action === 'cloud' && ((payload.method === 'DELETE' && payload.path === '/api/data') ||
      (payload.method === 'GET' && payload.path === '/api/billing/export'))) {
    return send(expectedUid, {action, payload});
  }
  const {trialStartedAt, entitlementActive} = useSubscriptionStore.getState();
  const started = Date.now();
  const request = {action, payload, trialStartedAt};
  const device = entitlementActive ? await deviceFor(expectedUid) : undefined;
  try {
    return await send(expectedUid, {...request, device});
  } catch (e) {
    // Retry only a definitive pre-provider denial. Never duplicate an AI job,
    // overwrite a conflict, retry a timeout, or offer to link an expired receipt.
    if (!entitlementActive || device || !record(e) || e.status !== 402 ||
        e.code !== 'entitlement_required') throw e;
    const connected = await connectOnce(expectedUid);
    // After a long consent dialog the requester may no longer be waiting.
    // Keep the link but never start an AI job or upload against a stale request.
    if (Date.now() - started > (action === 'coach' ? 25_000 : 20_000)) throw failure(504, 'timeout');
    return send(expectedUid,{...request, device: connected});
  }
}
