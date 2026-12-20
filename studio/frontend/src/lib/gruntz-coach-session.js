import { MOBILE } from './mobile.js'
import { DATA_CATEGORIES } from '../../../api/coach/core/categories.js'
import { waitingProposal } from '../../../api/coach/core/pending.js'

// Device profiles have no remote workout store. Only an explicit generation request can
// leave the device. Polling, proposal decisions and resets live in this signed-in session.
export const gruntzCoachUid = user => MOBILE && user?.gruntz && user.deviceLocal && user.id || null
export const GRUNTZ_COACH_CONFIG = Object.freeze({
  coach: Object.freeze({ enabled: true, provider: 'openai', providerLabel: 'OpenAI', web: false, community: false }),
})

let active = null
export function resetGruntzCoach() { active = null }
export function gruntzCoachSession(user) {
  const uid = gruntzCoachUid(user)
  if (!uid) return null
  if (active?.uid !== uid) {
    active = { uid, job: null, pending: null, last: null, awaited: null }
  }
  return active
}

export function currentCoachSession(session, user) {
  return session != null && session === active && session.uid === gruntzCoachUid(user)
}

export const MAX_MESSAGE = 1000

export function gruntzCoachDisclosure(session) {
  return {
    gruntzUid: session.uid, provider: 'openai', providerLabel: 'OpenAI',
    host: 'api.openai.com', categories: DATA_CATEGORIES, version: 1,
  }
}

export function gruntzCoachStatus(session) {
  if (session.pending?.expiresAt < Date.now()) session.pending = null
  const { job, pending, last } = session
  const lastError = !job && last?.outcome === 'failed' ? { errorClass: last.errorClass } : null
  return { job, pending, last, lastError, cap: null, maxMessageLen: MAX_MESSAGE }
}

export function resolveGruntzProposal(session, body) {
  const { pending } = session
  if (pending && (!body?.id || body.id === pending.id)) session.pending = waitingProposal(pending.prev)
  return { ok: true }
}
