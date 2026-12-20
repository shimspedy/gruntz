// The whole plan catalogue ships on the device. A question carries only a few matches.
// An optional operator-configured community index is cached for a day.
import { builtinIndex, normalizeIndex, searchRoutines, asksForBodyweight, compactEntry, entryToBundle, DEFAULT_INDEX_URL } from '../../../api/coach/core/routine-library.js'
import { LIB_BY_ID } from '../../../api/coach/core/library.js'
import { validatePlan } from '../../../api/coach/core/validate.js'
import { libraryQuestion } from './coach-plan-choice.js'
import { activeProfile, exAvailable } from './equipment.js'
import { nativeFetch } from './capacitor-fetch.js'
import { useStore } from '../store/useStore.js'

const CACHE = 'og_routines_index_v1'
const TTL_MS = 24 * 3600000
let memo = null

/** The index address in force: the server's, '' or 'off' for none, else the default. */
export function indexUrl(config = useStore.getState().config) {
  const set = config?.coach?.routinesUrl
  if (set === 'off' || set === '') return null
  return typeof set === 'string' && /^https:\/\//.test(set) ? set : DEFAULT_INDEX_URL
}

const store = () => { try { return globalThis.localStorage || null } catch { return null } }

/** The community entries (normalised), [] when there is no index or it cannot be read. */
export async function communityEntries({ url = indexUrl(), fetchImpl = nativeFetch, now = Date.now() } = {}) {
  if (!url) return []
  if (memo && memo.url === url && now - memo.at < TTL_MS) return memo.entries
  try {
    const c = JSON.parse(store()?.getItem(CACHE) || 'null')
    if (c && c.url === url && now - c.at < TTL_MS && Array.isArray(c.raw?.routines)) {
      memo = { url, at: c.at, entries: normalizeIndex(c.raw).entries }
      return memo.entries
    }
  } catch { /* no cache */ }
  try {
    const res = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(String(res.status))
    const raw = JSON.parse(await res.text())
    const { entries } = normalizeIndex(raw)
    memo = { url, at: now, entries }
    try { store()?.setItem(CACHE, JSON.stringify({ url, at: now, raw })) } catch { /* full */ }
    return entries
  } catch {
    // No index there (yet), offline, or not one: the built-in plans are the library then. Asked
    // again in an hour rather than on every question.
    memo = { url, at: now - TTL_MS + 3600000, entries: [] }
    return []
  }
}

export const allEntries = async opts => {
  const bundled = builtinIndex()
  const known = new Set(bundled.map(plan => plan.id))
  return [...bundled, ...(await communityEntries(opts)).filter(plan => !known.has(plan.id))]
}

const normalize = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/×/g, 'x').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const numbers = {one:1, two:2, three:3, four:4, five:5, six:6, seven:7}
const goals = {
  strength: /\b(strength|stronger|powerlifting|5x5)\b/,
  muscle: /\b(muscle|hypertrophy|bulking|mass)\b/,
  fatloss: /\b(fat loss|weight loss|lose (?:weight|fat)|burn fat|fatloss)\b/,
  endurance: /\b(endurance|cardio|stamina)\b/,
  general: /\bgeneral fitness\b/,
}
const gearName = value => normalize(value).replace(/^(?:resistance )?bands?$/, 'band').replace(/bells$/, 'bell')

