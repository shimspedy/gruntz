import { useEffect, useMemo, useState } from 'react'
import { host, requestNative } from './gruntz-host.js'
import { isoOf } from './format.js'
import { convertExact } from './units.js'

const native = Symbol('native history')
export const isGruntzWorkout = row => row?.[native] === true
const ownsCopy = uid => {
  try {
    if (!uid || host()?.uid !== uid || localStorage.getItem('gym_owner') !== uid) return false
    const writer = localStorage.getItem('gym_state_owner')
    return writer === null || writer === uid
  }
  catch { return false }
}

// The native Strong export uses the finish clock, to the second, as its Date.
// Prefer that imported, editable Studio copy. Other sessions on the same date
// (even with the same title) are real workouts, independent of mission XP.
const importKey = (at, name) => Math.floor(at / 1000) + '|' + name.trim().slice(0, 80)

export function historyWithGruntz(S, rows) {
  if (!Array.isArray(rows) || !rows.length) return S
  const imported = new Set()
  const seen = new Set()
  const added = []
  for (const w of S.workouts) {
    if (/^iw[a-z0-9]+$/.test(w.id) && Number.isFinite(w.start) && typeof w.name === 'string')
      imported.add(importKey(w.start, w.name))
    seen.add(w.id)
  }
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.at) || !Number.isFinite(new Date(row.at).getTime()) ||
        typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80 ||
        !Number.isSafeInteger(row.sets) || row.sets < 1 || !Number.isFinite(row.kg) || row.kg < 0) continue
    const id = 'gruntz:' + row.at
    if (seen.has(id) || imported.has(importKey(row.at, row.name))) continue
    seen.add(id)
    // No exercise entries or invented duration. sessionVolume uses vol for
    // summary-only workouts. These rows never enter a store or an editor.
    added.push({ [native]: true, id, d: isoOf(new Date(row.at)), start: row.at, end: row.at,
      name: row.name, sets: row.sets, vol: convertExact(row.kg, 'kg', S.unit), unit: S.unit })
  }
  if (!added.length) return S
  const workouts = [...S.workouts, ...added].sort((a, b) =>
    a.d === b.d ? (a.start || 0) - (b.start || 0) : a.d < b.d ? -1 : 1)
  return { ...S, workouts }
}

// A component-local projection for Home, Stats and History only. No copy survives
// unmount, refresh or an account change. Missing ownership leaves Studio intact.
export function useGruntzHistory(S, uid) {
  const [snapshot, setSnapshot] = useState(null)
  useEffect(() => {
    if (!uid || !host()) return
    let generation = 0
    function clear() { generation++; setSnapshot(null) }
    async function refresh() {
      clear()
      if (!ownsCopy(uid)) return
      const request = generation
      try {
        const result = await requestNative('history')
        if (request === generation && ownsCopy(uid)) setSnapshot({ uid, rows: result?.workouts })
      } catch { /* Native progress is also available through the Gruntz links. */ }
    }
    function changed(event) {
      if (!event.key || event.key === 'gym_owner' || event.key === 'gym_state_owner') refresh()
    }
    window.addEventListener('gruntz-refresh', refresh)
    window.addEventListener('gruntz-host', refresh)
    window.addEventListener('storage', changed)
    window.addEventListener('pagehide', clear)
    refresh()
    return () => {
      generation++
      window.removeEventListener('gruntz-refresh', refresh)
      window.removeEventListener('gruntz-host', refresh)
      window.removeEventListener('storage', changed)
      window.removeEventListener('pagehide', clear)
    }
  }, [uid])
  const rows = snapshot?.uid === uid && ownsCopy(uid) ? snapshot?.rows : null
  return useMemo(() => historyWithGruntz(S, rows), [S, rows])
}
