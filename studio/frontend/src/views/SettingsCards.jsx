import { GruntzSettings } from '../components/GruntzTools.jsx'
import { useEffect, useRef, useState, forwardRef, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, DEF } from '../store/useStore.js'
import { readWatchPrefs, writeWatchPrefs } from '../lib/watch-settings.js'
import { healthStatus, loadHealth, enableHealth, disableHealth, openHealthConnect, onHealthChange, enableRead, disableRead, allowBirthDate } from '../lib/health-sync.js'
import { phoneSessionSupported } from '../lib/phone-workout.js'
import { copyText } from '../lib/clipboard.js'
import { useUI } from '../store/useUI.js'
import { activeGym, gymLabel, switchGym } from '../lib/gym-inventory.js'
import { ACCENTS, ACCENT_NAMES, localTZ, fmtPlate } from '../lib/format.js'
import { inventoryFor, ownsPlates } from '../lib/plates.js'
import { BAR_TYPES, ownBarDefault } from '../lib/bar.js'
import { dumbbellsOf, ownsNoDumbbells } from '../lib/dumbbells.js'
import { benchKindOf, withBench, profileEquipment, ACC_V } from '../lib/equipment.js'
import { unlock, chime } from '../lib/sound.js'
import { REST_SOUND_IDS } from '../lib/rest-sounds.js'
import { setSlot, slotChoice, toneFor, kindChoice, setKindSound, soundsOf, REST_KINDS } from '../lib/user-sounds.js'
import OwnSounds from '../components/OwnSounds.jsx'
import { PinnedBadges } from '../components/Streak.jsx'
import { CheckinReminderRow } from '../components/CheckinReminder.jsx'
import { bandsSheet } from '../components/Bands.jsx'
import { bandsOf } from '../lib/bands.js'
import { api } from '../lib/api.js'
import { pushSupported, enablePush, disablePush, sendTestPush, syncPushSubscription } from '../lib/push.js'
import { t, tn } from '../lib/i18n.js'
import { said } from '../lib/a11y-name.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE, syncReminder } from '../lib/mobile.js'
import { NUDGE_COPY, NUDGE_TONES, toneOf } from '../lib/nudge.js'
import { mediaStore } from '../lib/media-store.js'
import { syncMedia } from '../lib/media-sync.js'
import { getMediaStatus, subscribeMediaStatus, pendingRefCount, localOnlyRefCount } from '../lib/media-owed.js'
import { fmtMB, MB } from '../lib/media-limits.js'
import { setRestAccent } from '../lib/rest-alert.js'
import { CUSTOM, accentKey, adjustedIn, applyAccent, cleanHex, inkOn, isGrey } from '../lib/accent.js'
import { confirmSheet, equipmentProfileSheet, plateInventorySheet, dumbbellInventorySheet, barDefaultsSheet, menuSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { MACHINE_EQ, machinesSummary } from '../lib/machine-kinds.js'
import { Section, Row, SelectRow, Switch, Segmented, Button, SearchField } from '../components/ui.jsx'
import { PAGES, ROOT_GROUPS, onRoot, searchSettings } from './settings-pages.js'
import { isOn } from '../lib/modules.js'
import { AvatarFace } from '../components/Avatar.jsx'
let lastQuery = { q: '', key: null }

function SettingsRoot({ ctx, preview, open, user, sync, home, go, entryKey }) {
  // The router's key for this history entry, taken once. From the router rather than
  // window.history: drawn under an edge swipe back the page is the entry before the current one.
  const [key] = useState(() => (entryKey && entryKey !== 'default' && entryKey !== 'back-preview' ? entryKey : window.history.state?.key || null))
  const [q, setQ] = useState(() => (key && lastQuery.key === key ? lastQuery.q : ''))
  const set = v => { lastQuery = { q: v, key }; setQ(v) }
  const hits = q.trim() ? searchSettings(q, ctx) : null
  // The account card: who this is, and the one line that matters about it.
  const accountStatus = sync?.status === 'local' ? 'Saved on this device'
    : sync?.status && sync.status !== 'ok' ? t('Sync needs a look') : t('Account and security')
  const cloudStatus = !ctx.cloudSyncEnabled ? 'Cloud sync off'
    : sync?.status === 'local' ? 'Cloud sync paused' : sync?.status === 'ok' ? 'Cloud sync on' : accountStatus
  const acct = { title: user?.name || t('Account'), sub: ctx.gruntzCloud ? cloudStatus : accountStatus }
  // The face: one's own picture (components/Avatar.jsx), else the name's first letter, else the icon.
  const faceName = user && !DEMO ? (String(user.name || '').trim() || '?') : null
  const nav = useNavigate()
  return <div className="narrow">
    <div className="sp-nav">
      <button className="sp-back" data-back="/home" onClick={home} aria-label={t('Home')}><Icon name="chevronLeft" /><span>{t('Home')}</span></button>
    </div>
    <h1 className="sp-root-title">{t('Settings')}</h1>
    <div className="sp-search">
      <SearchField value={q} onChange={e => set(e.target.value)} onClear={() => set('')}
        placeholder={t('Search…')} aria-label={t('Search settings')} inputMode="search" enterKeyHint="search" autoComplete="off" />
    </div>
    {hits ? (hits.length ? <Section title={tn('{0} result', '{0} results', hits.length)}>
      {hits.slice(0, 40).map(h => (
        <Row key={h.page + ':' + h.title} icon={h.icon} iconTint={h.tint} title={h.label} subtitle={h.trail} accessory="chevron" onClick={() => go(h)} />
      ))}
    </Section> : <div className="sp-empty">{t('No setting matches “{0}”.', q.trim())}</div>) : <>
      <Section>
        <button className="lrow tap sp-acct" data-tour="settings-account" onClick={() => open('account')}>
          <AvatarFace name={faceName} />
          <span className="lrow-m"><span className="lrow-t">{acct.title}</span><span className="lrow-s">{acct.sub}</span></span>
          {/* Badges pinned to the profile (lib/levels.js), from Stats → Week streak → Level. */}
          {ctx.mod('motivation') && <PinnedBadges />}
          <Icon name="chevronRight" className="lrow-c" />
        </button>
      </Section>
      {/* One Settings for both modes: Nutrition's goals, meals, reminders and food data. */}
      <Section>
        <Row icon="apple" iconTint="var(--green)" title={t('Nutrition')} subtitle={t('Goals, meals, reminders and food data')}
          accessory="chevron" onClick={() => nav('/nutrition/settings')} className="sp-root-row" />
      </Section>
      <GruntzSettings />
      {ROOT_GROUPS.map(g => ({ ...g, ids: g.ids.filter(id => onRoot(id, ctx)) })).filter(g => g.ids.length).map(g => (
        <Section key={g.ids[0]} title={g.title && t(g.title)}>
          {g.ids.map(id => <Row key={id} icon={PAGES[id].icon} iconTint={PAGES[id].tint} title={t(PAGES[id].title)}
            value={preview[id]?.() || null} accessory="chevron" onClick={() => open(id)} className="sp-root-row" tour={'settings-' + id} />)}
        </Section>
      ))}
      <div className="dim small sp-version">Gruntz v{__APP_VERSION__}</div>
    </>}
  </div>
}

// The whole point is that the two scales are one judgement counted from opposite ends, and a
// paragraph is a bad way to say that — the conversion table shows it in one look. Reading down
// a column is the answer to "what do I put here", so the numbers get their own aligned columns.
const EFFORT_ROWS = [
  ['0', '10', 'Nothing left, went to failure'],
  ['1', '9', 'One more rep in the tank'],
  ['2', '8', 'Two more reps'],
  ['3', '7', 'Three more reps'],
  ['4+', '≤6', 'Easy, warm-up territory'],
]
// RIR 2 / RPE 8: the row a working set usually lands on — the anchor the others are read
// against. Not where the stepper starts; + walks up from the bottom of the scale.
const EFFORT_TYPICAL = 2


// Download progress sheet — receives a ref callback that exposes a (received, total) setter.
// Uses forwardRef so the caller can push byte counts in without re-rendering the whole Settings tree.
const DownloadProgress = forwardRef(function DownloadProgress(_, ref) {
  const [pct, setPct] = useState(0)
  const [text, setText] = useState(t('Starting download…'))
  // Expose a setter the caller can invoke directly
  if (ref) ref(function update(received, total) {
    if (total > 0) {
      const p = Math.min(100, Math.round((received / total) * 100))
      setPct(p)
      setText(t('{0} %', p))
    } else {
      setText(t('{0} MB', (received / 1_000_000).toFixed(1)))
    }
  })
  return (
    <div style={{ textAlign: 'center', padding: '8px 0' }}>
      <h3>{t('Downloading update…')}</h3>
      <div style={{ margin: '16px 0', height: 6, borderRadius: 3, background: 'var(--fill-3)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: pct + '%', background: 'var(--acc)', borderRadius: 3, transition: 'width .2s' }} />
      </div>
      <div className="muted small">{text}</div>
    </div>
  )
})

// Settings → Sound (#306): every end-of-rest sound, each played as it is picked so you hear it
// before the next rest does. The sheet stays open for the next one; Done closes it. Stored as
// S.restSound, with S.classicChime kept for an app from before (lib/rest-sounds.js restSoundOf).
const REST_SOUND_LABEL = { chime: 'Chime (louder)', classic: 'Classic beeps', bell: 'Bell', beep: 'Beep-beep', whistle: 'Whistle', soft: 'Soft' }
const REST_SOUND_HINT = {
  classic: 'The quieter three-beep sound from before 1.3.9, instead of the louder chime.',
  bell: 'Ding-dong. Rest is over, class is in.',
  beep: 'Your sports watch, calling you back.',
  whistle: 'Coach wants you back on the bar.',
  soft: 'Gentle, for headphones or a quiet room.',
}
export function pickRestSound(id, slot = 'rest') {
  unlock(true)
  useStore.getState().update(s => { setSlot(s, slot, id) })
  chime(true, id)
}
// Two slots (v1.4.5): the end of a rest, and the end of a timed hold, which follows the rest until
// it is given a sound of its own. Each can be a built-in sound or one of your own (components/
// OwnSounds.jsx, lib/user-sounds.js).
export function RestSoundSheet({ close }) {
  const S = useStore(s => s.S)
  const [slot, setSlotShown] = useState('rest')
  const cur = slotChoice(S, slot)
  const holdOwn = slot === 'hold' && S.holdSound != null && S.holdSound !== ''
  return <>
    <h3>{t('Sound')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Tap one to hear it.')}</div>
    <div style={{ marginBottom: 12 }}>
      <Segmented value={slot} onChange={setSlotShown}
        options={[{ value: 'rest', label: t('End of a rest') }, { value: 'hold', label: t('End of a hold') }]} />
    </div>
    <Section>
      {slot === 'hold' && <Row icon={!holdOwn ? 'speaker' : 'play'} iconTint="var(--pink)" title={t('Same as the rest')}
        accessory={!holdOwn ? 'check' : 'none'} onClick={() => { useStore.getState().update(s => { delete s.holdSound }); unlock(true); chime(true, toneFor(useStore.getState().S, 'rest')) }} />}
      {REST_SOUND_IDS.map(id => { const on = id === cur && (slot === 'rest' || holdOwn); return <Row key={id} icon={on ? 'speaker' : 'play'} iconTint="var(--pink)" title={t(REST_SOUND_LABEL[id])}
        subtitle={REST_SOUND_HINT[id] ? t(REST_SOUND_HINT[id]) : null} accessory={on ? 'check' : 'none'}
        onClick={() => pickRestSound(id, slot)} /> })}
    </Section>
    <OwnSounds slot={slot} />
    {slot === 'rest' && <RestKindSounds S={S} />}
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={close}>{t('Done')}</Button>
  </>
}
const restSoundSheet = () => useUI.getState().openSheet(close => <RestSoundSheet close={close} />)

// A sound for each kind of rest (#165, idea by @kurktchiev): the end of a rest says what comes
// next without a look. Each kind follows the rest's sound until it is given one of its own
// (lib/user-sounds.js kindChoice, S.restSoundByKind).
const REST_KIND_COPY = {
  warmup: ['After a warm-up set', 'The ramp is still going.'],
  work: ['Between working sets', 'Same exercise, next set.'],
  superset: ['Between superset rounds', 'Back to the top of the superset.'],
  exercise: ['Before the next exercise', 'Time to move on.'],
}
const soundName = (S, id) => {
  if (typeof id === 'string' && id.startsWith('u:')) return soundsOf(S).find(e => 'u:' + e.id === id)?.name || t('Sound')
  return t(REST_SOUND_LABEL[id] || 'Chime (louder)')
}
const playChoice = (S, id) => {
  unlock(true)
  const own = typeof id === 'string' && id.startsWith('u:') ? soundsOf(S).find(e => 'u:' + e.id === id) : null
  chime(true, own ? 'u:' + own.m.hash : id)
}
function RestKindSounds({ S }) {
  return <Section title={t('A sound for each kind of rest')}
    footer={t('Know from your pocket whether to stay put, go back to the top of the superset or move on.')}>
    {REST_KINDS.map(k => {
      const own = kindChoice(S, k)
      return <Row key={k} icon="bell" iconTint="var(--pink)" title={t(REST_KIND_COPY[k][0])}
        subtitle={own ? t(REST_KIND_COPY[k][1]) : t('Same as the rest ({0})', soundName(S, slotChoice(S, 'rest')))}
        value={own ? soundName(S, own) : null} accessory="chevron" onClick={() => restKindSheet(k)} />
    })}
  </Section>
}
export function RestKindSheet({ kind, close }) {
  const S = useStore(s => s.S)
  const own = kindChoice(S, kind)
  const rest = slotChoice(S, 'rest')
  const set = v => { useStore.getState().update(s => { setKindSound(s, kind, v) }); playChoice(useStore.getState().S, v == null ? rest : v) }
  return <>
    <h3>{t(REST_KIND_COPY[kind][0])}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Tap one to hear it.')}</div>
    <Section>
      <Row icon={own ? 'play' : 'speaker'} iconTint="var(--pink)" title={t('Same as the rest ({0})', soundName(S, rest))}
        accessory={own ? 'none' : 'check'} onClick={() => set(null)} />
      {REST_SOUND_IDS.map(id => <Row key={id} icon={own === id ? 'speaker' : 'play'} iconTint="var(--pink)" title={t(REST_SOUND_LABEL[id])}
        accessory={own === id ? 'check' : 'none'} onClick={() => set(id)} />)}
    </Section>
    {soundsOf(S).length > 0 && <Section title={t('Your own sounds')}>
      {soundsOf(S).map(e => <Row key={e.id} icon={own === 'u:' + e.id ? 'speaker' : 'play'} iconTint="var(--pink)" title={e.name}
        accessory={own === 'u:' + e.id ? 'check' : 'none'} onClick={() => set('u:' + e.id)} />)}
    </Section>}
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={close}>{t('Done')}</Button>
  </>
}
const restKindSheet = kind => useUI.getState().openSheet(close => <RestKindSheet kind={kind} close={close} />)

function effortHelpSheet() {
  useUI.getState().openSheet(close => <>
    <h3>{t('Effort per set')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5 }}>
      {t('How hard a set was, logged next to weight and reps. Two scales for the same judgement, counted from opposite ends.')}
    </div>
    <div className="efftbl">
      <div className="r hd"><span className="n">{t('RIR')}</span><span className="n">{t('RPE')}</span><span className="f">{t('How it felt')}</span></div>
      {EFFORT_ROWS.map(([rir, rpe, feel], i) => (
        <div key={rir} className={'r' + (i === EFFORT_TYPICAL ? ' on' : '')}>
          <span className="n">{rir}</span><span className="n">{rpe}</span><span className="f">{t(feel)}</span>
        </div>
      ))}
    </div>
    <div className="dim small" style={{ lineHeight: 1.5, display: 'grid', gap: 8 }}>
      <div>{t('RIR counts the reps you left in the tank; RPE reads the same effort off a 10-point scale, so RPE ≈ 10 − RIR. Pick whichever you already think in.')}</div>
      <div>{t('The highlighted row is where most working sets land. Sets you have already logged keep their own scale, and nothing else reads the value, so progression and estimated 1RM are unaffected.')}</div>
    </div>
    <div style={{ height: 8 }} />
  </>)
}

function NotificationsCard({ S, update, toast }) {
  if (MOBILE) return <MobileReminderCard S={S} update={update} toast={toast} />
  return <PushCard S={S} update={update} toast={toast} />
}

// Mobile build: the reminder is a native local notification scheduled on planned weekdays —
// no push server involved. The schedule itself is (re)synced by the store on every persist;
// this card only owns the OS permission prompt when the switch turns on.
function MobileReminderCard({ S, update, toast }) {
  // A paired phone checks with the server before a nudge (lib/nudge-check.js); the footer says
  // so, and that the phone decides when.
  const paired = useStore(s => !!s.user)
  const setReminder = patch => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), ...patch, tz: localTZ() } })
  const toggle = async () => {
    const on = !S.reminder?.on
    if (on) {
      const ok = await syncReminder({ ...S, reminder: { ...(S.reminder || DEF.reminder), on: true } }, true)
      if (!ok) { toast(t('Could not change notification settings')); return }
    }
    setReminder({ on })
  }
  return (
    <Section title={t('Notifications')}
      footer={S.reminder?.on ? t('Reminds you at this time on days that have a routine planned.') + nudgeNote(S) + (paired && S.reminder?.nudge ? ' ' + t('Logged a workout on another device? Before the nudge goes out, the phone checks your Gruntz account whenever it lets the app run in the background. Opening the app always catches up.') : '') : null}>
      <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
        <Switch checked={!!S.reminder?.on} onChange={toggle} aria-label={t('Workout day reminder')} />
      </Row>
      {S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => setReminder({ time: e.target.value })} />
        </Row>
      )}
      {S.reminder?.on && <NudgeRows S={S} setReminder={setReminder} />}
      <CheckinReminderRow />
      <WrappedNotifyRow S={S} update={update} />
    </Section>
  )
}

