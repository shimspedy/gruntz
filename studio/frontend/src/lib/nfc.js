// NFC stickers, the device side (what a sticker says and does: lib/nfc-tags.js).
//
// Phone app: NfcTagsPlugin (ios/App/App/NfcTagsPlugin.swift with Core NFC, android/.../
// NfcTagsPlugin.java with the NfcAdapter's reader mode) writes a sticker. Reading needs nothing
// running: Android starts the app for one of our links (the NDEF_DISCOVERED filter in the
// manifest, delivered by the plugin's `open` event), iOS reads stickers in the background and
// the link comes back through @capacitor/app's appUrlOpen or getLaunchUrl.
// Web: Web NFC (NDEFReader), which only Chrome on Android has. It writes, and reads while the page
// is open and the site already has the NFC permission (asked when you first write a sticker).
// Anywhere else nfcSupport() answers false and the NFC rows stay away.
//
// Only NDEF stickers of our own: no card emulation, nothing that reads or copies a gym card.
import { MOBILE } from './mobile.js'
import { parseTagUrl, tagDebouncer } from './nfc-tags.js'
import { platformNow } from './platform-now.js'

// Kept inside an object: a Capacitor plugin proxy answers `then` with a native call that never
// settles, so a promise resolved with the bare proxy would hang (the Coach hang, #42).
let pluginP = null
const nfcPlugin = () => pluginP || (pluginP = (async () => {
  if (!MOBILE || !platformNow()) return null
  const { registerPlugin } = await import('@capacitor/core')
  return { p: registerPlugin('NfcTags') }
})().catch(() => null))

const webNfc = () => !MOBILE && typeof globalThis.NDEFReader === 'function' && globalThis.isSecureContext !== false

/** { supported, enabled }: whether this device can write a sticker at all, and NFC is on.
 *  `supported` cannot change while the app runs, so a positive answer is asked once. */
let supportP = null
export function nfcSupport() {
  if (!supportP) supportP = askSupport().then(r => { if (!r.supported) supportP = null; return r })
  return supportP
}
async function askSupport() {
  if (webNfc()) return { supported: true, enabled: true, web: true }
  try {
    const w = await nfcPlugin()
    if (!w) return { supported: false, enabled: false }
    const r = await w.p.isAvailable()
    return { supported: !!r?.supported, enabled: r?.enabled !== false }
  } catch {
    return { supported: false, enabled: false }
  }
}

/** Why a write did not happen, as the plugins and Web NFC report it. */
export const WRITE_ERRORS = ['cancelled', 'read-only', 'too-small', 'disabled', 'denied', 'unsupported', 'failed']
export const writeErrorCode = e => {
  if (WRITE_ERRORS.includes(e?.code)) return e.code
  // Web NFC's DOMExceptions, and a bare string from a plugin.
  const s = String(e?.name || e?.message || e || '')
  if (/cancel|abort/i.test(s)) return 'cancelled'
  if (/read.?only/i.test(s)) return 'read-only'
  if (/too.?small/i.test(s)) return 'too-small'
  if (/disabled/i.test(s)) return 'disabled'
  if (/NotAllowed|permission/i.test(s)) return 'denied'
  if (/unsupported|NotSupported/i.test(s)) return 'unsupported'
  return 'failed'
}

let webAbort = null

/**
 * Writes `url` as the sticker's one record. iOS shows its own sheet with `alert` and `done`;
 * Android and the web wait for the sticker with the page's own sheet up. Resolves when written,
 * rejects with an Error whose `code` is one of writeErrorCode's.
 */
export async function writeTag(url, { alert = '', done = '' } = {}) {
  const fail = e => { const err = new Error(String(e?.message || e)); err.code = writeErrorCode(e); throw err }
  if (webNfc()) {
    webAbort?.abort()
    webAbort = typeof AbortController === 'function' ? new AbortController() : null
    try {
      await new globalThis.NDEFReader().write({ records: [{ recordType: 'url', data: url }] }, webAbort ? { signal: webAbort.signal, overwrite: true } : { overwrite: true })
      return true
    } catch (e) { fail(e) } finally { webAbort = null }
  }
  const w = await nfcPlugin()
  if (!w) fail('unsupported')
  try {
    await w.p.write({ url, alert, done })
    return true
  } catch (e) { fail(e) }
}

/** Stops a write still waiting for its sticker (the sheet's Cancel). */
export async function cancelWrite() {
  if (webAbort) { webAbort.abort(); webAbort = null; return }
  try { const w = await nfcPlugin(); await w?.p.cancel?.() } catch { /* nothing waiting */ }
}

const urlOf = rec => {
  try {
    if (rec?.recordType !== 'url' && rec?.recordType !== 'absolute-url') return null
    return new TextDecoder().decode(rec.data)
  } catch { return null }
}

// Capacitor keeps returning the launch URL even after sign-out. Only the first signed-in
// shell can claim it. Keep no pending URL across accounts.
let launchClaimed = false

/** Calls `cb(url)` for sticker links until the signed-in shell unmounts. */
export function onTagLink(cb) {
  const handles = []
  let gone = false
  const keep = h => { if (gone) h?.remove?.(); else handles.push(h) }
  if (MOBILE) {
    const checkLaunch = !launchClaimed
    launchClaimed = true
    let received = false
    const fresh = tagDebouncer({ anyMs: 0 })
    const receive = event => {
      if (gone || !parseTagUrl(event?.url)) return
      // Widget links specify which session to start or finish. Only a bare legacy
      // start link is a sticker. Leave parameterized starts to widget-links.js.
      if (/^(?:gruntz|mixit|opengym):\/\/start\/?\?/i.test(event.url.trim())) return
      received = true
      if (fresh(event.url)) cb(event.url)
    }
    import('@capacitor/app').then(async ({ App }) => {
      if (gone) return
      keep(await App.addListener('appUrlOpen', receive))
      // Auth may have consumed the retained event before this shell mounted. A live tap
      // takes precedence over a late launch response, even after the debounce interval.
      if (!checkLaunch || gone || received) return
      const launch = await App.getLaunchUrl()
      if (!received) receive(launch)
    }).catch(() => {})
    nfcPlugin().then(w => {
      if (gone || !w || platformNow() !== 'android') return
      return Promise.resolve(w.p.addListener('open', receive)).then(keep)
    }).catch(() => {})
  } else if (webNfc()) {
    // Only with the permission already given: a scan() that would ask has to come from a tap.
    let ctrl = typeof AbortController === 'function' ? new AbortController() : null
    keep({ remove: () => ctrl?.abort() })
    Promise.resolve(globalThis.navigator?.permissions?.query?.({ name: 'nfc' })).then(st => {
      if (gone || st?.state !== 'granted') return
      const reader = new globalThis.NDEFReader()
      reader.addEventListener('reading', ev => {
        if (webAbort) return // a write is on: the sticker is being written, not read
        for (const rec of ev?.message?.records || []) { const u = urlOf(rec); if (u) { cb(u); break } }
      })
      return reader.scan(ctrl ? { signal: ctrl.signal } : undefined)
    }).catch(() => {})
  }
  return () => { gone = true; handles.splice(0).forEach(h => { try { h?.remove?.() } catch { /* gone already */ } }) }
}

export function _resetNfcForTests() { pluginP = null; webAbort = null; supportP = null; launchClaimed = false }
