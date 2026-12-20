
/* ----------------------------------------------------------- conversion --- */

const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0 }
// An effort rating out of someone else's export. A blank cell means "not rated" and has to
// stay absent rather than becoming 0 — and 0 itself means opposite things on the two scales:
// RIR 0 is a set taken to failure and worth keeping, while RPE has no 0 (the scale is 1–10),
// so an app writing 0 for "nothing here" must not be read as an effort. Ratings above the
// scale are capped rather than dropped — the set was still rated, just written oddly.
const effortNum = (raw, zeroMeansRated) => {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const n = parseFloat(s.replace(',', '.'))
  if (!isFinite(n) || n < 0 || (n === 0 && !zeroMeansRated)) return null
  return Math.min(10, Math.round(n * 100) / 100)
}
const LB_TO_KG = 0.45359237
// A converted weight is kept to the hundredth, which Weight decimals can show (#139): 45 lb is
// 20.41 kg, and a tenth would make it 20.4, which reads back as 44.97 lb. A weight typed into the
// app is never rounded at all, so an import shouldn't be the one place that drops precision.
export const roundWeight = w => Math.round(w * 100) / 100
// Hevy's CSV writes a line break inside a note as the two characters `\n`.
const hevyNote = s => s.replace(/\\r\\n|\\n/g, '\n')
// Past these a cell is broken, not a record (the heaviest lifts ever logged stay well under).
const MAX_KG = 2000, MAX_REPS = 1000, MAX_KM = 1000, MAX_BODY_KG = 650
const p2 = n => String(n).padStart(2, '0')
// Month names as the exporting app wrote them. Hevy and Strong localize the date on every
// row to the language the app was set to, so an English-only table silently dropped seven
// months of a French history: `févr.`/`août`/`déc.` never even matched, because the accent
// falls inside the first three letters, and `avr.`/`mai`/`juin`/`juil.` matched the shape
// but stood for nothing. Only janv./mars/sept./oct./nov. came through, by looking exactly
// like their English counterparts. Keys are lower-case and stripped of diacritics.
const MON = {
  // English
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  // French — juin/juil. differ only at the fourth letter, which is why the lookup below
  // tries the whole word and a 4-letter prefix before falling back to three.
  janv: 1, fevr: 2, mars: 3, avri: 4, avr: 4, mai: 5, juin: 6, juil: 7, aout: 8,
  sept: 9, octo: 10, nove: 11, dece: 12,
  // Spanish · Portuguese
  ene: 1, fev: 2, abr: 4, ago: 8, set: 9, out: 10, dic: 12,
  // German · Dutch — Dutch spells March "maart" and shortens it "mrt.", neither of which shares
  // a prefix with any other language's March, so both are keys of their own.
  mrz: 3, mei: 5, okt: 10, dez: 12, maart: 3, mrt: 3,
  // Italian
  gen: 1, mag: 5, giu: 6, lug: 7, ott: 10,
}

