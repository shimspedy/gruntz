import { cloudState } from '../../../studio/api/gruntz-cloud-state.js';
import { stampPut } from './sync-stamps.js';
import { fail, type Fields, limit, record, respond } from './http.ts';

export type Row = { rev: number; wid: string; snapshot: Fields };
export type Cloud = {
  read: (uid: string) => Promise<Row | null>;
  revision: (uid: string) => Promise<Pick<Row, 'rev' | 'wid'> | null>;
  erase: (uid: string) => Promise<void>;
  swap: (uid: string, expected: Row | null, next: Row) => Promise<boolean>;
};
export const recovery = new Set(['GET /api/billing/export', 'DELETE /api/data']);
export const routes = new Set([...recovery, 'GET /api/data', 'GET /api/data/rev', 'PUT /api/data']);
const snapshot = (row: Row | null) => ({ rev: row?.rev || 0, wid: row?.wid, state: row?.snapshot ?? null });
const conflict = (row: Row | null) => respond(409, { ...snapshot(row), code: 'conflict', error: 'conflict' });

export async function cloud(uid: string, route: string, body: unknown, db: Cloud) {
  if (route === 'DELETE /api/data') {
    await db.erase(uid);
    return respond(200, { ok: true });
  }
  if (route === 'GET /api/data/rev') {
    const revision = await db.revision(uid);
    return respond(200, { rev: revision?.rev || 0, wid: revision?.wid });
  }
  const prior = await db.read(uid);
  if (route === 'GET /api/billing/export') {
    return respond(200, { data: prior?.snapshot ?? null, rev: prior?.rev || 0 });
  }
  if (route === 'GET /api/data') return respond(200, snapshot(prior));
  if (
    route !== 'PUT /api/data' || !record(body) || !record(body.state) ||
    typeof body.baseRev !== 'number' || !Number.isSafeInteger(body.baseRev) || body.baseRev < 0 ||
    body.stamped !== true
  ) return fail(400, 'invalid_write');
  if (body.baseRev !== (prior?.rev || 0) || (body.baseWid ?? null) !== (prior?.wid ?? null)) {
    return conflict(prior);
  }
  if (![body.state.workouts, body.state.routines].every((v) => Array.isArray(v) && v.every(record))) {
    return fail(400, 'invalid_state');
  }
  const current = prior?.snapshot;
  const rev = body.baseRev + 1;
  const wid = crypto.randomUUID();
  let state: Fields;
  try {
    // Shared allowlist excludes account, clinical, profile and photo fields.
    state = cloudState(body.state) as Fields;
    if (current?.resetAt && Number(current.resetAt) > (Number(state.resetAt) || 0)) {
      state.resetAt = current.resetAt;
      state.resetIds = current.resetIds;
    }
    stampPut(current, state, { overRead: true, stamped: true });
    delete state._prior;
    delete state._unstamped;
    state._rev = rev;
    state._wid = wid;
    const history = current?._wids;
    state._wids = prior ? [...(Array.isArray(history) ? history : []), prior.wid].slice(-50) : [];
    if (new TextEncoder().encode(JSON.stringify(state)).length > limit) return fail(413, 'too_large');
  } catch {
    return fail(400, 'invalid_state');
  }
  // Compare revision *and* write ID in the UPDATE. No race between two
  // devices, including a stale write after erasing and recreating a backup.
  if (!await db.swap(uid, prior, { rev, wid, snapshot: state })) return conflict(await db.read(uid));
  return respond(200, { ok: true, rev, wid, ts: state._ts || null });
}
