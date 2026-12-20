// The paper side of Gruntz: one page shell every printout shares (the weekly plan, one routine,
// one workout, the performance report), and the one way to send it to a printer or a PDF.
//
// What every printout gets from here:
//  - the Gruntz logo top left, the title, a line of facts, and who it is for and when;
//  - page numbers and Gruntz in the bottom margin (CSS @page margin boxes: Chrome, Android's
//    WebView, desktop Chrome/Edge; the iOS app draws the same line natively, PrintPlugin.swift).
//    Desktop Firefox (checked with 158) and Safari drop margin boxes, so there the line is left
//    out on purpose: nothing else changes, and their own "Headers and footers" print option (on
//    by default in Firefox) adds "Page 1 of 3". Our own running footer would have to be a fixed
//    element inside the page area (Firefox clips anything placed in the margin), sitting on the
//    last lines of each page, and page numbers would need our own pagination guessing where the
//    browser breaks pages. A wrong page number is worse than none;
//  - a white, ink-light page: thin rules, grey text, the lime accent only as a small mark;
//  - the page-break rules: anything marked .keep stays on one page, a heading is printed inside
//    the same .keep as the first block under it so it can never be left alone at a page bottom,
//    and long tables repeat their header row on the next page. All of it in plain block layout,
//    because WebKit (the iPhone's print path) does not split flex or grid containers cleanly.
//
// The `probe` option adds invisible marks at the top and bottom of every .keep block (and on
// headings), which scripts/pdf/check-pdf.py reads back out of a rendered PDF to prove no block
// was cut across a page. Never set in the app.
//
// Nothing here bundles a PDF library: the browser's print dialog or the phone's print sheet
// renders the PDF.
import { t, getLang, RTL_LANGS, dateLocale } from './i18n-core.js'
import { MOBILE, printHtml } from './mobile.js'

export const esc = str => String(str == null ? '' : str)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// A CSS string literal: for the page-number line in @page, which is CSS, not HTML.
const cssStr = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r]/g, ' ') + '"'

/**
 * Probe marks for the layout check. `m.s(id)` / `m.e(id)` open and close a block that must stay on
 * one page, `m.h(id)` marks a heading that belongs with block `id`. All empty strings unless
 * `probe` is on, so the app's printouts never carry them.
 */
export function probeMarks(probe) {
  if (!probe) return { s: () => '', e: () => '', h: () => '' }
  const mark = (k, id) => `<i class="probe">~${k}:${String(id).replace(/[^A-Za-z0-9_.-]/g, '_')}~</i>`
  return { s: id => mark('s', id), e: id => mark('e', id), h: id => mark('h', id) }
}

export const LOGO_SVG = '<img class="logo-mark" alt="" src="data:image/png;base64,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">'

// "Page {0} of {1}" in the reader's language, as the content of an @page margin box: the text
// around the two numbers comes from the translation, the numbers from CSS counters.
export function pageNumberContent() {
  const parts = t('Page {0} of {1}').split(/(\{0\}|\{1\})/)
  return parts.filter(p => p !== '').map(p => p === '{0}' ? 'counter(page)' : p === '{1}' ? 'counter(pages)' : cssStr(p)).join(' ')
}

