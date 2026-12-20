// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { eraseProfiles, waitForEraseJob } from './gruntz-erase.js'
import { nutritionProfileKey, nutritionScope } from './nutrition-scope.js'

const scope = id => nutritionScope(nutritionProfileKey({ user: { id } }))
const storage = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const read = key => JSON.parse(localStorage.getItem(key))

function fixture(owner, mirrorOwner = owner) {
  const files = new Map()
  const deleted = []
  const indexedDB = {
    deleteDatabase(name) {
      const result = {}
      deleted.push(name)
      queueMicrotask(() => result.onsuccess())
      return result
    },
  }
  const mirror = {
    read: async key => structuredClone(files.get(key)),
    delete: async key => files.delete(key),
    write: async (key, value) => files.set(key, structuredClone(value)),
  }
  localStorage.setItem('gym_owner', owner)
  localStorage.setItem('gym_state_owner', owner)
  localStorage.setItem('mixit_verified_profile', owner)
  localStorage.setItem('gym_owner_name', 'profile')
  storage('gym_user', { id: owner })
  storage('gym_state_v1', { workouts: ['private'] })
  storage('gym_adopt', { uid: owner })
  storage('gym_legacy_owed', { owner })
  files.set('opengym-state.json', { workouts: ['private'] })
  files.set('opengym-state.next.json', { workouts: ['private'] })
  files.set('opengym-state-owner.json', { owner: mirrorOwner, ts: 2 })
  const stashes = {}, list = {}
  for (const id of ['a', 'ab', 'local-p']) {
    stashes['|' + id] = { uid: id, name: 'private' }
    list['gruntz:' + id + '|server|openai|api.openai.com'] = { allowed: true }
    storage('gruntz.cloud.enabled.v1.' + id, 1)
    storage('on-outbox:' + scope(id) + ':local', ['meal'])
    storage('on-outbox-ids:' + scope(id) + ':local', { id: 1 })
  }
  files.set('opengym-stash.json', stashes)
  files.set('opengym-coach-consent.json', { list })
  storage('gym_stash', stashes)
  storage('gym_coach_ai_consent', { list })
  return { env: { indexedDB, localStorage }, files, mirror, deleted }
}

afterEach(() => {
  localStorage.clear()
  delete window.__GRUNTZ_HOST__
  delete window.__GRUNTZ_ERASE__
  delete window.ReactNativeWebView
})

it('erases a signed-in account and every matching file without removing similar IDs', async () => {
  const { env, files, mirror, deleted } = fixture('a')
  await eraseProfiles(['a'], env, mirror)
  for (const key of ['gym_owner', 'gym_state_owner', 'gym_user', 'mixit_verified_profile', 'gym_owner_name',
    'gym_state_v1', 'gym_adopt', 'gym_legacy_owed', 'gruntz.cloud.enabled.v1.a',
    'on-outbox:' + scope('a') + ':local', 'on-outbox-ids:' + scope('a') + ':local'])
    expect(localStorage.getItem(key), key).toBeNull()
  expect([...files.keys()]).toEqual(['opengym-stash.json', 'opengym-coach-consent.json'])
  expect(read('gym_stash')).toEqual(files.get('opengym-stash.json'))
  expect(Object.keys(read('gym_stash'))).toEqual(['|ab', '|local-p'])
  expect(read('gym_coach_ai_consent')).toEqual(files.get('opengym-coach-consent.json'))
  expect(Object.keys(read('gym_coach_ai_consent').list)).toEqual(['gruntz:ab|server|openai|api.openai.com', 'gruntz:local-p|server|openai|api.openai.com'])
  expect(deleted).toEqual(['mixit-food-' + scope('a') + '-files', 'gruntz-media-' + nutritionScope('a')])
  expect(localStorage.getItem('gruntz.cloud.enabled.v1.ab')).toBe('1')
  expect(read('on-outbox:' + scope('local-p') + ':local')).toEqual(['meal'])
})

it('removes only stale stashes if a different account is active, including on retry', async () => {
  const { env, files, mirror } = fixture('ab')
  for (let i = 0; i < 2; i++) await eraseProfiles(['a','local-p'], env, mirror)
  expect(read('gym_user').id).toBe('ab')
  expect(read('gym_state_v1').workouts).toEqual(['private'])
  expect(files.get('opengym-state-owner.json').owner).toBe('ab')
  expect(files.get('opengym-state.json').workouts).toEqual(['private'])
  expect(Object.keys(read('gym_stash'))).toEqual(['|ab'])
  expect(read('on-outbox:' + scope('ab') + ':local')).toEqual(['meal'])
})

it('retries a blocked nutrition database without removing a different mirror owner', async () => {
  const { env, files, mirror } = fixture('local-p','ab')
  const blocked = { deleteDatabase: () => {
    const result = {}
    queueMicrotask(() => result.onblocked())
    return result
  } }
  await expect(eraseProfiles(['local-p'], { ...env, indexedDB: blocked }, mirror)).rejects.toThrow('database')
  await eraseProfiles(['local-p'], env, mirror)
  expect(files.get('opengym-state-owner.json').owner).toBe('ab')
  expect(localStorage.getItem('gym_owner')).toBeNull()
})

it('does not delete anything for a URL or for a normal authenticated WebView', async () => {
  const { env, mirror } = fixture('a')
  await expect(eraseProfiles([''], env, mirror)).rejects.toThrow()
  window.ReactNativeWebView = { postMessage: vi.fn() }
  window.location.hash = '#erase'
  waitForEraseJob()
  window.__GRUNTZ_HOST__ = { uid: 'a' }
  window.__GRUNTZ_ERASE__ = { nonce: '00000000-0000-4000-8000-000000000002', owners:['a'] }
  window.dispatchEvent(new Event('gruntz-erase'))
  expect(localStorage.getItem('gym_owner')).toBe('a')
  expect(window.ReactNativeWebView.postMessage).not.toHaveBeenCalled()
})
