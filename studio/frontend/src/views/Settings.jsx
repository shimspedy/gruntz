import { showNotices } from '../components/GruntzNotices.jsx'
import { host, requestNative } from '../lib/gruntz-host.js'
import { nutritionProfileKey, removeNutritionFiles } from '../lib/nutrition-scope.js'
import SettingsAccount from './SettingsAccount.jsx'
import { cloudAvailable } from '../lib/gruntz-cloud.js'
import { backupActions } from '../components/backup-actions.js'
import { recordHintsOn } from '../lib/set-records.js'
import { setRecoveryHint } from '../lib/recovery-hint.js'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useLocation, Navigate } from 'react-router-dom'
import { useStore, DEF } from '../store/useStore.js'
import { speedUnitOf } from '../lib/speed.js'
import { formulaOf, FORMULA_NAMES } from '../lib/onerm.js'
import { useUI } from '../store/useUI.js'
import { startTour, TUTORIALS, TUTORIAL_COPY, tutorialDone } from '../lib/tour.js'
import { weekStartOf, MONDAY, SUNDAY, SATURDAY } from '../lib/format.js'
import { activeProfile as activeEquipment } from '../lib/equipment.js'
import { effortOf } from '../lib/history.js'
import { languageOptions } from '../components/LanguageChip.jsx'
import { playOnSilentSupported, vibrateSupported } from '../lib/sound.js'
import { StreakIconRows } from '../components/StreakIconPicker.jsx'
import { StreakRuleRow, StreakExcuseRow } from '../components/StreakRule.jsx'
import { deleteWorkoutsSheet } from '../components/DeleteWorkouts.jsx'
import { scheduleModeOf, chooseFixedWeek, chooseRotation } from '../lib/rotation.js'
import { queueOf } from '../lib/queue.js'
import { weekTargetOf } from '../lib/week-left.js'
import VoiceSettings from '../components/VoiceSettings.jsx'
import { muscleTargetsSheet } from '../components/WeeklySets.jsx'
import { aboutYouSheet } from '../components/StrengthLevel.jsx'
import { api, webauthnOK, IS_ANDROID } from '../lib/api.js'
import { pushSupported } from '../lib/push.js'
import { wakeLockSupported } from '../lib/wakelock.js'
import { t, tn, LANGS, EXERCISE_NAME_LANGS, baseLang, dateLocale } from '../lib/i18n.js'
import { effectiveLang } from '../lib/default-lang.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE, isAndroid } from '../lib/mobile.js'
import { referencedFiles } from '../lib/media-refs.js'
import { appearanceSetting } from '../lib/exercise-appearance.js'
import { layoutSheet } from '../components/PageLayout.jsx'
import { checkForUpdate, downloadAndInstall, fetchChecksum, forgetDownloadedUpdate, RELEASES_PAGE } from '../lib/update.js'
import { openWhatsNew } from '../components/WhatsNew.jsx'
import { getChannel, gymReminderBuilt } from '../lib/channel.js'
import { forgetCoach } from '../lib/coach-api.js'
import { REST_MAX, REST_PAUSE_MIN, REST_PAUSE_MAX, fmtRest, fmtDuration } from '../lib/duration.js'
import { starterPlanSheet, confirmSheet, importFromApp, importFromHevy, menuSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { durationSheet } from '../components/DurationWheel.jsx'
import { passwordOn } from '../components/PasswordAuth.jsx'
import { Section, Row, SelectRow, Switch, Segmented } from '../components/ui.jsx'
import LiveWidgetSettings, { LiveWidgetCustomise } from '../components/LiveWidgetSettings.jsx'
import { STEPS, profileStep, stepOverrides, applyStepToAll, fmtStepLabel } from '../lib/weight-step.js'
import { PAGES, WATCH_PAGES, pageVisible } from './settings-pages.js'
import { platformNow } from '../lib/platform-now.js'
import { pathBefore } from '../lib/nav.js'
import WatchSettingsPage from './WatchSettings.jsx'
import GarminSettingsPage from './GarminSettings.jsx'
import WearSettingsPage from './WearSettings.jsx'
import IntegrationsPage from './Integrations.jsx'
import MyTrainerPage from './MyTrainer.jsx'
import { libraryOn } from '../lib/shared-api.js'
import ZeppSettingsPage from './ZeppSettings.jsx'
import ModulesPage from './Modules.jsx'
import { isOn, presetOf } from '../lib/modules.js'
import { presetCopy } from '../lib/modules-copy.js'
import { csvExportSheet } from '../components/CsvExportSheet.jsx'
import GymReminderPage, { GymEditPage, GymFindPage } from './GymReminder.jsx'
import { readGymConfig } from '../lib/gym-reminder.js'
import { useNfcSupported, nfcStickerSheet } from '../components/Nfc.jsx'
import { dailyModeOf, settleAll } from '../lib/weigh-ins.js'
import { voiceShortcutsSheet, voiceRowTitle } from '../components/VoiceShortcuts.jsx'
import { readOrientation } from '../lib/orientation.js'
import { useOfflineBuild } from '../lib/use-offline-build.js'
import { offlineBuild } from '../lib/build-caps.js'
import NetworkLogPage, { NetworkLogRow } from './NetworkLog.jsx'
import ReminderSounds from '../components/ReminderSounds.jsx'
import DisplayRows from '../components/DisplayRows.jsx'
import { SettingsRoot, DownloadProgress, NotificationsCard, WrappedBodyRow, accentLabel, AccentSwatches, EquipmentCard, clearMediaAfterReset, MediaRow, HealthPage } from './SettingsCards.jsx'
import { workoutSettingsPages } from './WorkoutSettings.jsx'

/* Settings (v1.3.11). The root is one screen: an account card, a row per page under four headings
   (/settings/<page>), and a search over every row. Rare things live one level further down
   (Workout → Fine-tuning). The rows and their rules are the ones the single long page had; only
   where they sit changed. settings-pages.js says which page holds what, and is what the search
   reads. `page` is the open page (null for the root), `find` a row a search hit asked for, which
   is scrolled to and flashed. */

// What was typed into the search, kept while you step into a hit and back out again: tied to
// the history entry it was typed on, so Back (in the app, the browser's or Android's) brings the
// results back, while Settings opened afresh from anywhere (the gear, a tab) starts at the root.

// The route: /settings and /settings/<page>. An unknown page, or one this device does not have
// (the Coach page off the phone app), goes back to the root.
export function SettingsRoute() {
  const { page } = useParams()
  const loc = useLocation()
  // `ios` now, not after an async platform check: the Apple Watch page is iPhone only, and a route
  // that did not know yet sent every visit to it straight back to the root.
  // (Unknown counts as yes inside the phone app: the page itself then says there is no watch.)
  // The modules (lib/modules.js): a page of a module that is off goes back to the root too.
  const modules = useStore(s => s.S.modules), checkIn = useStore(s => s.S.checkIn)
  const trainers = useStore(s => !!s.config?.trainers?.on)
  const ctx = { user: useStore(s => s.user), mobile: MOBILE, offline: offlineBuild(), demo: DEMO, trainers, ios: MOBILE && platformNow() !== 'android', android: MOBILE && platformNow() !== 'ios', mod: id => isOn({ modules, checkIn }, id) }
  if (page && (!PAGES[page] || !pageVisible(PAGES[page].parent || page, ctx) || !pageVisible(page, ctx))) return <Navigate to="/settings" replace />
  if (page === 'coach') return <Navigate to="/coach/setup" replace />
  return <Settings key={page || 'root'} page={page || null} find={loc.state?.find || null} via={loc.state?.via || null} entryKey={loc.key} />
}

// The tutorials' rows in About & updates.
const TUTORIAL_ICON = { plan: 'calendar', custom: 'plusCircle', edit: 'pencil', backup: 'folder' }

// "Mon" / "Sun" in the app's language, for the Plan & schedule row's preview.
const shortWeekday = day => {
  try { return new Intl.DateTimeFormat(dateLocale(), { weekday: 'short' }).format(new Date(2024, 0, day === 0 ? 7 : 1)) } catch { return day === 0 ? 'Sun' : 'Mon' }
}

// Running as an installed app (home-screen web app or the phone app): no install tip then.
const standalone = () => {
  try { return !!(window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true) } catch { return false }
}

// Apple devices, the iPad included (it says Macintosh): the install tip's Safari wording. Read here
// rather than from lib/api.js, whose test mocks across the Settings suites only carry IS_ANDROID.
const APPLE_UA = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)

