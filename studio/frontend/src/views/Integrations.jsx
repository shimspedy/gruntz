import { offlineBuild } from '../lib/build-caps.js'
import { useEffect, useRef, useState, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { api, appBase } from '../lib/api.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { fmtAgo } from '../lib/format.js'
import { platformNow } from '../lib/platform-now.js'
import { coachAvailable } from '../lib/coach.js'
import { healthStatus, loadHealth, onHealthChange, disableHealth, disableRead } from '../lib/health-sync.js'
import { directory, cardState, CARD, PILL, WORKS_WITH } from '../lib/integrations.js'
import { importFromApp, importFromHevy, confirmSheet, menuSheet } from '../sheets.jsx'
import { csvExportSheet } from '../components/CsvExportSheet.jsx'
import Icon from '../components/Icon.jsx'
import { Section, Row, Switch, Button } from '../components/ui.jsx'
import { isOn } from '../lib/modules.js'
import { useWebdavConfig, webdavSheet } from '../components/WebDavBackup.jsx'
import { calendarSheet } from '../components/CalendarFeed.jsx'
import { getCalendar } from '../lib/calendar-feed.js'

const sheet = render => useUI.getState().openSheet(render)
const nameOf = card => (card.translate ? t(card.name) : card.name)
const ACTION = { connect: 'Connect', manage: 'Manage', import: 'Import', export: 'Export', open: 'Open' }

/** The server's integrations for this profile, or null where there is no server to ask. */
export function useServerIntegrations(on) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const load = useCallback(() => {
    if (!on) return Promise.resolve(null)
    return api('/api/integrations').then(d => { setData(d && Array.isArray(d.connections) ? d : { providers: [], connections: [] }); setError(false); return d })
      .catch(() => { setError(true); return null })
  }, [on])
  useEffect(() => { load() }, [load])
  return { data, error, load, setData }
}

function useHealth() {
  const [h, setH] = useState(null)
  useEffect(() => {
    if (!MOBILE) return
    let gone = false
    Promise.all([healthStatus(), loadHealth()]).then(([s, f]) => { if (!gone) setH({ ...f, status: s?.status, platform: s?.platform }) }).catch(() => {})
    const off = onHealthChange(f => { if (!gone) setH(prev => ({ ...(prev || {}), ...f })) })
    return () => { gone = true; off() }
  }, [])
  return h
}

function Pill({ status }) {
  if (!status) return null
  return <span className={'intg-pill ' + status}>{t(PILL[status])}</span>
}

/* A sheet's header: the glyph and the name, with the state beside it on the same line rather than
   on a line of its own (Integrations pass, I4). The pill stays out of the h3, so a screen reader
   hears the heading as the name. */
function SheetHead({ icon, title, status }) {
  return <div className="intg-head">
    <h3 className="intg-h"><Icon name={icon} /><span>{title}</span></h3>
    <Pill status={status} />
  </div>
}

/* The sheets' quiet actions as one grouped list of rows with a bare glyph in the accent ink, the way
   the routine editor groups Copy / Share / Print (P4), instead of a tinted block and a text link. */
function ActRow({ icon, label, onClick, disabled }) {
  return <button type="button" className="lrow tap" onClick={onClick} disabled={disabled}>
    <Icon name={icon} className="intg-act-i" /><span className="lrow-m"><span className="lrow-t">{label}</span></span>
  </button>
}

/* The destructive action: last, in a group of its own, a red row (P4, P6). It still asks. */
function DangerRow({ label, onClick, disabled }) {
  return <div className="sect-b intg-end">
    <button type="button" className="lrow tap danger" onClick={onClick} disabled={disabled}>
      <Icon name="trash" className="intg-act-i" /><span className="lrow-m"><span className="lrow-t">{label}</span></span>
    </button>
  </div>
}

function Card({ card, onOpen, onAction }) {
  const { status, action } = card.state
  const name = nameOf(card)
  return <div className="lrow intg-card" data-card={card.id}>
    <button className="intg-open" onClick={onOpen} aria-label={status ? name + ', ' + t(PILL[status]) : name}>
      <span className="lrow-i" style={{ '--tint': card.tint }}><Icon name={card.icon} /></span>
      <span className="lrow-m">
        <span className="lrow-t">{name}</span>
        <span className="lrow-s">{t(card.desc)}</span>
        <Pill status={status} />
      </span>
    </button>
    {action && <button className={'btn xs intg-act' + (action === 'connect' ? ' tinted' : ' plain')} onClick={onAction}
      aria-label={t(ACTION[action]) + ': ' + name}>{t(ACTION[action])}</button>}
  </div>
}