// Your year in Gruntz (lib/wrapped.js): one notification on Dec 1, on unless switched off here.
// The phone plans it itself; a server sends it as a web push. Off takes back a planned one.
function WrappedNotifyRow({ S, update }) {
  // Part of the Motivation module (Settings → Modules): with it off there is nothing to notify.
  if (!isOn(S, 'motivation')) return null
  const on = S.wrappedNotify !== false
  return <Row icon="sparkles" iconTint="var(--acc)" title={t('Your year in Gruntz')} subtitle={t('One notification on 1 December when your year is ready.')}>
    <Switch checked={on} onChange={() => update(s => { s.wrappedNotify = !on })} aria-label={t('Your year in Gruntz')} />
  </Row>
}

// The body-weight card of Your year (lib/wrapped.js bodyChange). "Leave body weight out of my year"
// on that card switches it off; this is the way back (Discord 2026-11-21).
function WrappedBodyRow({ S, update }) {
  if (!isOn(S, 'motivation') || !isOn(S, 'body')) return null
  return <Row icon="scale" iconTint="var(--acc)" title={t('Body weight in my year')} subtitle={t('Your first and last weigh-in of the year, on a card of its own.')}>
    <Switch checked={S.wrappedBody !== false} onChange={v => update(s => { s.wrappedBody = !!v })} aria-label={t('Body weight in my year')} />
  </Row>
}

