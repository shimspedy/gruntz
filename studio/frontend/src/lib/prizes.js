// Keep previously earned rewards in backups and sync across versions.
const PRIZES = ['xmas-icon-2026', 'festive-flame']

/** The stored value made safe: the known ids, once each, in PRIZES order; null when none. */
export function cleanPrizes(v) {
  const have = new Set(Array.isArray(v) ? v : [])
  const out = PRIZES.filter(id => have.has(id))
  return out.length ? out : null
}

/** Two copies' prizes, for the sync merge: everything either one was given. */
export const mergePrizes = (a, b) => cleanPrizes([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) || undefined