export default function IntegrationsPage({ android = false, ios = false }) {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const coachLocal = useStore(s => s.coachLocal)
  const toast = useUI(s => s.toast)
  const fileRef = useRef(null)
  const offered = config?.integrations?.providers || []
  const server = useServerIntegrations(!!user && !DEMO && offered.length > 0)
  const health = useHealth()
  const platform = MOBILE ? (ios ? 'ios' : android ? 'android' : health?.platform || platformNow()) : null
  const S = useStore(s => s.S)
  const webdav = useWebdavConfig()
  const calendarFeed = !!config?.calendar_feed && !!user && !DEMO && isOn(S, 'integrations')
  // Load a member’s private subscription when the calendar integration is available.
  const [calendar, setCalendarState] = useState(null)
  useEffect(() => { if (calendarFeed) getCalendar().then(setCalendarState).catch(() => {}) }, [calendarFeed])
  const ctx = {
    offline: offlineBuild(), webdav, calendarFeed, calendar,
    mobile: MOBILE, platform, user, demo: DEMO, admin: !!user?.admin, health, server: server.data, offered,
    mod: id => isOn(S, id),
    coach: coachAvailable(config, user, { demo: DEMO }), coachMode: coachLocal?.mode === 'server' || coachLocal?.mode === 'byok' ? coachLocal.mode : null,
  }
  const dir = directory(ctx)

  // Back from Strava's sign-in (api/integrations/routes.js): ?intg=strava&connected=1 or &error=…
  const loc = useLocation()
  useEffect(() => {
    const q = new URLSearchParams(loc.search)
    if (q.get('intg') !== 'strava') return
    toast(q.get('connected') ? t('Strava connected. Your next workout goes up by itself.') : t(STRAVA_ERRORS[q.get('error')] || 'Strava could not be connected. Try again.'))
    server.load()
    nav(loc.pathname, { replace: true })
  }, [loc.search])
  const act = card => {
    const { action, status } = card.state
    switch (card.id) {
      case 'apple-health': case 'health-connect':
        if (status === 'device') return infoSheet(card, t('This one lives in the Gruntz phone app: Apple Health on iPhone, Health Connect on Android.'))
        return nav('/settings/' + card.id)
      case 'hevy': return importFromHevy()
      case 'files': return fileRef.current?.click()
      case 'csv': return csvExportSheet()
      case 'strava':
        if (status === 'server') return infoSheet(card, t('This connection is currently unavailable.'))
        if (action === 'open') return infoSheet(card, t('This connection is currently unavailable.'))
        if (action === 'connect') return startStrava(card)
        return stravaSheet((server.data?.connections || []).find(c => c.provider === 'strava'), { server, toast })
      case 'webdav': return webdavSheet()
      case 'calendar':
        if (status === 'server') return infoSheet(card, t('This connection is currently unavailable.'))
        return calendarSheet(setCalendarState)
      case 'coach': return nav('/coach')
      default:
    }
  }
  const open = card => {
    // The health stores and the webhooks have more to say than a card holds.
    if (card.state.status === 'device' || card.state.status === 'server') return act(card)
    if (card.id === 'strava' && card.state.action === 'manage') return act(card)
    if (card.id === 'webdav' && card.state.action === 'manage') return webdavSheet()
    if (card.id === 'calendar' && card.state.action === 'manage') return calendarSheet(setCalendarState)
    if (card.id === 'apple-health' || card.id === 'health-connect') {
      return detailSheet(card, { act: () => act(card), health, onDisconnect: healthOn(health) ? () => disconnectHealth(card, toast) : null, retry: () => nav('/settings/' + card.id) })
    }
    detailSheet(card, { act: () => act(card) })
  }

  return <>
    <p className="sect-f intg-intro">{t('Only what you switch on talks to anything. The rest stays out of your way.')}</p>
    {server.error && <Section><Row icon="warning" iconTint="var(--orange)" title={t('Could not reach your server')} subtitle={t('Tap to try again')} onClick={() => server.load()} /></Section>}
    {dir.map(cat => <div key={cat.id}>
      <Section title={t(cat.title)}>
        {cat.cards.map(card => <Card key={card.id} card={card} onOpen={() => open(card)} onAction={() => act(card)} />)}
      </Section>
      {cat.id === 'health' && <WorksWith platform={platform} nav={nav} />}
      {/* openRunning has no app yet (docs/dev/SISTER_APPS.md): said once, no fake Connect button. */}
    </div>)}
    <input ref={fileRef} type="file" accept=".csv,.xml,text/csv,text/xml" style={{ display: 'none' }}
      onChange={ev => { const f = ev.target.files[0]; if (f) importFromApp(f); ev.target.value = '' }} />
  </>
}