/** A month word in any of the languages above -> 1-12, or null. */
const monthOf = w => {
  const k = String(w || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return MON[k] || MON[k.slice(0, 4)] || MON[k.slice(0, 3)] || null
}

/** "2020-12-30 18:51:52" · "2024-03-07" · "2024/03/07" · "2024.03.07" · "22 Dec 2025, 08:00" · "21 août 2024, 18:00" · "07/03/2024" -> { d, t } */
export function parseWhen(s) {
  const v = String(s || '').trim()
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?)?/)
  if (m) return calendarDay(m[1], m[2], m[3], m[4], m[5], m[6], m[7])
  // \p{L} rather than [A-Za-z]: the month word carries an accent in most languages.
  m = v.match(/^(\d{1,2})\s+(\p{L}{3,})\.?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?)?/u)
  let mon = m && monthOf(m[2])
  if (mon) return calendarDay(m[3], mon, m[1], m[4], m[5], m[6], m[7])
  m = v.match(/^(\p{L}{3,})\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?)?/u)
  mon = m && monthOf(m[1])
  if (mon) return calendarDay(m[3], mon, m[2], m[4], m[5], m[6], m[7])
  // Day-first when ambiguous: FitNotes/Strong/Hevy all write unambiguous dates, so a
  // bare numeric one came through a spreadsheet, and those are usually European.
  m = v.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[, ]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?)?/)
  if (m) {
    const [, a, b, y] = m
    const day = +a > 12 ? a : +b > 12 ? b : a
    const mon = day === a ? b : a
    return calendarDay(y, mon, day, m[4], m[5], m[6], m[7])
  }
  return null
}
/** Whole calendar days from one "YYYY-MM-DD" to another (0 when either is unreadable). */
export const daysBetween = (a, b) => {
  const n = (Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000
  return isFinite(n) && n > 0 && n < 2 ? n : 0
}
// A date only counts when it is one: a real calendar day (no 31 February, no month 13), not
// before 1900 and not in the future. A day of slack covers a file written in a time zone
// ahead of this one. Anything else is a broken cell, and filed as a workout it would sit
// in the history as "Invalid Date" or a session from the year 9999.
function calendarDay(y, mo, d, h, mi, sec, ampm) {
  y = +y; mo = +mo; d = +d
  const at = new Date(Date.UTC(y, mo - 1, d))
  if (y < 1900 || at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null
  if (h !== undefined && (ampm ? (+h < 1 || +h > 12 || +mi > 59 || +sec > 59) : (+h > 23 || +mi > 59 || +sec > 59))) return null
  const now = new Date()
  if (at.getTime() > Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1)) return null
  return { d: `${y}-${p2(mo)}-${p2(d)}`, t: hm(h, mi, sec, ampm) }
}
const hm = (h, mi, sec, ampm) => {
  if (h === undefined) return null
  let hour = parseInt(h, 10) || 0
  if (ampm) {
    hour %= 12
    if (ampm.toLowerCase() === 'p') hour += 12
  }
  return hour * 3600000 + (parseInt(mi, 10) || 0) * 60000 + (parseInt(sec, 10) || 0) * 1000
}

/** "HH:MM:SS" · "MM:SS" · "90" -> minutes */
// "0:01:30" or "1:30" as seconds; 0 for anything that is not a clock time.
function clockSeconds(v) {
  const s = String(v ?? '').trim()
  if (!/^\d+(:\d{1,2}){1,2}$/.test(s)) return 0
  const p = s.split(':').map(x => parseInt(x, 10) || 0)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
}
function toMinutes(v) {
  const s = String(v ?? '').trim()
  if (!s) return 0
  if (s.includes(':')) {
    const p = s.split(':').map(x => parseInt(x, 10) || 0)
    const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
    return Math.round(sec / 60 * 10) / 10
  }
  const m = s.match(/(\d+)\s*h/i), mm = s.match(/(\d+)\s*m/i)      // Strong's "2h 38m"
  if (m || mm) return (m ? +m[1] * 60 : 0) + (mm ? +mm[1] : 0)
  return Math.round(num(s) * 10) / 10
}
// No prototype for the same reason as CATEGORY_BP: the key is a cell from the file.
const KM = Object.assign(Object.create(null), { m: 0.001, km: 1, cm: 0.00001, in: 0.0000254, ft: 0.0003048, yd: 0.0009144, mi: 1.609344 })
const toKm = (v, unit) => num(v) * (KM[String(unit || 'km').toLowerCase().trim()] ?? 1)

/* --------------------------------------------------------------- parse ---- */

/**
 * Read an export into workouts Gruntz understands, WITHOUT touching state — the caller
 * shows the summary for confirmation first. Nothing here throws on a bad row: a history
 * of several thousand sets will contain oddities, and losing the file over one of them
 * helps nobody. Bad rows are counted and reported instead.
 */
// Ids of what an import makes, from what it is rather than at random: the same file imported on
// two devices before they synced made every session and custom exercise twice (two random ids
// each), and the merge, which unites by id, kept both. The same session from the same app now has
// the same id wherever it is imported, and the merge keeps one. (cyrb53, 53 bits, base 36.)
export function importId(prefix, text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return prefix + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

export { num, effortNum, LB_TO_KG, hevyNote, MAX_KG, MAX_REPS, MAX_KM, MAX_BODY_KG, p2, clockSeconds, toMinutes, toKm }