// The missed-workout nudge (lib/nudge.js): a switch and its tone, under the reminder they ride
// on — the server sends it with the same push (or the phone schedules it beside the reminder).
function NudgeRows({ S, setReminder }) {
  const r = S.reminder || {}
  return <>
    <Row icon="bell" iconTint="var(--red)" title={t('Nudge me when I skip a planned workout')}>
      <Switch checked={!!r.nudge} onChange={() => setReminder({ nudge: !r.nudge })} aria-label={t('Nudge me when I skip a planned workout')} />
    </Row>
    {r.nudge && (
      <SelectRow icon="chat" iconTint="var(--blue)" title={t('Nudge tone')}
        value={toneOf(r)} onChange={v => setReminder({ tone: v })}
        options={NUDGE_TONES.map(k => ({ value: k, label: toneLabel(k), subtitle: t(NUDGE_COPY[k].title) }))} />
    )}
  </>
}
const toneLabel = k => k === 'guilt' ? t('Guilt trip') : k === 'drill' ? t('Drill sergeant') : t('Friendly')
const nudgeNote = S => S.reminder?.nudge
  ? ' ' + t('One nudge in the evening of a planned day with nothing logged, between 20:00 and 21:30. After 3 missed days in a row it goes quiet until your next workout.')
  : ''