const healthOn = h => !!(h && (h.on || h.readHr || h.readWeight || h.readBody || h.readVitals || h.readSport))

function disconnectHealth(card, toast) {
  const where = card.name
  menuSheet({
    title: t('Disconnect {0}?', where),
    subtitle: t('Gruntz stops writing and reading. What it already wrote can stay there as your data, or go.'),
    items: [
      { icon: 'check', label: t('Stop, keep what it wrote'), onClick: () => offAll(false, toast) },
      { icon: 'trash', label: t('Stop and remove what it wrote'), danger: true, onClick: () => offAll(true, toast) },
    ],
  })
}
async function offAll(removeWritten, toast) {
  try {
    await disableHealth({ removeWritten })
    // Every read, not just the first two: body composition and vitals kept reading after a disconnect.
    for (const kind of ['hr', 'weight', 'body', 'vitals', 'sport']) await disableRead(kind)
  } catch { toast?.(t('Something went wrong')) }
}

/* ---------------- "works with" ---------------- */

function WorksWith({ platform, nav }) {
  const store = platform === 'ios' ? 'Apple Health' : platform === 'android' ? 'Health Connect' : null
  return <Section title={t('Works with')} footer={store
    ? t('No extra connection needed: they write to {0}, and Gruntz reads from there.', store)
    : t('No extra connection needed: they write to Apple Health or Health Connect, and the Gruntz phone app reads from there.')}>
    <div className="intg-chips">
      {WORKS_WITH.map(w => <button key={w.name} className="btn xs intg-chip" onClick={() => worksWithSheet(w, platform, nav)}>
        <Icon name={w.glyph} /><span translate="no">{w.name}</span>
      </button>)}
    </div>
  </Section>
}

const READS = {
  hr: 'Heart rate during your workouts',
  weight: 'Your weigh-ins',
  both: 'Heart rate during your workouts, and your weigh-ins',
}

function worksWithSheet(w, platform, nav) {
  const store = platform === 'ios' ? 'apple-health' : platform === 'android' ? 'health-connect' : null
  sheet(close => <>
    <SheetHead icon={w.glyph} title={w.name} />
    <p className="intg-lead">{t('{0} has no direct line to Gruntz, and it does not need one.', w.name)}</p>
    {/* Three facts, not three settings: plain rows, no tinted tile on each (Integrations pass, I6). */}
    <Section className="intg-facts">
      <Row title={t('How it gets here')}
        subtitle={t('{0} saves to Apple Health on iPhone or Health Connect on Android. Gruntz reads from there.', w.name)} />
      <Row title={t('What Gruntz reads')} subtitle={t(READS[w.reads])} />
      <Row title={t('What it does not do')} subtitle={t('Workouts logged in Gruntz go to the health store, not back into {0} itself.', w.name)} />
    </Section>
    {store
      ? <Button variant="primary" onClick={() => { close(); nav('/settings/' + store) }}>{t('Set up {0}', CARD[store].name)}</Button>
      : <p className="intg-note">{t('Install the Gruntz app on your phone to use this.')}</p>}
  </>)
}

/* ---------------- detail and info sheets ---------------- */

function infoSheet(card, message) {
  sheet(close => <>
    <SheetHead icon={card.icon} title={nameOf(card)} status={card.state.status} />
    <p className="intg-lead">{message}</p>
    <div className="intg-btns">
      <Button variant="plain" onClick={close}>{t('Done')}</Button>
    </div>
  </>)
}

function detailSheet(card, { act, health, onDisconnect, retry }) {
  const st = card.state
  sheet(close => {
    const go = f => () => { close(); f?.() }
    const trouble = st.status === 'attention'
    return <>
      <SheetHead icon={card.icon} title={nameOf(card)} status={st.status} />
      {/* What it does, as a short list with a check in the green ink: lines to read, not rows
          to tap, so no tinted tile on each (Integrations pass, I6). */}
      <Section title={t('What it does')}>
        <ul className="intg-does">
          {card.syncs.map(line => <li key={line}><Icon name="check" />{t(line)}</li>)}
        </ul>
      </Section>
      {health && <Section>
        <Row icon="clock" iconTint="var(--blue)" title={t('Last sync')} value={health.at ? fmtAgo(health.at) : t('Not yet')} />
        {trouble && <Row icon="warning" iconTint="var(--orange)" title={t('Permission withdrawn')} subtitle={t('Gruntz can no longer reach it.')}>
          <button className="btn xs tinted" onClick={go(retry)}>{t('Retry')}</button>
        </Row>}
      </Section>}
      {st.action && <Button variant="primary" onClick={go(act)}>{t(ACTION[st.action])}</Button>}
      {onDisconnect && <DangerRow label={t('Disconnect')} onClick={go(onDisconnect)} />}
    </>
  })
}

