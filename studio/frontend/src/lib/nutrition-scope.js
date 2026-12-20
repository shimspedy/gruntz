import { sha256HexJs } from './sha256.js'

export const nutritionProfileKey = s => JSON.stringify([s.sync?.server || '', s.user?.id ?? null])
export const nutritionScope = id => sha256HexJs(new TextEncoder().encode(id))

// Account deletion also removes any retained image files and unsent offline requests for this
// profile. Ordinary sign-out keeps them inaccessible until the same account is opened again.
export async function removeNutritionFiles(identity, env = globalThis, { strict = false } = {}) {
  const scope = nutritionScope(identity)
  try {
    const s = env.localStorage
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i)
      if (k?.startsWith('on-outbox:' + scope + ':') || k?.startsWith('on-outbox-ids:' + scope + ':')) s.removeItem(k)
    }
    await removeDatabase('mixit-food-' + scope + '-files', env)
  } catch (error) { if (strict) throw error }
}

export async function removeDatabase(name, env = globalThis) {
  await new Promise((resolve, reject) => {
    const request = env.indexedDB.deleteDatabase(name)
    request.onsuccess = resolve
    request.onerror = request.onblocked = () => reject(Error('Could not clear the local database.'))
  })
}