function PushCard({ S, update, toast }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const supported = pushSupported()

  // "On" means the server holds this browser's subscription, not merely that the browser has
  // one: a row the instance dropped (dead send, rebuilt db.json) left the switch on with nothing
  // ever arriving. syncPushSubscription re-registers on the way; if the server cannot be asked
  // (offline), the browser's side is the best answer available. A server that refused this
  // browser's subscription, even a fresh one, has answered: the switch is off, with its reason.
  useEffect(() => {
    if (!supported) return
    let gone = false
    syncPushSubscription()
      .then(ok => { if (!gone) setOn(ok) })
      .catch(e => {
        if (e?.refused) { if (!gone) { setOn(false); toast(e.message) } return }
        return navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => { if (!gone) setOn(!!sub) }).catch(() => {})
      })
    return () => { gone = true }
  }, [supported])

  const toggle = async v => {
    setBusy(true)
    try {
      if (!v) { await disablePush(); setOn(false); toast(t('Notifications off')) }
      else { await enablePush(); setOn(true); toast(t('Notifications on')) }
    } catch (e) { toast(e.message || t('Could not change notification settings')) }
    setBusy(false)
  }
  const test = async () => {
    try { await sendTestPush(); toast(t('Test sent! Should pop up any second')) }
    catch (e) { toast(e.message || t('Test failed')) }
  }

  if (!supported) return (
    <Section title={t('Notifications')}>
      <Row icon="bellSlash" iconTint="var(--grey)" title={t('Not supported in this browser.')} />
    </Section>
  )

  return <>
    <Section
      title={t('Notifications')}
      footer={on && S.reminder?.on
        ? t("Only sent on days you have a routine planned and haven't logged a workout yet.") +
          (S.reminder?.tz ? ' ' + t('Timezone: {0} (auto-detected, updates if you travel).', S.reminder.tz) : '') +
          nudgeNote(S)
        : null}
    >
      <Row icon="bell" iconTint="var(--red)" title={t('Push notifications')} subtitle={t('Rest-timer alerts, even if Gruntz is closed.')}>
        <Switch checked={on} disabled={busy} onChange={toggle} />
      </Row>
      {on && (
        <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
          <Switch checked={!!S.reminder?.on} onChange={() => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), on: !s.reminder?.on, tz: localTZ() } })} />
        </Row>
      )}
      {on && S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), time: e.target.value, tz: localTZ() } })} />
        </Row>
      )}
      {on && S.reminder?.on && (
        <NudgeRows S={S} setReminder={patch => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), ...patch, tz: localTZ() } })} />
      )}
      {on && <CheckinReminderRow />}
      {on && <WrappedNotifyRow S={S} update={update} />}
    </Section>
    {on && <div style={{ marginTop: -12, marginBottom: 22 }}><Button size="sm" icon="bell" onClick={test}>{t('Send test notification')}</Button></div>}
  </>
}

// Equipment profiles ("Home", "Gym", ...) — each an id/name/eq-list; the active one filters
// the Library, exercise picker, and flags routine entries that need something outside it
// (see lib/equipment.js). Purely local/synced state — no server changes needed.
// What the chosen accent is called: a preset's colour name, or the user's own.
// The theme showing right now, by name, for the row that opens them.


function accentLabel(S) {
  const k = accentKey(S)
  return k === CUSTOM ? t('Your own color') : t(ACCENT_NAMES[k] || 'Green')
}

/**
 * The presets, then one swatch for a colour of the user's own (lib/accent.js). With no colour
 * of their own yet it is a rainbow ring, and a tap opens the system colour picker straight away.
 * Once there is one it is filled with it: a tap picks it again (it is kept while a preset is
 * chosen), and a tap on it while it is the accent opens the picker to change it. The picker is
 * the native <input type="color"> laid over the swatch, so the tap that opens it is the user's
 * own, which iOS Safari and the Android WebView both want.
 */
// How long the colour picker has to rest before a colour is saved, when the browser sends no
// `change` at the end (it should, once the picker closes).
const OWN_COLOR_SETTLE_MS = 400

