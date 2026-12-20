import { KEY, SYNC_KEY, WID_KEY, WID_OWNER_KEY, DIRTY_KEY, LEGACY_KEY, SYNCED_AT_KEY,
  SYNCED_FP_KEY, ADOPT_KEY, STASH_KEY, STASH_FILE, MIRROR_OWNER_FILE } from '../store/store-state.js'
import { nutritionProfileKey, nutritionScope, removeNutritionFiles, removeDatabase } from './nutrition-scope.js'

const CONSENT_FILE = 'opengym-coach-consent.json'
const CONSENT_KEY = 'gym_coach_ai_consent'

async function mirrorStore() {
  // Same private IndexedDB-backed filesystem as mobile.js. Unlike an ordinary
  // boot, cleanup must distinguish a missing file from an unavailable database.
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  const options = path => ({ path, directory: Directory.Data, encoding: Encoding.UTF8 })
  const exists = async fn => {
    try { return await fn() }
    catch (error) {
      if (error?.message === 'File does not exist.') return null
      throw error
    }
  }
  return {
    read: path => exists(async () => JSON.parse((await Filesystem.readFile(options(path))).data)),
    delete: path => exists(() => Filesystem.deleteFile(options(path))),
    write: (path, value) => Filesystem.writeFile({ ...options(path), data: JSON.stringify(value) }),
  }
}

// Stashes and consent files contain other people's data too. Edit both copies
// independently so a stale mirror can neither overwrite nor revive an account.
function prune(record, owners, consent) {
  const items = consent ? record?.list : record
  if (!items) return false
  let changed = false
  for (const [key, entry] of Object.entries(items)) {
    const remove = consent
      ? owners.some(uid => key.startsWith('gruntz:' + uid + '|'))
      : owners.includes(entry?.uid ?? key.slice(key.lastIndexOf('|') + 1))
    if (remove) {
      delete items[key]
      changed = true
    }
  }
  return changed
}

export async function eraseProfiles(owners, env = globalThis, mirror = null) {
  if (!Array.isArray(owners) || !owners.length ||
    owners.some(uid => typeof uid !== 'string' || !uid.trim() || uid.length > 160)) throw Error('Invalid cleanup request.')
  const storage = env.localStorage
  const read = key => JSON.parse(storage.getItem(key))
  const files = mirror ?? await mirrorStore()
  const owner = storage.getItem('gym_owner')
  const savedOwner = storage.getItem(WID_OWNER_KEY) || owner
  if (owners.includes(savedOwner)) {
    for (const key of [KEY, SYNC_KEY, WID_KEY, WID_OWNER_KEY, DIRTY_KEY, SYNCED_AT_KEY, SYNCED_FP_KEY])
      storage.removeItem(key)
  }
  if (owners.includes(owner)) {
    storage.removeItem('gym_owner_name')
    // A previous boot could have stopped between saving a copy and switching
    // its owner marker. Never present another profile's data as an unowned log.
    if (savedOwner && !owners.includes(savedOwner)) storage.setItem('gym_owner', savedOwner)
    else storage.removeItem('gym_owner')
  }
  if (owners.includes(read('gym_user')?.id)) storage.removeItem('gym_user')
  if (owners.includes(storage.getItem('mixit_verified_profile'))) storage.removeItem('mixit_verified_profile')
  if (owners.includes(read(ADOPT_KEY)?.uid)) storage.removeItem(ADOPT_KEY)
  if (owners.includes(read(LEGACY_KEY)?.owner)) storage.removeItem(LEGACY_KEY)
  for (const [key, path, consent] of [[STASH_KEY, STASH_FILE, false], [CONSENT_KEY, CONSENT_FILE, true]]) {
    const local = read(key)
    if (prune(local, owners, consent)) {
      if (Object.keys(consent ? local.list : local).length) storage.setItem(key, JSON.stringify(local))
      else storage.removeItem(key)
    }
    const copy = await files.read(path)
    if (prune(copy, owners, consent)) {
      if (Object.keys(consent ? copy.list : copy).length) await files.write(path, copy)
      else await files.delete(path)
    }
  }
  const mirrorOwner = await files.read(MIRROR_OWNER_FILE)
  if (owners.includes(mirrorOwner?.owner)) {
    await files.delete('opengym-state.next.json')
    await files.delete('opengym-state.json')
    // Remove the marker last so an interrupted erase can safely retry.
    await files.delete(MIRROR_OWNER_FILE)
  }
  for (const id of owners) {
    storage.removeItem('gruntz.cloud.enabled.v1.' + id)
    await removeNutritionFiles(nutritionProfileKey({ user: { id } }), env, { strict: true })
    await removeDatabase('gruntz-media-' + nutritionScope(id), env)
  }
}

// The native eraser is a separate top-level document with no authenticated
// host, service bridge or active training store. A hash/link alone does nothing.
export function waitForEraseJob() {
  const run = async () => {
    const job = window.__GRUNTZ_ERASE__
    const bridge = window.ReactNativeWebView
    if (window.top !== window || window.__GRUNTZ_HOST__ || typeof bridge?.postMessage !== 'function' ||
      typeof job?.nonce !== 'string' || !/^[a-f0-9-]{36}$/i.test(job.nonce)) return
    window.removeEventListener('gruntz-erase', run)
    delete window.__GRUNTZ_ERASE__
    try {
      await eraseProfiles(job.owners)
      bridge.postMessage('erased:' + job.nonce)
    } catch { bridge.postMessage('failed:' + job.nonce) }
  }
  window.addEventListener('gruntz-erase', run)
  run()
}