function preferences(text, profile) {
  // The Coach shortcut asks for a fit to the saved schedule. Avoid letting the
  // boilerplate ("ready-made plan", "offer it for me") affect keyword ranking.
  const useProfile = text === libraryQuestion()
  const q = useProfile ? '' : normalize(text).replace(/\b(one|two|three|four|five|six|seven)\b/g, word => numbers[word])
  const frequency = q.match(/\b([1-7])\s*(?:days?|(?:x|times?)\s*(?:(?:a|per|each) )?(?:week|weekly|wk))\b/)
  const days = frequency ? Number(frequency[1]) : useProfile && profile.daysPerWeek
  const time = q.match(/\b(?:(under|less than) )?(\d{1,3})\s*(mins?|minutes?|m|hours?|hrs?)\b/)
  const minutes = time ? Number(time[2]) * (time[3].startsWith('h') ? 60 : 1) : useProfile && profile.sessionMin
  const goal = Object.keys(goals).find(g => goals[g].test(q))
  const level = q.match(/\b(beginner|intermediate|advanced)s?\b/)?.[1] ||
    (/\b(new to lifting|newbie|novice)\b/.test(q) ? 'beginner' : null)
  const equipment = Array.isArray(profile.equipment) ? profile.equipment.map(gearName) : []
  const requested = new Set(), excluded = new Set()
  for (const match of q.matchAll(/\b(?:(no|without) )?(dumbbells?|kettlebells?|barbells?|(?:resistance )?bands?|cables?)\b/g)) {
    const key = gearName(match[2]).replace(/^cables$/, 'cable')
    if (match[1]) excluded.add(key)
    else requested.add(key)
  }
  const only = requested.size && /\b(only|just|all i have|all i own)\b/.test(q)
  const bodyweightProfile = equipment.length && equipment.every(k => k === 'body weight' || k === 'bodyweight')
  const bare = !requested.size && !/\bpull ?up bar\b/.test(q) &&
    (bodyweightProfile || /\b(no equipment|without equipment|body ?weight|no gear)\b/.test(q))
  const noBench = /\b(no|without) (?:a )?bench\b/.test(q)
  function fits(p) {
    const keys = p.equipmentKeys || []
    if (bare && (keys.length || p.equipment.length)) return false
    if (noBench && keys.some(k => k.endsWith('bench'))) return false
    if (days && p.days !== days) return false
    if (minutes && (!p.duration || p.duration > minutes || time?.[1] && p.duration === minutes)) return false
    if (only && !p.equipment.length) return false
    return p.equipment.every(k => !excluded.has(k) && (!only || requested.has(k)) &&
      (!equipment.length || equipment.includes(k)))
  }
  const experience = {new:'beginner', returning:'beginner', regular:'intermediate'}[profile.experience]
  function score(p) {
    let total = 0
    if (p.goal && p.goal === (goal || profile.goal)) total += goal ? 14 : 5
    if (p.level === (level || profile.level || experience)) total += level ? 10 : 3
    if (!days && p.days && p.days === profile.daysPerWeek) total += 6
    if (p.duration && p.duration <= (minutes || profile.sessionMin)) total += time ? 8 * p.duration / minutes : 4
    if (requested.size && p.equipment.some(k => requested.has(k))) total += 15
    if (requested.size && p.equipment.length && p.equipment.every(k => requested.has(k))) total += 5
    return total
  }
  // The shared search treats "at home" as bodyweight. Keep explicit gear in
  // "at home with dumbbells" instead of losing the entire dumbbell catalogue.
  const words = requested.size && asksForBodyweight(text) ? q.replace(/\b(at home|home workout|body ?weight)\b/g, '') : text
  return { fits, score, words: useProfile ? '' : words }
}

/** Rank on the device, keeping the shared word search as the tie-breaker. */
export async function routineHits(S, text, opts) {
  const entries = await allEntries(opts)
  const profile = S?.coach?.profile || {}
  const { fits, score, words } = preferences(text, profile)
  // A named plan can contain words like "at home" or "4-week" and still
  // need equipment. Keep it discoverable independently of inference.
  const query = normalize(text).replace(/^(?:can you |please )?(?:show me |find (?:me )?|add |start |import )?/, '')
  const named = entries.filter(p => {
    const title = normalize(p.title)
    return query === title || query === 'the ' + title || p.id === text
  })
  const ranked = searchRoutines(entries.filter(fits), {text:words, limit:entries.length})
    .map((p, i) => ({p, relevance:score(p) + 3 / (i + 1)}))
    .sort((a,b) => b.relevance - a.relevance)
  const selected = [...named]
  const active = activeProfile(S || {})
  for (const {p} of ranked) {
    if (selected.length >= 6) break
    if (named.includes(p)) continue
    if (active && p.sessions.some(day => day.exercises.some(ex => !exAvailable(S, LIB_BY_ID.get(ex.id))))) continue
    selected.push(p)
  }
  return selected.slice(0,6).map(compactEntry)
}

/** One entry as a plan bundle the plan import screen takes, or null. */
export async function importBundle(id, opts) {
  const packaged = builtinIndex().find(x => x.id === id)
  if (packaged?.source === 'gruntz') return {...entryToBundle(packaged), gruntzCatalogPlanId:packaged.id}
  const e = packaged || (await communityEntries(opts)).find(x => x.id === id)
  if (!e) return null
  const v = validatePlan(entryToBundle(e), {})
  return v.ok ? { ...v.bundle, name: e.title, from: e.author, ...(packaged ? {gruntzCatalogPlanId: packaged.id} : {}) } : null
}

export function _resetLibrary() { memo = null }