function AccentSwatches({ S, update }) {
  const key = accentKey(S)
  const own = cleanHex(S.accentCustom)
  const onCustom = key === CUSTOM
  const pickPreset = k => { update(s => { s.accent = k }); setRestAccent(k) }
  const pickOwn = hex => {
    const c = cleanHex(hex)
    if (!c || (onCustom && c === own)) return
    update(s => { s.accent = CUSTOM; s.accentCustom = c })
    setRestAccent(c)
  }
  // The picker sends a colour for every step of a drag (React's onChange is the `input` event).
  // Those only repaint the page; the colour is saved, synced and sent to the native countdown
  // once: on the picker's `change`, after it has rested a moment, or when Settings closes.
  const inputRef = useRef(null)
  const pending = useRef(null)
  const timer = useRef(0)
  const pickOwnRef = useRef(pickOwn)
  pickOwnRef.current = pickOwn
  const commit = () => {
    clearTimeout(timer.current)
    const c = pending.current
    pending.current = null
    if (c) pickOwnRef.current(c)
  }
  const preview = hex => {
    const c = cleanHex(hex)
    if (!c) return
    const de = document.documentElement
    applyAccent(de, c, de.dataset.theme)
    pending.current = c
    clearTimeout(timer.current)
    timer.current = setTimeout(commit, OWN_COLOR_SETTLE_MS)
  }
  const hasInput = !(own && !onCustom)
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const onChange = () => { pending.current = cleanHex(el.value) || pending.current; commit() }
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [hasInput]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => commit, []) // eslint-disable-line react-hooks/exhaustive-deps
  // The input is not controlled (React would put the saved colour back after every drag step);
  // a colour changed elsewhere (sync, another tab) is put in by hand.
  useEffect(() => {
    if (!pending.current && inputRef.current) inputRef.current.value = own || '#a3e635'
  }, [own])
  const ownLabel = t('Your own color')
  const grey = own && isGrey(own)
  const notes = own && onCustom ? [
    adjustedIn(own, 'dark') && (grey ? t('Greys show lighter in dark mode, so buttons don’t look switched off.') : t('A touch lighter in dark mode, so you can still read it.')),
    adjustedIn(own, 'light') && (grey ? t('Greys show darker in light mode, so buttons don’t look switched off.') : t('A touch darker in light mode, so you can still read it.')),
  ].filter(Boolean) : []
  return <>
    <div className="swatches" style={{ flexBasis: '100%', paddingInlineStart: 41 }}>
      {Object.entries(ACCENTS).map(([k, c]) => (
        <button key={k} className={'swatch' + (key === k ? ' on' : '')}
          style={{ background: c }} onClick={() => pickPreset(k)} aria-label={t(ACCENT_NAMES[k] || k)} />
      ))}
      {!hasInput
        ? <button className="swatch swatch-own" style={{ background: own }} onClick={() => pickOwn(own)} aria-label={ownLabel} />
        : <span className={'swatch swatch-own' + (own ? ' on' : ' unset')} style={own ? { background: own, color: inkOn(own) } : undefined}>
          {own ? <Icon name="pencil" /> : <Icon name="plus" />}
          <input ref={inputRef} type="color" className="swatch-input" defaultValue={own || '#a3e635'}
            onChange={e => preview(e.target.value)}
            aria-label={own ? t('Change your own color') : t('Pick your own color')} />
        </span>}
    </div>
    {notes.map(n => <span key={n} className="lrow-s swatch-note" style={{ flexBasis: '100%', paddingInlineStart: 41 }}>{n}</span>)}
  </>
}

// "9 equipment types · 14 machines": what a profile has, in one line (the machines, #923, in their own words).
function profileLine(p) {
  const types = (p.equipment || []).filter(e => !MACHINE_EQ.includes(e)).length
  return t('{0} equipment types', types) + ' · ' + machinesSummary(p)
}

