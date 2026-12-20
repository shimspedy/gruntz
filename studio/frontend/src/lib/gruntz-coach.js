// This chunk is loaded only on a manual request. The service authenticates the current
// Gruntz member and owns the provider key, model, system prompt, schema and usage limits.
import { runPipeline } from '../../../api/coach/core/pipeline.js'
import { shareOf } from '../../../api/coach/core/categories.js'
import { callGruntzCoach } from './gruntz-auth.js'
import { hasGruntzPro, openGruntzPro } from './gruntz-pro.js'
import { currentCoachSession, gruntzCoachDisclosure, MAX_MESSAGE } from './gruntz-coach-session.js'
import { localPayload, localProposal, mintHandle } from './coach-local-job.js'
import { consentTarget, hasAiConsent } from './coach-consent.js'
import { todayForCoach } from './coach-context.js'
import { hasConsent } from './coach.js'
import { isOn } from './modules.js'
import { t } from './i18n.js'

const refuse = (code, status, message) => {
  throw Object.assign(new Error(message), { status, code, data: { code }, quiet: code === 'declined' })
}
const short = text => String(text || '').trim().slice(0, MAX_MESSAGE)
const errorClass = e => {
  if (e?.status === 402 || e?.code === 'entitlement_required') return 'entitlement_required'
  if (e?.status === 429 || e?.code === 'rate_limited') return 'quota'
  if (e?.status === 503 || e?.code === 'unavailable') return 'off'
  if (e?.status === 401) return 'auth'
  if (e?.status === 504 || e?.code === 'timeout') return 'timeout'
  if (e?.code === 'consent') return 'consent'
  return 'provider'
}

function checkAccess(session, getState) {
  const { S, user } = getState()
  if (!currentCoachSession(session, user)) refuse('declined', 401, t('Okay, nothing was sent.'))
  if (!isOn(S, 'coach')) refuse('off', 503, t('AI coaching is currently unavailable.'))
  if (!hasGruntzPro(session.uid)) refuse('entitlement_required', 402, t('AI coaching is currently unavailable.'))
  if (!hasConsent(S)) refuse('consent', 403, t('The Coach needs your go-ahead first.'))
  return S
}

async function options(S, kind, arg, pending, { vitalsForCoach, routinesForCoach }) {
  switch (kind) {
    case 'review': return { note: short(arg), vitals: await vitalsForCoach(S) }
    case 'create': return { intake: arg }
    case 'refine': {
      const plan = pending?.kind === 'create' ? pending : null
      return { refine: short(arg), previous: plan?.bundle || null, iteration: (plan?.iteration || 1) + 1 }
    }
    case 'debrief':
      if (!S.workouts?.length) refuse('noworkout', 400, t('There’s no workout to look at yet. Log one first.'))
      return { workoutId: arg || null }
    case 'ask': {
      const note = short(arg)
      const [vitals, routines] = await Promise.all([vitalsForCoach(S), routinesForCoach(S, note)])
      return { note, today: todayForCoach(S), vitals, routines }
    }
    case 'adapt': {
      const today = todayForCoach(S)
      if (!today) refuse('invalid', 400, t('There’s no workout running.'))
      return { today, focus: { entry: arg?.entry, reason: arg?.reason || 'other' }, note: short(arg?.text), activeId: S.active.id }
    }
    default: return refuse('off', 503, t('AI coaching is currently unavailable.'))
  }
}

// Recheck consent for the provider and each optional category before either attempt.
// A sign-out, reset, or withdrawal while the first call is in flight prevents repair.
async function deliver(session, getState, shared, request) {
  const target = consentTarget(gruntzCoachDisclosure(session), 'server')
  const allowed = await hasAiConsent(target)
  const now = shareOf(checkAccess(session, getState))
  if (!allowed || Object.keys(shared).some(key => shared[key] && !now[key])) {
    refuse('consent', 403, t('The Coach needs your go-ahead first.'))
  }
  // The repair prompt reads only the first 4000 characters (core/prompt.js).
  const repair = request.repair && {
    previous: request.repair.previous.slice(0, 4000),
    errors: request.repair.errors.slice(0, 80).map(error => String(error).slice(0, 1000)),
  }
  const { text } = await callGruntzCoach(session.uid, { ...request, repair, consent: true })
  return { code: 0, text }
}

async function run(session, job, S, opts, getState) {
  const { kind, id } = job
  const current = () => session.job === job && currentCoachSession(session, getState().user)
  try {
    const payload = localPayload(S, kind, opts, session.handle ||= mintHandle())
    const shared = shareOf(S)
    const adapter = { invokePayload: req => deliver(session, getState, shared, req) }
    const result = await runPipeline({ adapter, kind, payload })
    if (!current()) return
    if (result.ok && !result.nochange) session.pending = localProposal(S, job, opts, payload, result, session.pending)
    session.last = {
      id, kind, at: Date.now(), errorClass: result.errorClass || null,
      outcome: !result.ok ? 'failed' : result.nochange ? 'nochange' : 'ready',
      ...(result.nochange ? { reading: result.reading } : {}),
    }
  } catch (e) {
    if (!current()) return
    const cls = errorClass(e)
    session.last = { id, kind, at: Date.now(), outcome: 'failed', errorClass: cls }
    if (cls === 'entitlement_required') void openGruntzPro('AI Coach')
  } finally {
    if (current()) session.job = null
  }
}

export async function requestGruntzCoach(session, action, arg, helpers) {
  const { getState, ensureAiConsent } = helpers
  try {
    checkAccess(session, getState)
    await ensureAiConsent()
    const S = checkAccess(session, getState)
    const opts = await options(S, action, arg, session.pending, helpers)
    checkAccess(session, getState)
    if (session.job) refuse('busy', 409, t('The Coach is already thinking about your training.'))
    const kind = action === 'refine' ? 'create' : action
    const job = { id: 'gruntz-' + mintHandle(), kind, state: 'running', startedAt: Date.now() }
    session.awaited = job.id
    session.job = job
    void run(session, job, S, opts, getState)
    return { job }
  } catch (e) {
    if (e?.status === 402) void openGruntzPro('AI Coach')
    throw e
  }
}