// A day as people write it on paper, in the reader's language: "15 Oct 2026".
export function paperDate(iso) {
  if (!iso) return ''
  const d = new Date(iso + 'T12:00:00')
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

// The shared look. Sizes in pt so the page reads the same on A4 and Letter; colours are print
// colours (no dark mode on paper).
export const PRINT_CSS = `
  @page {
    size: auto;
    margin: 15mm 14mm 17mm;
    @bottom-left { content: "Gruntz"; font: 7.5pt/1 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #9aa0ad; }
    @bottom-right { font: 7.5pt/1 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #9aa0ad; }
  }
  :root {
    --ink: #15171c; --ink-2: #3b404b; --muted: #6b7180; --faint: #9aa0ad;
    --rule: #e3e6ec; --rule-soft: #eff1f5; --tint: #f6f7f9;
    --lime: #a3e635; --lime-ink: #4d7c0f; --lime-soft: #f1f9e1;
  }
  * { box-sizing: border-box; }
  html { color-scheme: light; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0; color: var(--ink); background: #fff;
    font: 9.5pt/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Noto Sans", Helvetica, Arial, sans-serif;
    font-variant-numeric: tabular-nums;
    -webkit-text-size-adjust: 100%;
  }
  .doc { max-width: 182mm; margin: 0 auto; }
  /* Screen preview only (a browser that shows the page before its print dialog): a sheet. */
  @media screen { body { background: #f2f3f6; padding: 24px 12px; } .doc { background: #fff; padding: 18mm 15mm; box-shadow: 0 1px 4px rgba(0,0,0,.08); } }

  .keep { break-inside: avoid; page-break-inside: avoid; }
  .probe { display: block; height: 0; overflow: visible; font: 2px/0 sans-serif; color: #fff; font-style: normal; }

  /* ---- masthead ---- */
  .mast { display: block; border-bottom: 1.5px solid var(--ink); padding-bottom: 9pt; margin-bottom: 14pt; }
  .mast-top { display: flex; align-items: center; justify-content: space-between; gap: 12pt; margin-bottom: 11pt; }
  .brand { display: flex; align-items: center; gap: .2em; font-weight: 700; font-size: 12pt; letter-spacing: -.036em; color: #12151b; white-space: nowrap; direction: ltr; unicode-bidi: isolate; }
  .brand .g { color: #a3e635; }
  .logo-mark { height: 1.07em; width: calc(1.07em * 352 / 249); flex: none; }
  .mast-meta { font-size: 8pt; color: var(--muted); text-align: end; line-height: 1.35; }
  .mast-meta b { color: var(--ink-2); font-weight: 600; }
  .kicker { font-size: 7.5pt; letter-spacing: .12em; text-transform: uppercase; color: var(--lime-ink); font-weight: 700; margin-bottom: 2pt; }
  h1 { font-size: 19pt; line-height: 1.15; letter-spacing: -.02em; margin: 0; font-weight: 700; overflow-wrap: anywhere; }
  .facts { color: var(--muted); font-size: 9pt; margin-top: 4pt; }
  .facts .dot { color: var(--faint); padding: 0 4pt; }

  /* ---- sections ---- */
  .sec-h { font-size: 7.5pt; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); font-weight: 700;
    margin: 16pt 0 6pt; padding-bottom: 3pt; border-bottom: 1px solid var(--rule); }
  .keep > .sec-h:first-child, .sec-h.first { margin-top: 4pt; }
  .muted { color: var(--muted); }
  .faint { color: var(--faint); }
  .small { font-size: 8pt; }
  .none { color: var(--faint); padding: 6pt 0; }

  /* ---- tables (repeat their header row when they continue on the next page) ---- */
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { text-align: start; font-size: 7pt; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); font-weight: 700; padding: 3pt 6pt 3pt 0; border-bottom: 1px solid var(--rule); }
  td { padding: 4pt 6pt 4pt 0; border-bottom: 1px solid var(--rule-soft); vertical-align: top; }
  td.num, th.num { text-align: end; padding-inline-end: 0; white-space: nowrap; }

  .end { margin-top: 18pt; padding-top: 7pt; border-top: 1px solid var(--rule); color: var(--faint); font-size: 7.5pt; text-align: center; }
  .end .credit { margin-top: 3pt; font-size: 7pt; }

  [dir="rtl"] .facts .dot { display: inline-block; }
`

/**
 * One printable page, complete and self-contained (inline styles, no fetches): the masthead
 * with logo, title and facts, then `body`, then a closing line.
 *  - `title`   the big heading, also the document title (a saved PDF's default file name)
 *  - `kicker`  small line above the title ("Performance report")
 *  - `facts`   short strings under the title, joined with dots
 *  - `owner`   who it is for (optional); `date` the day it was made (ISO, default today)
 *  - `credit`  a line printed under the closing line: the media licence's attribution when the
 *              page carries catalogue pictures (lib/print-pictures.js MEDIA_CREDIT)
 */
export function printShell({ title, kicker = '', facts = [], owner = '', date, body, css = '', credit = '' }) {
  const lang = getLang()
  const made = paperDate(date || new Date().toISOString().slice(0, 10))
  const meta = [owner ? `<b>${esc(owner)}</b>` : '', esc(made)].filter(Boolean).join('<br>')
  const factLine = facts.filter(Boolean).map(esc).join('<span class="dot">·</span>')
  return `<!doctype html><html lang="${esc(lang)}" dir="${RTL_LANGS.has(lang) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${PRINT_CSS}
  @page { @bottom-right { content: ${pageNumberContent()}; } }
${css}</style></head>
<body><div class="doc">
  <header class="mast keep">
    <div class="mast-top"><div class="brand">${LOGO_SVG}<span>Gruntz</span></div><div class="mast-meta">${meta}</div></div>
    ${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ''}
    <h1>${esc(title)}</h1>
    ${factLine ? `<div class="facts">${factLine}</div>` : ''}
  </header>
  ${body}
  <div class="end keep">${esc(t('Made with Gruntz'))}${credit ? `<div class="credit" lang="en" dir="ltr">${esc(credit)}</div>` : ''}</div>
</div></body></html>`
}

// Letter paper where people use it (the US, Canada, Mexico, the Philippines, parts of Latin
// America), A4 everywhere else: only a hint for the phone's print sheet, which lets you change it.
const LETTER = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'GT', 'CR', 'PA', 'DO', 'PR', 'SV', 'NI'])
export function paperFor(locale) {
  const region = String(locale || '').split(/[-_]/)[1]?.toUpperCase()
  return region && LETTER.has(region) ? 'letter' : 'a4'
}