function EquipmentCard({ S, update }) {
  const toast = useUI(s => s.toast)
  const profiles = S.equipProfiles || []
  const setBench = kind => update(s => {
    const p = s.equipFilterOn ? (s.equipProfiles || []).find(x => x.id === s.activeEquipId) : null
    if (p) { p.equipment = withBench(profileEquipment(p), kind); p.accV = ACC_V }
    // Kept as a value even when it is the default, so the change wins a sync like any setting.
    else s.bench = kind
  })
  // Each profile is a gym with its own plates, dumbbells, bars and stacks (#808, lib/gym-inventory.js);
  // the rows below edit the active one's, and switching here switches all of it.
  const gym = activeGym(S)
  const pickGym = id => {
    const g = profiles.find(p => p.id === id)
    if (!g || id === S.activeEquipId) return
    update(s => { switchGym(s, id) })
    toast(t('Using {0} equipment', gymLabel(g)))
  }
  // Removing the active gym makes the next one active, with its own lists.
  const remove = p => confirmSheet({
    title: t('Delete profile?'), message: t('"{0}" and its equipment list will be removed.', p.name),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => update(s => {
      const rest = (s.equipProfiles || []).filter(x => x.id !== p.id)
      if (s.activeEquipId === p.id && rest[0]) switchGym(s, rest[0].id)
      s.equipProfiles = (s.equipProfiles || []).filter(x => x.id !== p.id)
      if (s.activeEquipId === p.id) s.activeEquipId = null
      if (s.invGym === p.id) delete s.invGym
    }),
  })
  // The plates you own, per unit (lib/plates.js) — what the set rows' plate lines load from.
  const plateSummary = ownsPlates(S)
    ? inventoryFor(S).map(p => fmtPlate(p.w) + '×' + p.n).join(' · ') || t('None')
    : t('Standard set. Tap to count the pairs you own.')
  // The dumbbells you own, per unit (lib/dumbbells.js): what dumbbell lifts step and progress over.
  const bells = dumbbellsOf(S)
  const dumbbellSummary = ownsNoDumbbells(S) ? t('None, so dumbbell lifts stay hidden.')
    : bells.length ? bells.map(fmtPlate).join(' · ')
      : t('Any weight. Tap to list the ones you own.')
  // Your bars (lib/bar.js ownBarDefault): the types you set a weight for, in the profile unit.
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  const ownBars = BAR_TYPES.filter(eq => ownBarDefault(S, eq) !== null)
  const barSummary = ownBars.length
    ? ownBars.map(eq => { const n = t(eq); return n.charAt(0).toLocaleUpperCase() + n.slice(1) + ' ' + fmtPlate(ownBarDefault(S, eq)) + ' ' + unit }).join(' · ')
    : t('Standard bars. Tap if yours are lighter.')
  return <>
  {profiles.length > 0 && <Section title={t('Your gym')} footer={t('Plates, dumbbells, bars and machine stacks are kept per gym. Switch gyms and all of it switches.')}>
    <SelectRow icon="house" iconTint="var(--blue)" title={t('Active gym')} value={gym?.id || ''} onChange={pickGym}
      options={[...(gym ? [] : [{ value: '', label: t('Pick a gym') }]), ...profiles.map(p => ({ value: p.id, label: gymLabel(p) }))]} />
  </Section>}
  <Section title={gym ? t('Equipment at {0}', gymLabel(gym)) : t('Equipment')} footer={t('Filters the exercise library and picker, and flags routine exercises that need something you don’t have in the active profile.')}>
    <Row icon="plate" iconTint="var(--orange)" title={t('Plates')} subtitle={plateSummary} accessory="chevron" onClick={() => plateInventorySheet()} />
    <Row icon="dumbbell" iconTint="var(--teal)" title={t('Dumbbells')} subtitle={dumbbellSummary} accessory="chevron" onClick={() => dumbbellInventorySheet()} />
    <Row icon="barbell" iconTint="var(--blue)" title={t('Your bars')} subtitle={barSummary} accessory="chevron" onClick={() => barDefaultsSheet()} />
    {/* Resistance bands (lib/bands.js, Reddit): your own, lightest first, picked per set. */}
    <Row icon="kettlebell" iconTint="var(--pink)" title={t('Resistance bands')} accessory="chevron" onClick={() => bandsSheet()}
      subtitle={bandsOf(S).length ? bandsOf(S).map(b => b.name).join(' · ') : t('None yet. Add yours to log a set by its colour.')} />
    {/* Flat or adjustable (1.4.5): incline and decline work needs a bench that tilts. With a
        profile filtering, it is that gym's bench; without one, a switch of its own like the
        dumbbells' (lib/equipment.js benchKindOf). */}
    <SelectRow icon="bench" iconTint="var(--purple)" title={t('Bench')} sheetTitle={t('Bench')} value={benchKindOf(S)} onChange={setBench}
      options={[
        { value: 'adjustable', label: t('Adjustable'), subtitle: t('Flat, incline and decline. Everything goes.') },
        { value: 'flat', label: t('Flat only'), subtitle: t('No incline or decline work in the library or the Coach’s picks.') },
        { value: 'none', label: t('No bench'), subtitle: t('Bench work stays out of the library until you get one.') },
      ]} />
    {profiles.length > 0 && <Row icon="kettlebell" iconTint="var(--acc)" title={t('Filter by equipment')}>
      <Switch checked={!!S.equipFilterOn} onChange={v => update(s => { s.equipFilterOn = v })} />
    </Row>}
    {profiles.map(p => (
      <Row key={p.id} icon="house" iconTint="var(--teal)" title={p.name}
        subtitle={profileLine(p)} accessory="chevron"
        onClick={() => equipmentProfileSheet(p)}>
        <button className="iconbtn" aria-label={t('Delete {0}', said(p.name))} onClick={ev => { ev.stopPropagation(); remove(p) }}><Icon name="trash" /></button>
      </Row>
    ))}
    <Row icon="plus" iconTint="var(--acc)" title={t('Add equipment profile')} accessory="chevron" onClick={() => equipmentProfileSheet(null)} />
  </Section>
  {!profiles.length && <p className="sect-f">{t('Train in more than one place? Add a profile for each gym and each keeps its own plates, dumbbells and bars.')}</p>}
  </>
}

// The account's id, small and one tap to copy (#219). It is what an admin puts in ADMIN_UIDS,
// and the one thing that names an account beyond doubt when someone asks their admin for help:
// display names are free text and need not be unique. copyText also reaches the clipboard on a
// plain-http LAN address, where the Clipboard API is missing and password sign-in (#118) is the
// usual way in; where no copy works at all the id is still on screen to read out.
/* After "Reset everything": the photos and videos go too. Signed in, the empty state is pushed
   first and, once the server holds it, the server is asked to drop every file that state no
   longer refers to (POST /api/media/sweep) — asked before the push landed, it would still see the
   old state and keep everything, which is the safe side. Then this device keeps only the files a
   stash refers to: another account's changes kept here are not this reset's to delete. */
async function clearMediaAfterReset(signedIn) {
  const st = useStore.getState()
  if (signedIn && typeof st.pushState === 'function') {
    await st.pushState()
    const now = useStore.getState()
    if (now.sync?.status === 'ok' && now.config?.media) await api('/api/media/sweep', { method: 'POST', body: '{}' }).catch(() => {})
  }
  const keep = typeof st.stashedMediaHashes === 'function' ? await st.stashedMediaHashes() : new Set()
  await mediaStore.retainOnly(keep)
}

/* Settings → Data → "Photos & videos": how much of the server's space they take and what is still
   waiting to go up; a tap sends what is waiting now, offers again what the server refused, and
   lets a device that showed a file as missing ask for it again. On a device without a server that
   stores media, it says they are kept here only. */
function MediaRow() {
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const status = useSyncExternalStore(subscribeMediaStatus, getMediaStatus)
  // Signed in, the files go to the server unless it has said it stores none. A config not known
  // yet — a phone started without a network; it is not kept between starts — is not that answer:
  // what is waiting is counted as waiting (and goes up once the server answers), not called
  // local-only as a guest's files are.
  const remote = !!user && (config == null || !!config.media)
  useEffect(() => { if (remote) syncMedia() }, [remote])
  // Set videos kept on this phone (lib/set-videos.js) are pending for good: not waiting, kept.
  const phoneOnly = remote ? localOnlyRefCount(S) : 0
  const pending = remote ? Math.max(0, pendingRefCount(S) - phoneOnly) : 0
  const u = status.usage
  const usage = remote && u && u.quotaBytes > 0
    ? t('{0} of {1} MB used in your account', fmtMB((u.bytes || 0) / MB), fmtMB(Math.round(u.quotaBytes / MB)))
    : null
  const sub = remote
    ? [usage, pending ? t('{0} waiting to upload', pending) : null, phoneOnly ? t('Set videos only on this phone: {0}', phoneOnly) : null].filter(Boolean).join(' · ') || undefined
    : t('Kept on this device only. Export with photos & videos keeps a copy.')
  return <Row icon="image" iconTint="var(--teal)" title={t('Photos & videos')} subtitle={sub}
    onClick={remote ? () => syncMedia({ force: true, retryRejected: true }) : undefined} />
}

