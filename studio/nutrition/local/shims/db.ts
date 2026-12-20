// The embedded Gruntz worker runs upstream's database in memory. Its read-only catalog seed
// is shipped once; personal rows belong to the active Gruntz profile and are restored before
// any request (mixit-records.ts). A second tab can never lock or replace this tab's database.
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../../src/db/schema'
import { MIGRATIONS } from '../migrations.gen'
import { sha256 } from './crypto'
import { LocalBuffer } from './buffer'

export type Db = PostgresJsDatabase<typeof schema>

interface DbHandle {
  db: Db
  close: () => Promise<void>
}

// The same extension as '@electric-sql/pglite/contrib/pg_trgm', under another file name: Android's
// packaging unpacks every *.gz it finds in an app and drops the ending, so a file called
// pg_trgm.tar.gz is not there any more once the APK is built. The same goes for the catalogue.
const pg_trgm = {
  name: 'pg_trgm',
  setup: async () => ({ bundlePath: new URL('../pg_trgm.bundle', import.meta.url) }),
}

/** How far the start has come, for the page's first screen. */
export type BootStep = 'opening' | 'catalogue' | 'migrating' | 'ready'

/** What the start spent its time on, in ms since the worker began (read by the tests). */
export const bootTimes: [string, number][] = []
const mark = (what: string) => bootTimes.push([what, Math.round(performance.now())])
let onStep: (s: BootStep) => void = () => {}
export function onBootStep(fn: (s: BootStep) => void) {
  onStep = fn
}

async function seed(): Promise<Blob | null> {
  try {
    const res = await fetch(new URL('../seed.bundle', import.meta.url))
    return res.ok ? await res.blob() : null
  } catch {
    return null
  }
}

/** The same bookkeeping as drizzle's migrator, with the SQL from the bundle instead of a folder. */
async function migrate(db: Db) {
  const migrations = MIGRATIONS.map((m) => ({
    sql: m.sql.split('--> statement-breakpoint'),
    bps: true,
    folderMillis: m.when,
    hash: LocalBuffer.from(sha256(new TextEncoder().encode(m.sql))).toString('hex'),
  }))
  const d = db as unknown as { dialect: { migrate: (m: unknown, session: unknown, config: object) => Promise<void> }; session: unknown }
  await d.dialect.migrate(migrations, d.session, {})
}

let current: PGlite | null = null

async function open(loadDataDir?: Blob): Promise<DbHandle> {
  const client = new PGlite({ extensions: { pg_trgm }, ...(loadDataDir ? { loadDataDir } : {}) })
  await client.waitReady
  mark('postgres up')
  current = client
  const db = drizzle(client, { schema }) as unknown as Db
  onStep('migrating')
  await migrate(db)
  mark('migrated')
  onStep('ready')
  return {
    db,
    close: async () => {
      if (current === client) current = null
      await client.close()
    },
  }
}

export async function createDb(): Promise<DbHandle> {
  onStep('catalogue')
  const packed = await seed()
  if (!packed) throw new Error('The Gruntz food catalog is missing. Please reopen or update the app.')
  mark('catalogue fetched')
  return open(packed)
}

const g = globalThis as unknown as { __onDb?: Promise<DbHandle> }

/** Everything on this phone as one file: the database's data directory, packed. */
export async function backup(): Promise<Blob> {
  await getDb()
  if (!current) throw new Error('the database is not open')
  await current.exec('CHECKPOINT')
  return current.dumpDataDir('gzip')
}

async function looksLikeBackup(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x1f || head[1] !== 0x8b) return false
  const mark = new TextEncoder().encode('PG_VERSION')
  let found = false
  let carry = new Uint8Array(0)
  try {
    const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (found) continue
      // a name may sit across two chunks: keep the last few bytes of the one before
      const buf = new Uint8Array(carry.length + value.length)
      buf.set(carry)
      buf.set(value, carry.length)
      outer: for (let i = 0; i + mark.length <= buf.length; i++) {
        for (let j = 0; j < mark.length; j++) if (buf[i + j] !== mark[j]) continue outer
        found = true
        break
      }
      carry = buf.slice(Math.max(0, buf.length - mark.length))
    }
  } catch {
    return false
  }
  return found
}

export async function restore(file: Blob): Promise<void> {
  // PGlite is only handed something that is at least a packed data directory
  if (!(await looksLikeBackup(file))) throw new Error('not_a_backup')
  let probe: PGlite | null = null
  try {
    probe = new PGlite({ extensions: { pg_trgm }, loadDataDir: file })
    await probe.waitReady
    const owners = await probe.query('select 1 from users limit 2')
    if (owners.rows.length > 1) throw new Error('not_a_personal_backup')
    await probe.query('select 1 from diary_entries limit 1')
  } catch {
    throw new Error('not_a_backup')
  } finally {
    await probe?.close().catch(() => {})
  }
  const old = g.__onDb
  g.__onDb = undefined
  if (old) await (await old).close().catch(() => {})
  g.__onDb = open(file).catch((e) => {
    g.__onDb = undefined
    throw e
  })
  await g.__onDb
  // A personal archive may come from a standalone installation. It cannot enroll this
  // Gruntz account in the old instance's sessions, integrations or notification deliveries.
  const pg = await nutritionPg()
  await pg.exec("delete from opengym_links; delete from sessions; delete from passkeys; delete from api_tokens; delete from pair_codes; delete from invites; delete from push_subscriptions; delete from app_config; update users set password_hash=null")
}

export function getDb(): Promise<Db> {
  g.__onDb ??= createDb().catch((e) => {
    g.__onDb = undefined
    throw e
  })
  return g.__onDb.then((h) => h.db)
}

export function setDbForTests(handle: DbHandle | undefined) {
  g.__onDb = handle ? Promise.resolve(handle) : undefined
}

export { schema }

export async function nutritionPg() { await getDb(); if (!current) throw new Error('Nutrition database is closed'); return current }