/** What the phone's print sheet needs besides the page: the paper it starts on and the footer
 * the iOS plugin draws (lib/mobile.js printHtml). */
export function printOptions() {
  let locale = ''
  try { locale = navigator.language || '' } catch (e) { /* */ }
  return { paper: paperFor(locale), footer: { left: 'Gruntz', page: t('Page {0} of {1}') } }
}

// The web: a hidden iframe and the browser's own print dialog (→ Save as PDF), so we never
// navigate away or trip a popup blocker.
function printInFrame(html) {
  const ifr = document.createElement('iframe')
  ifr.setAttribute('aria-hidden', 'true')
  ifr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;'
  document.body.appendChild(ifr)
  const cleanup = () => { try { ifr.remove() } catch (e) { /* */ } }
  const run = () => {
    const w = ifr.contentWindow
    if (!w) { cleanup(); return }
    w.onafterprint = cleanup
    setTimeout(cleanup, 60000)   // safety net if afterprint never fires
    w.focus()
    try { w.print() } catch (e) { cleanup() }
  }
  const doc = ifr.contentWindow.document
  doc.open(); doc.write(html); doc.close()
  // Give the iframe a tick to lay out (and its fonts to load) before printing, and its pictures
  // (#817, data: URLs) their decode, a few seconds at most: one that does not decode prints blank.
  const pictures = () => Promise.race([
    Promise.all([...(doc.images || [])].map(img => (img.decode ? img.decode().catch(() => {}) : null))),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ])
  const go = () => pictures().then(() => setTimeout(run, 150))
  if (doc.readyState === 'complete') go()
  else ifr.onload = go
}

/**
 * Print `html` (a printShell page): the browser's print dialog on the web, the phone's print
 * sheet in the app (Android's WebView has no window.print()). `name` names the print job and the
 * suggested PDF file; Android refuses a job without one.
 */
export function printDocument(html, name) {
  if (MOBILE) return printHtml(html, name || 'Gruntz', printOptions()).catch(err => {
    // A dismissed sheet stays quiet. A phone with no print service at all (#991) says so: the
    // store comes in through a dynamic import, since plain Node tests load this file too.
    if (err?.code !== 'no-service') return
    import('../store/useUI.js').then(({ useUI }) => useUI.getState().toast(t('This phone has no print service. Turn one on in its settings and try again.'))).catch(() => {})
  })
  printInFrame(html)
  return Promise.resolve()
}