function AccountIdRow({ id }) {
  const toast = useUI(s => s.toast)
  if (!id) return null
  const copy = async () => { if (await copyText(id)) toast(t('Account ID copied')) }
  return <Row icon="personCircle" iconTint="var(--grey)" title={t('Account ID')} subtitle={<span className="acct-id">{id}</span>} onClick={copy} />
}

// Android app: writing finished workouts and weigh-ins to Health Connect (#200), the phone's
// own store for health data, where other apps can read them. A fact about this phone, kept in
// its own file (lib/health-sync.js) and not in S, so it never switches on anywhere else. The card
// stays out of the way on a phone without Health Connect, and only points to installing it on
// Android 13 and lower, where it is an app of its own. The iPhone app's card is the same switch for
// Apple Health, which the Apple Watch app also goes by (heart rate per set).
const HEALTH_COPY = {
  android: () => ({
    section: t('Health Connect'), write: t('Write to Health Connect'), open: t('Open Health Connect'),
    footer: t('Workouts and weigh-ins go to Health Connect when you finish or change them.'),
    on: t('Writing to Health Connect'), denied: t('Health Connect permission not granted'), failed: t('Could not write to Health Connect'),
    removeFailed: t('Could not remove it from Health Connect'), stop: t('Stop writing to Health Connect?'),
    stopSub: t('What Gruntz already wrote can stay in Health Connect as your data, or be removed from it.'),
  }),
  ios: () => ({
    section: t('Apple Health'), write: t('Write to Apple Health'), open: t('Open Apple Health'),
    footer: t('Workouts and weigh-ins go to Apple Health when you finish or change them.'),
    on: t('Writing to Apple Health'), denied: t('Apple Health permission not granted'), failed: t('Could not write to Apple Health'),
    removeFailed: t('Could not remove it from Apple Health'), stop: t('Stop writing to Apple Health?'),
    stopSub: t('What Gruntz already wrote can stay in Apple Health as your data, or be removed from it.'),
  }),
}

// Settings → Integrations → Apple Health / Health Connect. On a phone without the store, a line
// that says so instead of an empty page.
function HealthPage({ S, toast, android }) {
  if (!MOBILE) return <Section><Row icon="info" iconTint="var(--grey)" title={t('This lives in the Gruntz phone app.')} /></Section>
  return <>
    <HealthConnectCard S={S} toast={toast} android={android} page />
    <p className="sect-f">{t('Your watch or scale writes here too? Garmin, COROS, Fitbit, Withings, Oura and friends reach Gruntz this way.')}</p>
  </>
}

// Data & backup's way to the health page, shown where the store is.
function HealthLinkRow({ android, nav }) {
  const [st, setSt] = useState(null)
  useEffect(() => { let gone = false; healthStatus().then(s => { if (!gone) setSt(s) }).catch(() => {}); return () => { gone = true } }, [])
  if (!st || st.status === 'unsupported') return null
  const ios = st.platform === 'ios' || (!st.platform && !android)
  return <Section tour="data-health">
    <Row icon="heart" iconTint="var(--red)" title={ios ? t('Apple Health') : t('Health Connect')} subtitle={t('Now in Integrations')} accessory="chevron"
      onClick={() => nav('/settings/' + (ios ? 'apple-health' : 'health-connect'))} />
  </Section>
}