/* ---------------- training connections ---------------- */

const statusOf = c => (c.status === 'attention' ? 'attention' : c.paused ? 'off' : 'connected')
const errText = (e, fallback) => (e && e.message && !/^HTTP \d+$/.test(e.message) ? e.message : fallback)

/* ---------------- Strava (#478) ---------------- */

const STRAVA_ERRORS = {
  denied: 'Strava was not given access. Nothing was connected.',
  scope: 'Strava has to be allowed to upload activities. Connect again and leave that box ticked.',
  state: 'That sign-in took too long or came from somewhere else. Start again from here.',
  signin: 'Sign in to your server first, then connect Strava.',
  off: 'Strava is off on this server.',
}

// The sign-in is a trip to Strava and back to this server's address, so it starts from a browser
// that has the server's session. The phone apps upload through the same connection afterwards.
function startStrava(card) {
  if (MOBILE) return infoSheet(card, t('Sign in to Gruntz in a browser to connect Strava. Workouts logged on this phone will use that connection.'))
  window.location.assign(appBase().replace(/\/$/, '') + '/api/integrations/oauth/start?provider=strava')
}

function stravaSheet(conn, ctx) {
  if (!conn) return
  sheet(close => <StravaDetail close={close} conn={conn} {...ctx} />)
}

function StravaDetail({ close, conn: initial, server, toast }) {
  const [c, setC] = useState(initial)
  const [busy, setBusy] = useState(false)
  const call = async (path, body, after) => {
    setBusy(true)
    try {
      const r = await api(path, { method: 'POST', body: JSON.stringify({ id: c.id, ...body }) })
      if (r?.connection) setC(r.connection)
      after?.(r)
      server.load()
    } catch (e) { toast?.(errText(e, t('Something went wrong'))) }
    setBusy(false)
  }
  const trouble = c.status === 'attention'
  const disconnect = () => confirmSheet({
    title: t('Disconnect Strava?'),
    message: t('Your server forgets the sign-in and stops uploading. What is on Strava stays, and the Strava app keeps its access until you remove it on strava.com.'),
    confirmText: t('Disconnect'), danger: true,
    onConfirm: () => call('/api/integrations/disconnect', {}, () => { close(); toast?.(t('Strava disconnected')) }),
  })
  return <>
    <SheetHead icon="figureRun" title="Strava" status={statusOf(c)} />
    <p className="intg-lead" translate="no">{c.info?.athlete || c.label}</p>
    <Section footer={t('Cardio goes up as what it was: a run, a ride, a row. Strength as Weight Training, with every set in the description.')}>
      <Row icon="dumbbell" iconTint="var(--orange)" title={t('Strength workouts too')}>
        <Switch aria-label={t('Strength workouts too')} checked={c.info?.strength === 'on'} disabled={busy} onChange={v => call('/api/integrations/update', { strength: v })} />
      </Row>
      <Row icon="play" iconTint="var(--green)" title={t('Uploading')} subtitle={c.paused ? t('Paused. Nothing is sent until you switch it back on.') : null}>
        <Switch aria-label={t('Uploading')} checked={!c.paused} disabled={busy} onChange={v => call('/api/integrations/update', { paused: !v })} />
      </Row>
      <Row icon="clock" iconTint="var(--blue)" title={t('Last upload')} value={c.lastOk ? fmtAgo(c.lastOk) : t('Not yet')} />
      {c.lastError && <Row icon="warning" iconTint={trouble ? 'var(--orange)' : 'var(--grey)'} title={<span className="intg-line">{c.lastError.msg}</span>}
        subtitle={c.lastError.at ? fmtAgo(c.lastError.at) : null} />}
    </Section>
    <div className="sect-b intg-acts">
      <ActRow icon="bolt" label={t('Check the connection')} disabled={busy} onClick={() => call('/api/integrations/test', {}, r => toast?.(r?.ok ? t('Strava is listening') : t('Test failed: {0}', r?.msg || '')))} />
      {trouble && <ActRow icon="reset" label={t('Reconnect')} disabled={busy} onClick={() => startStrava({ icon: 'figureRun', name: 'Strava', state: {} })} />}
    </div>
    <DangerRow label={t('Disconnect')} disabled={busy} onClick={disconnect} />
  </>
}

// For the Settings search and tests: the card's state here, without drawing the page.
export { cardState }