export default function Settings({ page = null, find = null, via = null, entryKey = null }) {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const sync = useStore(s => s.sync)
  const cloudSyncEnabled = useStore(s => s.cloudSyncEnabled)
  const coachLocal = useStore(s => s.coachLocal)
  // Name-and-password sign-in, where the instance offers it (#118).
  const config = useStore(s => s.config)
  const pwOn = passwordOn(config)
  // The server's community library (views/Community.jsx), where it has one and the module is on.
  const community = useStore(st => libraryOn(st.config, st.user) && isOn(st.S, 'community'))
  // What the app is showing, which for a profile that never picked a language is worked out on
  // this device rather than stored (#303).
  const lang = effectiveLang(S, config)
  const { update, importConflict, importBackup, setUnit, resetEverything: resetAll, setUser, pullState, pushState, resetDemo } = useStore()
  const toast = useUI(s => s.toast)
  const fileRef = useRef(null)
  const importRef = useRef(null)
  const body = useRef(null)
  const wakeOK = wakeLockSupported()
  // Per device (lib/orientation.js), so local state and not S.
  const [orient, setOrient] = useState(readOrientation)
  // The gym reminder's switch lives on its own page and on this device only (lib/gym-reminder.js).
  const gymOn = MOBILE && readGymConfig().on

  // A planner's own queue (no rotationId, or one that doesn't match the saved rotation here) is
  // not this app's to switch off or overwrite. The Scheduling row goes read-only for it.
  const liveQ = queueOf(S)
  const externalQ = !!liveQ && (!S.rotation || liveQ.rotationId !== S.rotation.id)

  // Two honest choices on a unit switch (issue #22): convert the numbers, or keep them and only
  // change the label — the old behaviour, still right for someone who logged in lb all along
  // under a kg label. Closing the sheet leaves the unit as it was.
  const switchUnit = v => {
    if (v === S.unit) return
    menuSheet({
      title: t('Convert to {0}?', v),
      subtitle: t('Every stored weight (logged sets, working weights, routine targets, body weight, bar weights) is in {0}. Convert the numbers, or keep them and only change the label?', S.unit),
      items: [
        { icon: 'calculator', label: t('Convert the numbers'), onClick: () => setUnit(v) },
        { icon: 'pencil', label: t('Keep the numbers, change the label'), onClick: () => setUnit(v, { convert: false }) },
      ],
    })
  }

  // Fixed Week or Rotation. A live queue always wins (scheduleModeOf, lib/rotation.js) — a queue
  // written by a planner switches the app to Rotation on its own — but choosing Rotation with
  // nothing built yet has no queue to derive from, so S.scheduleMode is what keeps it selected
  // (and the weekday grid hidden, on both Home and Plan) until the first routine is added.
  // Fixed Week behaves as on Plan (views/Plan.jsx setMode), with the same words: with no loop
  // running there is nothing to lose and it switches at once; a running loop asks first.
  const setScheduleMode = v => {
    if (v === scheduleModeOf(S)) return
    if (v === 'week') {
      // A planner's own queue is never this app's to drop — this control is text-only while one
      // is live (below), but the guard stays here too rather than trust the render alone.
      if (!liveQ) { update(s => { chooseFixedWeek(s) }); return }
      confirmSheet({
        title: t('Back to a fixed week?'),
        message: t('The loop stops. Your weekdays stay as they are, and the loop is saved for later.'),
        confirmText: t('Use Fixed Week'),
        onConfirm: () => update(s => { chooseFixedWeek(s) }),
      })
      return
    }
    // The same switch as Plan's "How you train" (lib/rotation.js). With nothing to start (no
    // saved sequence, or a malformed queue Plan has to sort out) the choice holds and you stay
    // here: the page then offers the way to Plan (below), so picking a value never leaves it.
    update(s => { chooseRotation(s) })
  }

  // --- update check state ---
  const [updateInfo, setUpdateInfo] = useState(null) // { hasUpdate, latestVersion, apkUrl, hashUrl } | null
  const [android, setAndroid] = useState(() => MOBILE && platformNow() === 'android')
  const [ios, setIos] = useState(() => MOBILE && platformNow() === 'ios')   // the iPhone app: Settings → Apple Watch
  const [selfUpdate, setSelfUpdate] = useState(false)   // the sideloaded APK, which updates itself
  const [play, setPlay] = useState(false)   // the Google Play build: no donation links (Play payments policy)
  const [fdroid, setFdroid] = useState(false)   // the F-Droid build: F-Droid updates it, no Wear OS link
  // Gruntz Offline (lib/build-caps.js): no INTERNET, so nothing that needs a network is offered.
  const offline = useOfflineBuild()
  const [gymReminder, setGymReminder] = useState(true)   // false in a Play build without background location
  const [checking, setChecking] = useState(false)
  // Where auto-backup writes on this Android phone, for the Auto-backup row's own subtitle.

  useEffect(() => {
    // The in-app updater installs an .apk, so it only applies to the native Android build.
    // On iOS and the web this check is skipped and the update row never appears. isAndroid()
    // already answers false off the mobile build; the MOBILE check on top keeps the web bundle
    // from even asking (and from calling GitHub on every Settings visit). Only the pages
    // that show it ask: the root (for nothing but `android`) skips the release check.
    // The Google Play build is updated by Play (lib/channel.js): no update row there either.
    if (!MOBILE) return
    isAndroid().then(async ok => {
      setAndroid(ok)
      setIos(!ok)
      const channel = ok ? await getChannel() : null
      const own = Boolean(import.meta.env?.VITE_UPDATE_REPO) && channel === 'sideload'
      setSelfUpdate(own)
      setPlay(channel === 'play')
      setFdroid(channel === 'fdroid' || channel === 'offline')
      if (ok) gymReminderBuilt().then(setGymReminder)
      // Nothing newer: an update APK still in the cache is the one already installed.
      if (own && page === 'about') checkForUpdate().then(info => { setUpdateInfo(info); if (!info?.hasUpdate) forgetDownloadedUpdate() }).catch(() => {})
    })
  }, [page])

  // A search hit: scroll its row (or button) into view and flash it once. A row that shows only
  // once the page has heard back from the server (web push, the passkey list) is waited for a
  // moment; still missing, the hit's `via` row, if it names one, is flashed instead, with a word
  // on why.
  useEffect(() => {
    if (!find || !body.current) return
    const el = body.current
    const named = label => [...el.querySelectorAll('.lrow')].find(r => r.querySelector('.lrow-t')?.textContent === label)
      || [...el.querySelectorAll('.btn')].find(b => b.textContent.trim() === label)
    let tm = null
    const flash = row => {
      row.classList.add('sp-flash')
      if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' })
      tm = setTimeout(() => row.classList.remove('sp-flash'), 1900)
    }
    const row = named(t(find))
    if (row) { flash(row); return () => clearTimeout(tm) }
    let done = false
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => {
      const r = named(t(find))
      if (r && !done) { done = true; mo.disconnect(); clearTimeout(wait); flash(r) }
    }) : null
    mo?.observe(el, { childList: true, subtree: true })
    const wait = setTimeout(() => {
      if (done) return
      done = true; mo?.disconnect()
      const r = via && named(t(via))
      if (r) { flash(r); toast(t('Turn on push notifications first.')) }
    }, 1500)
    return () => { done = true; mo?.disconnect(); clearTimeout(wait); clearTimeout(tm) }
  }, [find])

  // The same check, on demand: the automatic one is silent when it finds nothing or cannot
  // reach GitHub, and a person who taps "Check for updates" deserves an answer either way.
  const checkNow = async () => {
    if (checking) return
    setChecking(true)
    try {
      const info = await checkForUpdate()
      setUpdateInfo(info)
      if (!info.hasUpdate) { toast(t('You have the latest version.')); forgetDownloadedUpdate() }
    } catch {
      toast(t('Couldn’t check for updates. Are you online?'))
    }
    setChecking(false)
  }

  const onUpdateRowClick = () => {
    if (!updateInfo?.hasUpdate) return
    if (updateInfo.apkUrl) {
      // Start download & install
      const version = updateInfo.latestVersion
      confirmSheet({
        title: t('Update to {0}?', version),
        message: t('The latest version will be downloaded and the installer will open.'),
        confirmText: t('Download & Install'),
        onConfirm: async () => {
          // Open a progress sheet
          let closeProgress = null
          let setProgress = null
          useUI.getState().openSheet(close => {
            closeProgress = close
            return <DownloadProgress ref={fn => { setProgress = fn }} />
          }, { locked: true })
          try {
            // The release always publishes the checksum next to the APK. Without it the file is
            // not installed — a sideloaded binary is exactly the thing that should be verified.
            let expectedHash = null
            try { expectedHash = await fetchChecksum(updateInfo.hashUrl, updateInfo.hashApiUrl, updateInfo.sumsUrl, updateInfo.sumsApiUrl, updateInfo.apkName) } catch (e) { /* reported below */ }
            if (!/^[0-9a-f]{64}$/i.test(expectedHash || '')) throw new Error(t('Checksum not available, so not installing'))
            await downloadAndInstall(updateInfo.apkUrl, expectedHash, (received, total) => {
              if (setProgress) setProgress(received, total)
            }, updateInfo.apkApiUrl)
            if (closeProgress) closeProgress()
          } catch (e) {
            if (closeProgress) closeProgress()
            toast(t('Update failed: {0}', e.message))
          }
        },
      })
    } else {
      // Update available but no APK asset — open the releases page
      window.open(RELEASES_PAGE, '_blank', 'noopener')
    }
  }

  const gruntzCloud = !!(user?.gruntz && user.deviceLocal && MOBILE && !offline && !DEMO && cloudAvailable())
  const { doExport, doExportZip, doImport } = backupActions(toast)
  // Whether any custom exercise has a photo or video: the rows about them only show then.
  const hasMedia = referencedFiles(S).length > 0
  // Signed in, the empty state is pushed to the profile like any other change, so the wipe
  // reaches the server and every device that syncs with it — the dialog has to say so. The Coach
  // keeps its data outside S in two homes that can both be in use on one phone: a file per
  // profile on the server, and — when it runs with the phone's own key — a file on the device.
  // Each is cleared on its own; forgetCoach() alone would pick one by mode. A failed call must
  // not stop the reset.
  const resetEverything = () => confirmSheet({
    title: t('Reset everything?'),
    message: gruntzCloud && cloudSyncEnabled
      ? 'Deletes your training records and food diary from this device. The next sync removes matching records from your other devices. To delete the entire cloud copy, use Settings → Account → Delete cloud copy. This cannot be undone.'
      : user && !user.deviceLocal
      ? t('Deletes your plan, workouts, body weight, photos and videos from your profile on this server and on every signed-in device. This cannot be undone.')
      : 'Deletes your training plan, workouts, food diary, body weight, photos and videos on this device. This cannot be undone.',
    confirmText: t('Delete everything'), danger: true,
    onConfirm: async () => {
      if (user?.gruntz) {
        if (host()?.uid !== user.id || useStore.getState().user?.id !== user.id) return
        try {
          await removeNutritionFiles(nutritionProfileKey(useStore.getState()), window, { strict: true })
        } catch {
          toast('Could not clear the food diary. Close Nutrition and try again.')
          return
        }
        if (host()?.uid !== user.id || useStore.getState().user?.id !== user.id) return
      }
      if (user && !user.deviceLocal) api('/api/coach/forget', { method: 'POST', body: '{}' }).catch(() => {})
      if (coachLocal?.mode === 'byok') forgetCoach().catch(() => {})
      resetAll()
      nav('/home'); toast(t('All data reset'))
      clearMediaAfterReset(!!user).catch(() => {})
    },
  })

  /* ---------------- what the pages and the search need to know about this device ---------------- */
  const nfcOK = useNfcSupported()
  const canVibrate = vibrateSupported()
  const ctx = {
    user, signedIn: host()?.signedIn, mobile: MOBILE, offline, android, ios: MOBILE && ios, appIcons: false, demo: DEMO, wakeOK, hasMedia, pwOn, webauthn: webauthnOK(),
    sound: !!S.sound, playOnSilent: playOnSilentSupported(), canVibrate, vibrate: S.vibrate !== false,
    recordHints: recordHintsOn(S), effortScale: effortOf(S) !== 'none',
    profiles: (S.equipProfiles || []).length > 0, nameLang: EXERCISE_NAME_LANGS.includes(baseLang(lang)),
    pushOK: !MOBILE && pushSupported(), reminderOn: !!S.reminder?.on, nudge: !!S.reminder?.nudge,
    nfc: nfcOK, gymReminder,
    gruntzCloud, cloudSyncEnabled,
    synced: !!sync && (!user?.deviceLocal || (gruntzCloud && cloudSyncEnabled && sync.status !== 'local')),
    autoBackup: !!S.autoBackup, installTip: !MOBILE && !standalone(), androidWeb: IS_ANDROID, desktopWeb: !IS_ANDROID && !APPLE_UA,
    integrations: config?.integrations?.providers || [],
    trainers: !!config?.trainers?.on,
    calendarFeed: !!config?.calendar_feed,
    library: libraryOn(config, user),
    rotation: scheduleModeOf(S) === 'rotation' && !externalQ,
    spokenCues: S.spokenCues === true,
    // Settings → Modules: which feature areas are on (pageVisible and the search ask it).
    mod: id => isOn(S, id),
  }
  const on = id => isOn(S, id)
  const mode = scheduleModeOf(S)
  const layout = ['list', 'compact', 'focus'].includes(S.workoutView) ? S.workoutView : 'cards'
  const layoutLabel = { cards: t('Cards'), list: t('List'), compact: t('Compact') }[layout]
  const activeProfile = (S.equipProfiles || []).find(p => p.id === S.activeEquipId)
  const themeLabel = { dark: t('Dark'), light: t('Light'), system: t('System') }[appearanceSetting(S)]
  // The value a root row shows, so most questions are answered without opening the page.
  const preview = {
    workout: () => (S.restSec > 0 ? t('{0} rest', fmtRest(S.restSec)) : t('No rest timer')) + ' · ' + layoutLabel,
    alerts: () => [S.sound ? t('Sound') : null, canVibrate && S.vibrate !== false ? t('Vibrate') : null, S.timerFlash ? t('Flash') : null].filter(Boolean).join(' · ') || t('Silent'),
    reminders: () => (S.reminder?.on ? (S.reminder.time || DEF.reminder?.time || '') : t('Off')),
    plan: () => (mode === 'rotation' ? t('Rotation') : t('Fixed Week')) + ' · ' + shortWeekday(weekStartOf(S)),
    units: () => (S.unit || 'kg') + ' · ' + (LANGS[lang] || lang),
    equipment: () => (S.equipFilterOn && activeProfile ? activeProfile.name : activeEquipment(S)?.name || t('Everything')),
    look: () => themeLabel + ' · ' + accentLabel(S),
    modules: () => { const p = presetOf(S); return p === 'custom' ? t('Custom') : presetCopy()[p][0] },
    coach: () => config?.coach?.enabled ? t('Included') : t('Unavailable'),
    data: () => '',
    integrations: () => '',
    about: () => 'v' + __APP_VERSION__,
    watch: () => '',
    wear: () => '',
    garmin: () => '',
    zepp: () => '',
  }

  const open = id => {
    if (id === 'coach') { nav('/coach/setup'); return }
    nav('/settings/' + id)
  }
  // Back the way you came when there is a way (the browser's back, Android's back, this button
  // all do the same); a page opened from a link with nothing behind it goes up to its parent.
  const back = () => {
    const up = PAGES[page]?.parent ? '/settings/' + PAGES[page].parent : '/settings'
    if ((window.history.state?.idx || 0) > 0) nav(-1)
    else nav(up, { replace: true })
  }

  /* ---------------- the pages ---------------- */
  const restRow = <Row icon="timer" iconTint="var(--orange)" title={t('Rest timer')} value={fmtRest(S.restSec)} accessory="chevron"
    onClick={() => durationSheet({
      title: t('Rest timer'), value: S.restSec, max: REST_MAX, off: t('Off'),
      footer: t('Scroll to 0:00 to turn the rest timer off.'),
      onDone: v => update(s => { s.restSec = v }),
    })} />
  // Default for a rest-pause burst added live on a plain set. A planned exercise's own "Rest (s)"
  // (in its drop set / burst config) overrides it, the same way the main rest timer is the
  // fallback for an exercise without a rest of its own. On the wheel too, 5 s to 5 min: the
  // burst's rest is never 0 (lib/history.js keeps it at 5 s at least), so the wheel stops there.
  const restPauseRow = <Row icon="bolt" iconTint="var(--orange)" title={t('Rest-pause rest')} value={fmtDuration(S.restPauseSec || 15)} accessory="chevron"
    onClick={() => durationSheet({
      title: t('Rest-pause rest'), value: S.restPauseSec || 15, min: REST_PAUSE_MIN, max: REST_PAUSE_MAX,
      footer: t('The short break between the bursts of a rest-pause set.'),
      onDone: v => update(s => { s.restPauseSec = v }),
    })} />

  // The rest between warm-up sets for every exercise without its own (Discord: seals' "separate
  // warm-up rest"). Absent is like the work sets, 0 no timer (lib/supersetFlow.js warmupRestSecFor).
  const warmAll = typeof S.warmupRestSec === 'number' ? S.warmupRestSec : null
  const setWarm = v => update(s => { if (v === null) delete s.warmupRestSec; else s.warmupRestSec = v })
  const warmupRestRow = <Row icon="timer" iconTint="var(--yellow)" title={t('Rest between warm-ups')} accessory="chevron"
    subtitle={t('The last warm-up still gets the full rest before your first work set.')}
    value={warmAll === null ? t('Like the work sets') : warmAll > 0 ? fmtRest(warmAll) : t('No timer')}
    onClick={() => menuSheet({
      title: t('Rest between warm-ups'),
      items: [
        { icon: 'timer', label: t('Like the work sets'), on: warmAll === null, onClick: () => setWarm(null) },
        { icon: 'pause', label: t('No timer'), on: warmAll === 0, onClick: () => setWarm(0) },
        { icon: 'clock', label: t('Pick a time'), on: warmAll > 0, onClick: () => durationSheet({
          title: t('Rest between warm-ups'), value: warmAll > 0 ? warmAll : 30, max: REST_MAX, off: t('No timer'),
          onDone: v => setWarm(v > 0 ? v : 0),
        }) },
      ],
    })} />

  // The rest into the next exercise for every exercise without its own (D#487). Absent is like
  // the work sets, 0 no timer (lib/supersetFlow.js transitionRestFor).
  const nextAll = typeof S.nextRestSec === 'number' ? S.nextRestSec : null
  const setNext = v => update(s => { if (v === null) delete s.nextRestSec; else s.nextRestSec = v })
  const nextRestRow = <Row icon="timer" iconTint="var(--teal)" title={t('Rest before the next exercise')} accessory="chevron"
    subtitle={t('After the last set of an exercise, while you walk to the next machine.')}
    value={nextAll === null ? t('Like the work sets') : nextAll > 0 ? fmtRest(nextAll) : t('No timer')}
    onClick={() => menuSheet({
      title: t('Rest before the next exercise'),
      items: [
        { icon: 'timer', label: t('Like the work sets'), on: nextAll === null, onClick: () => setNext(null) },
        { icon: 'pause', label: t('No timer'), on: nextAll === 0, onClick: () => setNext(0) },
        { icon: 'clock', label: t('Pick a time'), on: nextAll > 0, onClick: () => durationSheet({
          title: t('Rest before the next exercise'), value: nextAll > 0 ? nextAll : 120, max: REST_MAX, off: t('No timer'),
          onDone: v => setNext(v > 0 ? v : 0),
        }) },
      ],
    })} />

  const pages = {
    modules: () => <ModulesPage />,
    watches: () => <Section>{WATCH_PAGES.filter(id => pageVisible(id, ctx)).map(id => <Row key={id} icon={PAGES[id].icon} iconTint={PAGES[id].tint}
      title={t(PAGES[id].title)} accessory="chevron" onClick={() => open(id)} />)}</Section>,
    watch: () => <WatchSettingsPage />,
    integrations: () => <IntegrationsPage android={android} ios={ios} />,
    trainer: () => <MyTrainerPage />,
    // The phone's health store (#200, #544): its switches, moved here from Data & backup in 1.4.4.
    'apple-health': () => <HealthPage key="apple-health" S={S} toast={toast} android={false} />,
    'health-connect': () => <HealthPage key="health-connect" S={S} toast={toast} android />,
    wear: () => <WearSettingsPage />,
    garmin: () => <GarminSettingsPage />,
    zepp: () => <ZeppSettingsPage />,
    gym: () => <GymReminderPage />,
    network: () => <NetworkLogPage />,
    voice: () => <VoiceSettings />,
    live: () => <LiveWidgetSettings />,
    'live-custom': () => <LiveWidgetCustomise />,
    'gym-find': () => <GymFindPage />,
    'gym-edit': () => <GymEditPage />,
    ...workoutSettingsPages({ nav, S, update, wakeOK, orient, setOrient, android, canVibrate, on, layout, open, restRow, restPauseRow, warmupRestRow, nextRestRow }),

    reminders: () => <>
      <NotificationsCard S={S} update={update} toast={toast} />
      {MOBILE && gymReminder && <Section footer={t('A nudge when you walk into your gym.')}>
        <Row icon="mapPin" iconTint="var(--green)" title={t('Gym reminder')} value={gymOn ? t('On') : t('Off')} accessory="chevron" onClick={() => nav('/settings/gym')} />
      </Section>}
       {/* Settings → Reminders → Sounds (components/ReminderSounds.jsx): the Android app only. */}
      {MOBILE && android && <ReminderSounds gym={!!gymReminder} />}
    </>,

    plan: () => <>
      <Section>
        {/* Fixed Week (S.week) or Rotation (the live queue, lib/queue.js + lib/rotation.js).
            Derived from the queue, never stored. */}
        <Row icon="repeat" iconTint="var(--orange)" title={t('How you train')}>
          {externalQ
            ? <span className="small dim">{t('Rotation')} · {t('Externally managed')}</span>
            : <Segmented className="seg-inline"
                options={[{ value: 'week', label: t('Fixed Week') }, { value: 'rotation', label: t('Rotation') }]}
                value={mode} onChange={setScheduleMode} />}
        </Row>
        {/* Rotation chosen with no loop running yet: the loop is built on Plan. */}
        {mode === 'rotation' && !liveQ && <Row icon="calendar" iconTint="var(--orange)" title={t('Build your loop in Plan')}
          accessory="chevron" onClick={() => nav('/plan')} />}
        {/* A loop has no week of its own: this is the count Home's "2 of 4 left this week" uses
            for it (#753, lib/week-left.js). Off says nothing. */}
        {mode === 'rotation' && !externalQ && <SelectRow icon="target" iconTint="var(--green)" title={t('Workouts per week')}
          value={weekTargetOf(S) || 0} onChange={v => update(s => { s.weekTarget = v || null })}
          options={[{ value: 0, label: t('Off'), subtitle: t('No weekly countdown on Home.') },
            ...[1, 2, 3, 4, 5, 6, 7].map(n => ({ value: n, label: String(n) }))]} />}
        {/* Monday, Sunday or Saturday (#1216): the Plan list, the Home strip, the calendar grid and every "this
            week" total follow it. Stored as a getDay() index (see lib/format.js). */}
        <Row icon="calendar" iconTint="var(--orange)" title={t('Week starts on')}>
          <Segmented className="seg-inline"
            options={[{ value: MONDAY, label: t('Monday') }, { value: SUNDAY, label: t('Sunday') }, { value: SATURDAY, label: t('Saturday') }]}
            value={weekStartOf(S)} onChange={v => update(s => { s.weekStart = v })} />
        </Row>
      </Section>
      <Section>
        {/* The target range of weekly sets for each main muscle (lib/muscle-targets.js). */}
        <Row icon="slider" iconTint="var(--teal)" title={t('Weekly sets per muscle')} subtitle={t('The range each muscle aims for')} accessory="chevron" onClick={muscleTargetsSheet} />
        <Row icon="clipboard" iconTint="var(--green)" title={t('Load starter plan')} accessory="chevron" onClick={starterPlanSheet} />
      </Section>
    </>,

    units: () => <>
      <Section>
        <SelectRow
          icon="globe" iconTint="var(--blue)" title={t('Language')}
          value={lang} onChange={v => update(s => { s.lang = v; s.langAuto = false })}
          options={languageOptions()}
        />
        {ctx.nameLang && <>
          <Row icon="globe" iconTint="var(--purple)" title={t('English exercise names')}
            subtitle={t('Show the English name in parentheses next to the translated one.')}>
            <Switch checked={S.enParens?.[baseLang(lang)] ?? true}
              disabled={S.enOnly?.[baseLang(lang)] === true}
              onChange={v => update(s => { s.enParens = { ...(s.enParens || {}), [baseLang(lang)]: v } })} />
          </Row>
          <Row icon="globe" iconTint="var(--purple)" title={t('English names only')}
            subtitle={t('Replace the translated names with the original English ones.')}>
            <Switch checked={S.enOnly?.[baseLang(lang)] === true}
              onChange={v => update(s => { s.enOnly = { ...(s.enOnly || {}), [baseLang(lang)]: v } })} />
          </Row>
        </>}
      </Section>
      <Section footer={t('Switching the unit offers to convert every stored weight.')}>
        <Row icon="scale" iconTint="var(--teal)" title={t('Weight unit')}>
          <Segmented className="seg-inline"
            options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
            value={S.unit} onChange={v => switchUnit(v)} />
        </Row>
        {/* Display only: one decimal reads fine for plate-loadable numbers, two for anyone whose
            per-side figure lands on .25 or .75, or who loads microplates (issue #139). Nothing is
            stored or rounded differently; lib/format.js fmtNum just prints what is already there. */}
        <Row icon="ruler" iconTint="var(--teal)" title={t('Weight decimals')} subtitle={t('How precisely weights are shown.')}>
          <Segmented className="seg-inline"
            options={[{ value: 1, label: t('0.5') }, { value: 2, label: t('0.25') }]}
            value={S.wdec === 2 ? 2 : 1} onChange={v => update(s => { s.wdec = v })} />
        </Row>
        {/* One step for every exercise (lib/weight-step.js): Automatic is each lift's own default
            (2.5 kg, 5 for the legs). Kept per unit, like the plates. An exercise's own Step still
            wins; "Apply to all exercises" clears those after asking, naming how many change. */}
        <SelectRow icon="steps" iconTint="var(--teal)" title={t('Weight step')} sheetTitle={t('Weight step')}
          value={profileStep(S) ?? 0}
          onChange={v => update(s => { s.wstep = { ...(s.wstep || {}), [S.unit === 'lb' ? 'lb' : 'kg']: v > 0 ? v : 0 } })}
          options={[{ value: 0, label: t('Automatic'), subtitle: t('Each lift steps by its usual amount, a bigger one for legs.') },
            ...STEPS[S.unit === 'lb' ? 'lb' : 'kg'].map(v => ({ value: v, label: fmtStepLabel(v, S.unit) }))]} />
        {(() => {
          const step = profileStep(S)
          const n = step ? stepOverrides(S, step) : 0
          if (!n) return null
          return <Row icon="repeat" iconTint="var(--teal)" title={t('Apply to all exercises')}
            subtitle={tn('{0} exercise has a step of its own.', '{0} exercises have a step of their own.', n)} accessory="chevron"
            onClick={() => confirmSheet({
              title: t('Use {0} for every exercise?', fmtStepLabel(step, S.unit)),
              message: tn('{0} exercise in your routines changes to it. You can still give any of them its own step later.',
                '{0} exercises in your routines change to it. You can still give any of them its own step later.', n),
              confirmText: t('Apply to all'),
              onConfirm: () => {
                update(s => { Object.assign(s, applyStepToAll(s)) })
                toast(tn('{0} exercise now steps by {1}.', '{0} exercises now step by {1}.', n, fmtStepLabel(step, S.unit)))
              },
            })} />
        })()}
        {/* Cardio speed (Discord "miles per hour"). Unlike the weight unit this converts nothing:
            speeds stay stored in km/h and only what is shown and typed follows it (lib/speed.js).
            Until chosen it follows the weight unit, so a profile in pounds already reads mph. */}
        <Row icon="figureRun" iconTint="var(--teal)" title={t('Speed unit')}>
          <Segmented className="seg-inline"
            options={[{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]}
            value={speedUnitOf(S)} onChange={v => update(s => { s.speedUnit = v })} />
        </Row>
        {/* Which formula turns a set into an estimated 1RM (Discord, #155): the exercise page,
            the 1RM chart and records all follow it. Formula names are people, not words. */}
        <SelectRow icon="chart" iconTint="var(--teal)" title={t('1RM formula')}
          value={formulaOf(S)} onChange={v => update(s => { s.oneRmFormula = v })}
          options={[
            { value: 'epley', label: 'Epley', subtitle: t('The common one. A bit generous at higher reps.') },
            { value: 'brzycki', label: 'Brzycki', subtitle: t('More conservative above five reps.') },
            { value: 'lombardi', label: 'Lombardi', subtitle: t('Generous, especially at high reps.') },
            { value: 'oconner', label: FORMULA_NAMES.oconner, subtitle: t('The most conservative of the classics.') },
            { value: 'mayhew', label: 'Mayhew' },
            { value: 'wathan', label: 'Wathan' },
            { value: 'lander', label: 'Lander' },
            { value: 'weighted', label: t('Blend of all'), subtitle: t('Averages seven formulas and reads your RIR when you log it.') },
          ]} />
        {/* Gross volume for people comparing with other apps (#719). Off is the app's own rule,
            work sets only; on, every screen that shows a volume counts done warm-ups too
            (lib/history.js sessionVolume). Records and progression never read warm-ups. */}
        <Row icon="sunrise" iconTint="var(--teal)" title={t('Count warm-ups in volume')}
          subtitle={t('Handy when you compare with another app. Records ignore warm-ups either way.')}>
          <Switch aria-label={t('Count warm-ups in volume')} checked={S.volumeWarmups === true}
            onChange={v => update(s => { s.volumeWarmups = v })} />
        </Row>
        {/* #794: a pull-up session otherwise reads 0 kg. On, volume adds the nearest weigh-in times
            the lift's share (lib/bw-load.js); records and progression keep the logged load. */}
        <Row icon="scale" iconTint="var(--teal)" title={t('Count body weight in bodyweight lifts')}
          subtitle={t('Pull-ups, dips and push-ups add your nearest weigh-in to their volume. Records stay as logged.')}>
          <Switch aria-label={t('Count body weight in bodyweight lifts')} checked={S.volumeBodyweight === true}
            onChange={v => update(s => { s.volumeBodyweight = v })} />
        </Row>
        {/* Sex and year of birth, read only by the strength levels (lib/strength-level.js). */}
        {on('strength') && <Row icon="person" iconTint="var(--teal)" title={t('About you')} subtitle={t('For your strength levels')} accessory="chevron" onClick={aboutYouSheet} />}
        {/* #859: a day can hold several weigh-ins. Which one is the day's number for the chart, the
            trend, the goal line, widgets, Wrapped and the Coach (lib/weigh-ins.js). Morning is the
            default: it is the weight worth comparing from one day to the next. */}
        {on('body') && <SelectRow icon="scale" iconTint="var(--teal)" title={t('Daily weigh-in value')}
          value={dailyModeOf(S)} onChange={v => update(s => { s.bwDaily = v; settleAll(s, v) })}
          options={[
            { value: 'first', label: t('Morning (first)'), subtitle: t('Before breakfast is the one to compare.') },
            { value: 'avg', label: t('Average'), subtitle: t('Every weigh-in of the day counts the same.') },
            { value: 'last', label: t('Last'), subtitle: t('The most recent one of the day.') },
          ]} />}
      </Section>
    </>,

    equipment: () => <EquipmentCard S={S} update={update} />,

    look: () => <>
      <Section footer={DEMO || MOBILE || !user ? undefined : t('synced with your profile')}>
        <SelectRow icon="moon" iconTint="var(--indigo)" title={t('Theme')}
          value={appearanceSetting(S)}
          options={[
            { value: 'dark', label: t('Dark') },
            { value: 'light', label: t('Light') },
            { value: 'system', label: t('System') },
          ]}
          onChange={value => update(s => { s.theme = value; delete s.exerciseHighlight })} />
        <div className="lrow" style={{ flexWrap: 'wrap', rowGap: 12, paddingBottom: 14 }}>
          <span className="lrow-i" style={{ '--tint': 'var(--purple)' }}><Icon name="palette" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('Accent color')}</span></span>
          <span className="lrow-v">{accentLabel(S)}</span>
          <AccentSwatches S={S} update={update} />
        </div>
        {/* The little pictures in the app (the streak flame, medals and freezes):
            Gruntz's own icons by default, which follow the accent and the theme, or the phone's
            emoji for those who like them (components/Glyph.jsx). Synced like the theme. */}
        <Row icon="sparkles" iconTint="var(--orange)" title={t('Icons')} subtitle={t('The flame, the medals and friends.')}>
          <Segmented className="seg-inline"
            options={[{ value: 'mixit', label: 'Gruntz' }, { value: 'emoji', label: t('Emoji') }]}
            value={S.icons === 'emoji' ? 'emoji' : 'mixit'}
            onChange={v => update(s => { if (v === 'emoji') s.icons = 'emoji'; else delete s.icons })} />
        </Row>
        {/* Your own streak flame and freeze, over either choice above (components/StreakIconPicker.jsx). */}
        {on('motivation') && <StreakIconRows />}
        {/* How forgiving the streak is (components/StreakRule.jsx), from the moment it is saved. */}
        {on('motivation') && <StreakRuleRow />}
        {on('motivation') && <StreakExcuseRow />}
        {/* Sauna, ice bath, massage (lib/recovery-sessions.js): off, they leave the streak alone. */}
        {on('motivation') && <Row icon="sparkles" iconTint="var(--teal)" title={t('Recovery counts for the streak')}
          subtitle={t('A week with only a sauna or an ice bath keeps the streak going.')}>
          <Switch aria-label={t('Recovery counts for the streak')} checked={S.recoveryStreak === true}
            onChange={v => update(s => { if (v) s.recoveryStreak = true; else delete s.recoveryStreak })} />
        </Row>}
        {/* Runs, rides, matches (lib/activities.js): off, they leave the streak alone. */}
        {on('motivation') && <Row icon="figureRun" iconTint="var(--blue)" title={t('Sport counts for the streak')}
          subtitle={t('A week with only a run or a padel match keeps the streak going.')}>
          <Switch aria-label={t('Sport counts for the streak')} checked={S.activityStreak === true}
            onChange={v => update(s => { if (v) s.activityStreak = true; else delete s.activityStreak })} />
        </Row>}
        {/* Motion and text size (lib/display-prefs.js): this device only, like the app icon. */}
        <DisplayRows />
        {/* The home-screen icon: the phone's own, not synced; in the phone app only. */}
        
        {/* Figure used for the muscle map. */}
        <Row icon="figureStrength" iconTint="var(--teal)" title={t('Body diagram')}>
          <Segmented
            className="seg-inline"
            options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]}
            value={S.body === 'female' ? 'female' : 'male'}
            onChange={v => update(s => { s.body = v })}
          />
        </Row>
      </Section>
      <Section title={t('On Home')}>
        {/* The gym check-in's own switch moved to Settings → Modules (1.4.4, lib/modules.js). */}
        {/* NFC stickers (components/Nfc.jsx): only where the phone or the browser can write one. */}
        {nfcOK && on('checkin') && <Row icon="nfc" iconTint="var(--blue)" title={t('Set up an NFC sticker')}
          subtitle={t('Tap it at the gym to start your workout or show your code.')} accessory="chevron" onClick={nfcStickerSheet} />}
        {/* Siri & Shortcuts / Assistant (components/VoiceShortcuts.jsx): the phone app only. */}
        {MOBILE && platformNow() && <Row icon="chat" iconTint="var(--purple)" title={voiceRowTitle()}
          subtitle={platformNow() === 'android' ? t('Start a workout or log your weight from the app icon.') : t('Start a workout or log your weight by voice.')} accessory="chevron" onClick={voiceShortcutsSheet} />}
        {/* Which cards Home and Stats show, folded or in which order (components/PageLayout.jsx, #1119). */}
        <Row icon="layout" iconTint="var(--blue)" title={t('Customize')} value={t('Home')} accessory="chevron" onClick={() => layoutSheet('home')} />
        <Row icon="layout" iconTint="var(--blue)" title={t('Customize')} value={t('Stats')} accessory="chevron" onClick={() => layoutSheet('stats')} />
        {/* The Home summary is optional; hiding it leaves weight logging, history and Stats intact. */}
        {on('body') && <Row icon="scale" iconTint="var(--green)" title={t('Body weight')}
          subtitle={t('Show the body weight card on Home.')}>
          <Switch checked={S.showWeightCard !== false} onChange={v => update(s => { s.showWeightCard = v })} />
        </Row>}
        {/* A small card when a muscle is still recovering or has been left out a while
            (lib/recovery-hint.js). One at a time, and it can be put away for the day. */}
        {on('health') && <Row icon="figureStrength" iconTint="var(--green)" title={t('Recovery tips')}
          subtitle={t('A small hint on Home about what has rested and what is still recovering.')}>
          <Switch aria-label={t('Recovery tips')} checked={S.recoveryHint !== false} onChange={v => update(s => { setRecoveryHint(s, v) })} />
        </Row>}
        {/* Three goals a month on Home, sized to how you train (lib/challenges.js). Off: no card,
            no Stats progress; badges already earned stay on the shelf. */}
        {/* Monday's Your week and the 1st's Your month (lib/recap.js). On unless switched off. */}
        {on('motivation') && <Row icon="chart" iconTint="var(--purple)" title={t('Week and month recap')}
          subtitle={t('A small card when a new week or month starts: what the last one added up to.')}>
          <Switch aria-label={t('Week and month recap')} checked={S.recap !== false} onChange={v => update(s => { s.recap = v; if (v) s.recapSeen = null })} />
        </Row>}
        <WrappedBodyRow S={S} update={update} />
        {/* This week's sets for the muscle with the most room, under the streak (components/WeeklySets.jsx). */}
        <Row icon="figureStrength" iconTint="var(--teal)" title={t('Weekly sets on Home')}
          subtitle={t('The muscle with the most room left this week, under your streak.')}>
          <Switch aria-label={t('Weekly sets on Home')} checked={S.homeMuscleSets === true} onChange={v => update(s => { s.homeMuscleSets = v })} />
        </Row>
        {on('motivation') && <Row icon="target" iconTint="var(--orange)" title={t('Monthly challenges')}
          subtitle={t('Three goals a month on Home, sized to how you train.')}>
          <Switch aria-label={t('Monthly challenges')} checked={S.monthlyChallenges !== false} onChange={v => update(s => { s.monthlyChallenges = v; if (v) s.challengesHidden = null })} />
        </Row>}
        {/* The bar at the top that says the app is offline, kept local, or not synced (#369, #330).
            Here and not under Server & sync, which a phone kept local never shows. Switching it on
            also brings back the no-server line its × hid (#454). */}
        {!DEMO && <Row icon="cloud" iconTint="var(--blue)" title={t('Show connection status')}
          subtitle={t('Off: the bar at the top is hidden. A dot on Home still warns when syncing is stuck.')}>
          <Switch checked={S.connStatus !== false} onChange={v => update(s => { s.connStatus = v; if (v) s.connLocal = true })} />
        </Row>}
      </Section>
    </>,

    data: () => <>
      <Section title={t('Back up')}>
        <Row icon="share" iconTint="var(--blue)" title={t('Export backup (JSON)')} subtitle={hasMedia ? t('Without photos and videos') : undefined} accessory="chevron" onClick={doExport} tour="data-export" />
        {hasMedia && <Row icon="share" iconTint="var(--blue)" title={t('Export with photos & videos (.zip)')} accessory="chevron" onClick={doExportZip} />}
        {/* One row per set for spreadsheets and other apps (#647); our own importer reads it back. */}
        <Row icon="share" iconTint="var(--green)" title={t('Export as spreadsheet (CSV)')} subtitle={t('Workouts, body weight and measurements')} accessory="chevron" onClick={csvExportSheet} tour="data-csv" />
      </Section>
      <Section title={t('Bring data in')}>
        <Row icon="download" iconTint="var(--teal)" title={t('Import backup')} accessory="chevron" onClick={() => fileRef.current.click()} tour="data-import" />
        <Row icon="download" iconTint="var(--teal)" title={t('Import from another app')}
          subtitle={t('Strong, Hevy, FitNotes, Liftosaur, Fitbod, StrongLifts, JEFIT and more, or body weight from Apple Health')}
          accessory="chevron" onClick={() => importRef.current.click()} tour="data-apps" />
        {!offline && <Row icon="key" iconTint="var(--teal)" title={t('Import from Hevy')}
          subtitle={t('Pull your history with a Hevy Pro API key')}
          accessory="chevron" onClick={importFromHevy} />}
      </Section>
      {hasMedia && <Section><MediaRow /></Section>}
      <Section>
        {/* The log only (components/DeleteWorkouts.jsx): routines, settings and body data stay. */}
        <Row icon="trash" iconTint="var(--orange)" title={t('Delete workouts only')} subtitle={t('Routines, settings and body data stay.')}
          accessory="chevron" onClick={() => deleteWorkoutsSheet({ onBackup: doExport, signedIn: !!user })} />
        <Row icon="trash" iconTint="var(--red)" title={t('Reset everything')} danger onClick={resetEverything} />
      </Section>
      <input ref={fileRef} type="file" accept=".json,.zip,application/json,application/zip" style={{ display: 'none' }} onChange={doImport} />
      {/* Reset after reading so picking the same file twice still fires onChange. */}
      <input ref={importRef} type="file" accept=".csv,.xml,.json,text/csv,text/xml,application/json" style={{ display: 'none' }}
        onChange={ev => { const f = ev.target.files[0]; if (f) importFromApp(f); ev.target.value = '' }} />
    </>,

    about: () => <>
      <Section>
        <Row icon="info" iconTint="var(--grey)" title={t('Version')} value={'v' + __APP_VERSION__} />
      </Section>
      {/* The notes the app showed once after this update (components/WhatsNew.jsx), to read again. */}
      <Section>
        <Row icon="sparkles" iconTint="var(--orange)" title={t('What’s new in this version')} accessory="chevron"
          onClick={() => openWhatsNew()} />
      </Section>
      {import.meta.env.VITE_MIXIT_SUPPORT_URL && <Section>
        <Row icon="flag" title={t('Report a problem')} accessory="chevron"
          onClick={() => void requestNative('help',{topic:'support'}).catch(() => {})} />
      </Section>}
      {/* What this copy of the app sent where since it started (lib/net-log.js), phone app only. */}
      {MOBILE && <Section>
        <NetworkLogRow />
      </Section>}
      {/* Tutorials (components/Tour.jsx): the tour from the top, and the four short guided runs
          its closing card offers. Not over a running workout: the tour's practice session and the
          tutorials' copies would have to stand in for the real one. */}
      <Section title={t('Tutorials')}>
        <Row icon="lightbulb" iconTint="var(--yellow)" title={t('Show the tour again')} subtitle={t('A one-minute walk around the app')} accessory="chevron"
          onClick={() => (useStore.getState().S.active ? toast(t('Finish your workout first, then the tour is all yours.')) : startTour())} />
        {TUTORIALS.map(f => {
          const [title, sub] = TUTORIAL_COPY[f]()
          return <Row key={f} icon={TUTORIAL_ICON[f]} iconTint="var(--yellow)" title={title} subtitle={sub} accessory="chevron"
            value={tutorialDone(f) ? t('Done') : null}
            onClick={() => (useStore.getState().S.active ? toast(t('Finish your workout first, then the tour is all yours.')) : startTour(null, f))} />
        })}
      </Section>
      {/* "Add to Home screen": not inside the phone app, and not once it is installed. Safari's
          Share menu only on Apple (an iPad says Macintosh too); Windows and Linux get Chrome's
          install icon instead of an iPhone tip. */}
      {!MOBILE && !standalone() && <Section title={t('Tip')}>
        <Row icon="share" iconTint="var(--blue)"
          title={IS_ANDROID ? t('In Chrome: ⋮ menu → Add to Home screen') : APPLE_UA ? t('In Safari: Share → Add to Home Screen') : t('In Chrome or Edge: the install icon in the address bar')}
          subtitle={t('to install Gruntz as a full-screen app.') + ' ' + (user && !user.deviceLocal ? t('Your data syncs with your profile. Sign in anywhere and it’s there.') : t('Guest data stays on this device, so export a backup now and then!'))} />
      </Section>}
      {/* The version, where the support template tells people to look for it. On the phone
          build there is no address bar and no about box, so without this there is no way to tell
          which build you are running, or whether an update actually installed. */}
      <div className="dim small sp-version">
        Gruntz v{__APP_VERSION__}<br />
        {import.meta.env.VITE_MIXIT_PRIVACY_URL && <>
          <a href={import.meta.env.VITE_MIXIT_PRIVACY_URL} onClick={event => { event.preventDefault(); void requestNative('help',{topic:'policy'}).catch(() => {}) }}><span>{t('Privacy policy')}</span></a><br />
        </>}
        <a href="legal/index.html" onClick={e => { e.preventDefault(); showNotices() }}><span>{t('Licenses and notices')}</span></a><br />
        <a href="https://github.com/DuarteSantos8/openGym" onClick={event => { event.preventDefault(); void requestNative('help',{topic:'source'}).catch(() => {}) }}><span>Original openGym source code</span></a><br />
        <a href="https://gruntzfit.com/terms-of-use" onClick={event => { event.preventDefault(); void requestNative('help',{topic:'terms'}).catch(() => {}) }}><span>{t('Terms of use')}</span></a><br />
        <a href="legal/movekit-license.txt" onClick={e => { e.preventDefault(); showNotices(true) }}><span>MoveKit</span></a>
      </div>
    </>,

    account: () => <SettingsAccount ctx={ctx} />,
  }

  /* ---------------- a page ---------------- */
  if (page && pages[page]) {
    const parent = PAGES[page].parent
    return <div className="narrow" ref={body}>
      <div className="sp-nav">
        {/* Named by what it says ("Settings", "Workout"), so a voice command for the visible
            word finds it; the chevron is hidden from assistive tech. */}
        <button className="sp-back" data-tour="sp-back" data-back={((window.history.state?.idx || 0) > 0 ? pathBefore() : null) || (parent ? '/settings/' + parent : '/settings')} onClick={back}>
          <Icon name="chevronLeft" /><span>{parent ? t(PAGES[parent].title) : t('Settings')}</span>
        </button>
        <h1 className="sp-title">{t(PAGES[page].title)}</h1>
      </div>
      {pages[page]()}
    </div>
  }

  /* ---------------- the root ---------------- */
  return <SettingsRoot ctx={ctx} preview={preview} open={open} user={user} sync={sync} entryKey={entryKey}
    home={() => nav('/home')} go={(hit) => {
      if (hit.page === 'coach') { nav('/coach/setup'); return }
      if (hit.route) { nav(hit.route); return }
      nav('/settings/' + hit.page, hit.isPage ? undefined : { state: hit.via ? { find: hit.title, via: hit.via } : { find: hit.title } })
    }} />
}


export { pickRestSound, RestSoundSheet, RestKindSheet } from './SettingsCards.jsx'