function HealthConnectCard({ S, toast, android, page = false }) {
  const getState = () => useStore.getState().S
  const [st, setSt] = useState(null)
  const [h, setH] = useState(null)
  const [busy, setBusy] = useState(false)
  // iOS 26+: AirPods that measure the heart rate fill each set's when no Apple Watch does (#818).
  const [airpods, setAirpods] = useState(false)
  const [zones, setZones] = useState(() => readWatchPrefs().show.zones)
  useEffect(() => {
    let gone = false
    Promise.all([healthStatus(), loadHealth()]).then(([s, f]) => { if (!gone) { setSt(s); setH(f) } }).catch(() => {})
    if (!android) phoneSessionSupported().then(v => { if (!gone) setAirpods(v) }).catch(() => {})
    const off = onHealthChange(f => { if (!gone) setH(f) })
    return () => { gone = true; off() }
  }, [])
  const ios = st?.platform === 'ios'
  if (!st || !h) return null
  if (st.status === 'unsupported' || (!android && !ios)) {
    return page ? <Section><Row icon="info" iconTint="var(--grey)" title={t('Not on this phone')} subtitle={t('This phone has no health store Gruntz can use.')} /></Section> : null
  }
  const c = HEALTH_COPY[ios ? 'ios' : 'android']()

  if (st.status !== 'available') return (
    <Section title={t('Health Connect')}>
      <Row icon="heart" iconTint="var(--red)" title={t('Health Connect')}
        subtitle={st.status === 'update'
          ? t('Update Health Connect to share workouts and weigh-ins with other apps.')
          : t('Install Health Connect to share workouts and weigh-ins with other apps.')}
        accessory="chevron" onClick={() => openHealthConnect().catch(() => {})} />
    </Section>
  )

  const turnOn = async () => {
    setBusy(true)
    try {
      const r = await enableHealth(S)
      if (r.health) setH(r.health)
      else setH(await loadHealth())
      if (r.ok) toast(c.on)
      else toast(r.reason === 'denied' ? c.denied : c.failed)
    } catch { toast(c.failed) }
    setBusy(false)
  }
  const turnOff = removeWritten => async () => {
    setBusy(true)
    try { setH(await disableHealth({ removeWritten })) }
    catch { toast(c.removeFailed) }
    setBusy(false)
  }
  // Reading back (v1.4.3): heart rate during workouts and weigh-ins from other apps, each its own
  // switch and its own permission. Turning one off keeps what it already brought in.
  const toggleRead = kind => async v => {
    setBusy(true)
    try {
      if (v) {
        const r = await enableRead(kind, getState)
        setH(r.health || await loadHealth())
        if (!r.ok) toast(r.reason === 'denied' ? c.denied : c.failed)
      } else setH(await disableRead(kind))
    } catch { toast(c.failed) }
    setBusy(false)
  }
  const reading = h.readHr || h.readWeight || h.readBody || h.readVitals || h.readSport

  // Off can mean two things for what is already there, so it asks; closing the sheet keeps it on.
  const askOff = () => menuSheet({
    title: c.stop,
    subtitle: c.stopSub,
    items: [
      { icon: 'check', label: t('Stop, keep what it wrote'), onClick: turnOff(false) },
      { icon: 'trash', label: t('Stop and remove what it wrote'), danger: true, onClick: turnOff(true) },
    ],
  })

  return (
    <Section title={c.section}
      footer={[h.on && c.footer, h.on && ios && airpods && t('AirPods Pro 3 or Powerbeats Pro 2 in? Your iPhone measures the heart rate for every set, unless your Apple Watch is already on it.'), reading && (h.readWeight && h.wHistory ? t('Gruntz reads only while it is open: heart rate for workouts of the last day, weigh-ins of the last year. Older workouts stay as they are.') : t('Gruntz reads only while it is open: heart rate for workouts of the last day, weigh-ins of the last 30 days. Older workouts stay as they are.'))].filter(Boolean).join(' ') || null}>
      <Row icon="heart" iconTint="var(--red)" title={c.write}
        subtitle={t('Finished workouts and weigh-ins, from this phone only.')}>
        <Switch checked={!!h.on} disabled={busy} onChange={v => (v ? turnOn() : askOff())} />
      </Row>
      {h.on && h.error === 'permission' && <Row icon="warning" iconTint="var(--orange)"
        title={t('Permission withdrawn. Tap to allow again')} accessory="chevron" onClick={turnOn} />}
      <Row icon="heart" iconTint="var(--red)" title={t('Heart rate from your watch')}
        subtitle={t('After a workout, each set gets the heart rate your watch saved. Garmin, Fitbit, Galaxy Watch and friends welcome.')}>
        <Switch checked={!!h.readHr} disabled={busy} onChange={toggleRead('hr')} />
      </Row>
      <Row icon="scale" iconTint="var(--teal)" title={t('Weigh-ins from other apps')}
        subtitle={t('Your smart scale’s weigh-ins land here. One you type in yourself always wins.')}>
        <Switch checked={!!h.readWeight} disabled={busy} onChange={toggleRead('weight')} />
      </Row>
      <Row icon="scale" iconTint="var(--purple)" title={t('Body composition from your scale')}
        subtitle={ios ? t('Body fat and lean mass, as your scale saved them. Shown under Body measurements, never mixed into what you log.') : t('Body fat, lean mass, bone mass, body water and BMR, as your scale saved them. Shown under Body measurements, never mixed into what you log.')}>
        <Switch checked={!!h.readBody} disabled={busy} onChange={toggleRead('body')} />
      </Row>
      {/* Vitals (v1.4.5, lib/vitals.js): what the Daily form card and the check-in use. Explained
          before the system's own dialog, which asks for each of the four on its own. */}
      <Row icon="moon" iconTint="var(--indigo)" title={t('Sleep, resting heart rate, HRV and steps')}
        subtitle={t('For the Daily form card in Stats and your check-in. Read on this phone only, never sent anywhere.')}>
        <Switch checked={!!h.readVitals} disabled={busy} onChange={v => (v
          ? confirmSheet({ title: t('Read your vitals?'),
            message: ios
              ? t('Gruntz asks Apple Health for your sleep, resting heart rate, heart rate variability and steps. Allow the ones you like. They stay on this phone, in Gruntz’s own file, and never go to a server.')
              : t('Gruntz asks Health Connect for your sleep, resting heart rate, heart rate variability and steps. Allow the ones you like. They stay on this phone, in Gruntz’s own file, and never go to a server.'),
            confirmText: t('Continue'), onConfirm: () => toggleRead('vitals')(true) })
          : toggleRead('vitals')(false))} />
      </Row>
      {/* Sport (v1.4.5, gm-hooks, lib/activities.js): runs, rides and matches other apps saved,
          as activities in the calendar and the recovery map. Gruntz's own workouts stay out. */}
      <Row icon="figureRun" iconTint="var(--blue)" title={t('Runs, rides and matches from other apps')}
        subtitle={t('Strava, your watch, Runna and friends: their sessions show in your calendar and tire the right muscles. No sets, no volume.')}>
        <Switch checked={!!h.readSport} disabled={busy} onChange={toggleRead('sport')} />
      </Row>
      {/* The Apple Watch's Zones page: max heart rate from the age, a watch setting (show.zones).
          On asks Apple Health (the watch app shares this app's permissions), or opens it once answered. */}
      {ios && isOn(S, 'watch') && <Row icon="heart" iconTint="var(--orange)" title={t('Birth date, for heart-rate zones')}
        subtitle={t('Your Apple Watch works out your heart-rate zones from your age. Allow Date of Birth, or change it later in Apple Health.')}>
        <Switch aria-label={t('Birth date, for heart-rate zones')} checked={zones} disabled={busy} onChange={v => {
          setZones(writeWatchPrefs({ show: { zones: v } }).show.zones)
          if (v) allowBirthDate().catch(() => {})
        }} />
      </Row>}
      {reading && h.readError === 'permission' && <Row icon="warning" iconTint="var(--orange)"
        title={t('Permission withdrawn. Tap to allow again')} accessory="chevron"
        onClick={() => toggleRead(h.readHr ? 'hr' : h.readWeight ? 'weight' : h.readBody ? 'body' : h.readVitals ? 'vitals' : 'sport')(true)} />}
      {(h.on || reading) && <Row icon="list" iconTint="var(--blue)" title={c.open}
        accessory="chevron" onClick={() => openHealthConnect().catch(() => {})} />}
    </Section>
  )
}

export { SettingsRoot, DownloadProgress, REST_SOUND_LABEL, restSoundSheet, effortHelpSheet, NotificationsCard, WrappedBodyRow, accentLabel, AccentSwatches, EquipmentCard, clearMediaAfterReset, MediaRow, AccountIdRow, HealthPage, HealthLinkRow }
