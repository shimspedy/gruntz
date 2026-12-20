// Shared, credentials-free parts of running a Coach job on this device.
import * as payloadLib from '../../../api/coach/core/payload.js'
import { waitingProposal } from '../../../api/coach/core/pending.js'
import { planHash } from './coach.js'
import { getLang } from './i18n.js'

const PENDING_DAYS = 14
export const HANDLE_LENGTH = 16

export function mintHandle() {
  const bytes = new Uint8Array(12)
  ;(globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(bytes) : bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256) })
  let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, HANDLE_LENGTH)
}

export function localPayload(S, kind, opts, handle, useWeb = false) {
  return payloadLib.build(S, {
    handle, kind, intake: opts.intake, note: opts.note, refine: opts.refine, previous: opts.previous, workoutId: opts.workoutId, today: opts.today, focus: opts.focus,
    vitals: opts.vitals || null, web: useWeb, routines: opts.routines || null,
    lang: getLang()   // what the app shows, which a profile that never picked a language does not store (#303)
  })
}

export function localProposal(S, job, opts, payload, attempt, previous) {
  const { kind } = job
  // A question whose answer is a plan or a change-set (core/ask-actions.js) waits as that kind.
  const as = attempt.kind || kind
  return {
    id: job.id, kind: as, createdAt: Date.now(), expiresAt: Date.now() + PENDING_DAYS * 86400000,
    planHash: planHash(S), iteration: opts.iteration || 1,
    ...(kind === 'debrief' ? { workout: workoutMetaOf(S, opts.workoutId) } : {}),
    ...(as === 'ask' || as === 'adapt' ? { prev: waitingProposal(previous) } : {}),
    ...(as !== kind ? { from: kind } : {}),
    ...(kind === 'adapt' ? { activeId: opts.activeId || null, focus: payload.focus } : {}),
    ...attempt.result
  }
}

// The session a debrief is about, in the shape the card reads. The core builds it for the
// server; the fallback covers a core that predates it.
function workoutMetaOf(S, workoutId) {
  if (typeof payloadLib.workoutMeta === 'function') return payloadLib.workoutMeta(S, workoutId)
  const all = (S.workouts || []).filter(w => w && w.d)
  const w = all.find(x => x.id === workoutId) || all[all.length - 1]
  return w ? { id: w.id, d: w.d, name: w.name || null } : null
}
