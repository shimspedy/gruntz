import { coach } from './coach.ts';
import { type Cloud, cloud, recovery, routes } from './cloud.ts';
import { allowed, fail, limit, readObject, record, respond } from './http.ts';

type Member = { id: string; createdAt: string };
export type Services = {
  member: (token: string) => Promise<Member | null>;
  /** `included` marks an AI call from an account in its included days, which draws on a smaller site share. */
  reserve: (uid: string, feature: 'request' | 'link' | 'coach' | 'nutrition', included?: boolean) => Promise<boolean>;
  trial: (uid: string, earliest: string) => Promise<boolean>;
  billingId: (uid: string, deviceHash: string, create: boolean) => Promise<string | null>;
  cloud: Cloud;
  apiKey: string;
  revenueCatKey: string;
  entitlement: string;
  transport: typeof fetch;
};

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const deviceKey = async (device: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(device)));
  return Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');
};

// No client-provided RevenueCat ID, receipt expiry or billing flags. The ID is
// server-generated and scoped to this member and this native installation.
export async function paid(alias: string, deps: Services) {
  if (!deps.revenueCatKey || !uuid.test(alias)) throw Error('Verification unavailable');
  const reply = await deps.transport('https://api.revenuecat.com/v1/subscribers/gzs_' + alias, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    // Informational reads must not update the customer's last_seen.
    headers: { Authorization: 'Bearer ' + deps.revenueCatKey },
  });
  if (reply.status === 404) return false;
  if (!reply.ok) throw Error('Verification failed');
  const { subscriber } = await reply.json();
  if (!record(subscriber?.entitlements)) throw Error('Missing entitlement data');
  const entry = subscriber.entitlements[deps.entitlement];
  if (!record(entry) || typeof entry.product_identifier !== 'string') return false;
  const subscription = subscriber.subscriptions?.[entry.product_identifier];
  if (
    !subscription || subscription.refunded_at || subscription.is_sandbox !== false ||
    !['app_store', 'play_store', 'mac_app_store'].includes(subscription.store)
  ) return false;
  const expiry = (v: unknown) => typeof v === 'string' ? Date.parse(v) || 0 : 0;
  return Math.max(
    expiry(entry.expires_date),
    expiry(entry.grace_period_expires_date),
    expiry(subscription.grace_period_expires_date),
  ) > Date.now();
}

export async function handle(request: Request, deps: Services): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed');
  // Gruntz sends authenticated requests through its native bridge only.
  if (request.headers.has('origin')) return fail(403, 'origin_not_allowed');
  const token = request.headers.get('authorization')?.match(/^Bearer (\S{1,16384})$/i)?.[1];
  if (!token) return fail(401, 'unauthorized');
  try {
    const member = await deps.member(token);
    if (!member || !uuid.test(member.id)) return fail(401, 'unauthorized');
    const uid = member.id;
    if (!await deps.reserve(uid, 'request')) return fail(429, 'rate_limited');
    const data = await readObject(request, limit);
    if (data instanceof Response) return data;
    const { action, device, payload, trialStartedAt } = data;
    if (
      !allowed(data, ['action', 'payload', 'device', 'trialStartedAt']) ||
      (device !== undefined && (typeof device !== 'string' || !uuid.test(device)))
    ) {
      return fail(400, 'invalid_request');
    }
    const hash = typeof device === 'string' ? await deviceKey(device) : null;
    if (action === 'link') {
      if (!hash || !allowed(data, ['action', 'device'])) return fail(400, 'invalid_request');
      if (!deps.revenueCatKey) return fail(503, 'unavailable');
      if (!await deps.reserve(uid, 'link')) return fail(429, 'rate_limited');
      const id = await deps.billingId(uid, hash, true);
      if (!id || !uuid.test(id)) return fail(503, 'unavailable');
      return respond(200, { alias: 'gzs_' + id });
    }
    if (!record(payload) || (action !== 'coach' && action !== 'cloud')) return fail(400, 'invalid_request');
    const route = action === 'cloud' && typeof payload.method === 'string' && typeof payload.path === 'string'
      ? payload.method + ' ' + payload.path
      : '';
    if (action === 'cloud') {
      if (!routes.has(route) || !allowed(payload, ['method', 'path', 'body'])) {
        return fail(400, 'invalid_request');
      }
      // Expiration, missing store credentials and lost devices must never
      // prevent export or removal of the authenticated owner's Studio backup.
      if (recovery.has(route)) return await cloud(uid, route, payload.body, deps.cloud);
    }
    const account = Date.parse(member.createdAt);
    const local = typeof trialStartedAt === 'string' ? Date.parse(trialStartedAt) : account;
    const start = Math.min(account, local, Date.now());
    if (!Number.isFinite(start)) return fail(400, 'invalid_date');
    const subscribed = async () => {
      const id = hash && await deps.billingId(uid, hash, false);
      return !!id && await paid(id, deps);
    };
    let included = true;
    if (!await deps.trial(uid, new Date(start).toISOString())) {
      if (!await subscribed()) return fail(402, 'entitlement_required');
      included = false;
    }
    if (action === 'cloud') return await cloud(uid, route, payload.body, deps.cloud);
    if (JSON.stringify(payload).length > 3_500_000) return fail(413, 'too_large');
    // Included-day accounts share a smaller part of the site's daily AI calls, so they cannot use
    // up a subscriber's. A member who subscribed during those days is counted as a subscriber.
    return await coach(uid, payload, {
      ...deps,
      reserve: async (id, feature) =>
        await deps.reserve(id, feature, included) ||
        (included && await subscribed() && await deps.reserve(id, feature, false)),
    });
  } catch {
    return fail(503, 'unavailable');
  }
}
