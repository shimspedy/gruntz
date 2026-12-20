import { createClient } from '@supabase/supabase-js';
import { type Row } from './cloud.ts';
import { handle, type Services } from './service.ts';
import { fail } from './http.ts';

const url = Deno.env.get('SUPABASE_URL');
const adminKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

function services(url: string, key: string): Services {
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const data = (uid: string) => db.from('gruntz_studio_cloud').select('rev,wid,snapshot').eq('user_id', uid);
  return {
    apiKey: Deno.env.get('GRUNTZ_OPENAI_KEY') || '',
    revenueCatKey: Deno.env.get('GRUNTZ_REVENUECAT_SECRET') || '',
    entitlement: Deno.env.get('GRUNTZ_REVENUECAT_ENTITLEMENT') || 'pro',
    transport: fetch,
    async member(token) {
      const { data: { user }, error } = await db.auth.getUser(token);
      if (error && (!error.status || error.status >= 500)) throw Error('Auth unavailable');
      if (
        error || !user?.id || user.is_anonymous || !user.email_confirmed_at ||
        Date.parse(user.banned_until || '') > Date.now()
      ) return null;
      return { id: user.id, createdAt: user.created_at };
    },
    async reserve(uid, feature, included = false) {
      const { data } = await db.rpc('gruntz_studio_reserve', { p_user: uid, p_feature: feature, p_included: included })
        .throwOnError();
      return data === true;
    },
    async trial(uid, start) {
      const { data } = await db.rpc('gruntz_studio_trial', { p_user: uid, p_start: start }).throwOnError();
      return data === true;
    },
    async billingId(user_id, device_hash, create) {
      const links = () => db.from('gruntz_studio_links');
      if (create) {
        // A retry can reuse this mapping but can never replace it.
        const { error } = await links().insert({ user_id, device_hash });
        if (error && error.code !== '23505') throw Error('Cannot link');
      }
      const { data } = await links().select('billing_id').match({ user_id, device_hash }).maybeSingle()
        .throwOnError();
      return data?.billing_id ?? null;
    },
    cloud: {
      async read(uid) {
        return (await data(uid).maybeSingle<Row>().throwOnError()).data;
      },
      async revision(user_id) {
        return (await db.from('gruntz_studio_cloud').select('rev,wid').eq('user_id', user_id)
          .maybeSingle<Pick<Row, 'rev' | 'wid'>>().throwOnError()).data;
      },
      async erase(user_id) {
        await db.from('gruntz_studio_cloud').delete().eq('user_id', user_id).throwOnError();
      },
      async swap(user_id, existing, next) {
        const table = db.from('gruntz_studio_cloud');
        if (!existing) {
          const { error } = await table.insert({ ...next, user_id });
          if (error?.code === '23505') return false;
          if (error) throw Error('Cannot store snapshot');
          return true;
        }
        const { data } = await table.update(next).match({ user_id, rev: existing.rev, wid: existing.wid })
          .select('rev').maybeSingle().throwOnError();
        return data?.rev === next.rev;
      },
    },
  };
}

const deps = url && adminKey ? services(url, adminKey) : null;
Deno.serve((request) => deps ? handle(request, deps) : fail(503, 'unavailable'));
