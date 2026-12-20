import { useEffect, useId, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { hasGruntzPro, useGruntzPro } from '../lib/gruntz-pro.js'
import { exportGruntzCloudCopy } from '../lib/gruntz-cloud-export.js'
import { t } from '../lib/i18n.js'
import { confirmSheet } from '../sheets.jsx'
import { Row, Section, Switch } from './ui.jsx'

const scope = 'This device will send completed workouts and notes, routines, training plans, custom exercises and your food diary to Gruntz. Your diary includes notes, foods, recipes, saved meals, meal plans and supplements.'
const privateData = 'Sync excludes active workouts, photos, health readings, weigh-ins, body measurements, Coach chats and device preferences.'

function syncStatus(sync, enabled, pro) {
  if (!enabled) return pro ? 'Off on this device.' : 'Off. Turn on with Gruntz Pro.'
  if (!pro) return 'Paused. Changes stay on this device until Pro is active again.'
  if (sync?.lastError?.status === 402) return 'Paused. Restore purchases below to verify your Pro access.'
  switch (sync?.status) {
    case 'offline': return 'Offline. Changes are saved here until you reconnect.'
    case 'auth': return 'Sign in to Gruntz again to resume sync.'
    case 'error': return 'Sync failed. Your changes are saved here. Try again.'
    case 'pending': return 'Waiting to sync changes.'
    case 'held': return 'Sync is waiting for your account setup.'
    case 'ok': return sync.lastSynced ? 'Up to date.' : 'Waiting for the first sync.'
    default: return 'Waiting to sync.'
  }
}

const progress = {
  on: 'Starting cloud sync…', off: 'Turning off sync…', sync: 'Syncing…',
  export: 'Preparing your cloud copy…', remove: 'Deleting the cloud copy…',
}
const failures = {
  on: 'Could not start cloud sync. Check your connection and try again.',
  off: 'Could not turn off sync. Please try again.',
  sync: 'Could not sync. Your changes are saved on this device.',
  export: 'Could not export the cloud copy. Please try again.',
  remove: 'Could not confirm deletion. Check your connection and try again.',
}

// Mounted only for signed-in Gruntz device accounts, keyed by account. Only a tap
// may initiate a cloud operation. Reading status never requests a backup.
export default function GruntzCloudSync({ uid }) {
  const description = useId()
  const enabled = useStore(s => !!s.cloudSyncEnabled)
  const sync = useStore(s => s.sync)
  const pro = useGruntzPro() && hasGruntzPro(uid)
  const [busy, setBusy] = useState(null)
  const [feedback, tell] = useState('')
  const working = useRef(false)
  const lifetime = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [uid])

  const current = () => {
    const user = useStore.getState().user
    return lifetime.current && !lifetime.current.signal.aborted && user?.id === uid && user.gruntz && user.deviceLocal
  }
  const run = async action => {
    if (working.current || !current()) return
    if ((action === 'on' || action === 'sync') && !hasGruntzPro(uid)) return
    working.current = true
    setBusy(action)
    tell('')
    const store = useStore.getState()
    try {
      let message = ''
      if (action === 'export') {
        const saved = await exportGruntzCloudCopy(uid, lifetime.current.signal)
        message = saved ? 'Cloud copy exported.' : 'There is no saved cloud copy for this account.'
      } else if (action === 'remove') {
        // The store disables sync first, invalidates outstanding writes and drops the
        // cloud revision on success. It never resets the device's training state.
        await store.deleteCloudBackup()
        message = 'Cloud copy deleted. Your records are still on this device.'
      } else if (action === 'sync') await store.syncNow()
      else {
        await store.setCloudSyncEnabled(action === 'on')
        if (action === 'off') message = 'Sync is off here. Any saved cloud copy stays in your account.'
      }
      if (current()) tell(message)
    } catch (error) {
      if (current()) {
        const denied = error?.status === 402 && (action === 'on' || action === 'sync')
        tell(error?.status === 401 ? t('Sign in to Gruntz again.') : denied ? 'Check your Pro access below.' : failures[action])
      }
    } finally {
      working.current = false
      if (current()) setBusy(null)
    }
  }

  const toggle = on => {
    if (!on) return run('off')
    confirmSheet({
      title: 'Turn on cloud sync?',
      message: scope + ' Changes from other devices using this account will merge here. ' + privateData,
      confirmText: 'Turn on sync', onConfirm: () => run('on'),
    })
  }
  const remove = () => confirmSheet({
    title: 'Delete the saved cloud copy?',
    message: 'This turns off sync here and permanently removes this account’s backup from Gruntz. Your records stay on this device. Other devices with sync on can create a new cloud copy.',
    danger: true, confirmText: 'Delete cloud copy', onConfirm: () => run('remove'),
  })

  const last = sync?.lastSynced && new Date(sync.lastSynced)
  const showLast = last instanceof Date && Number.isFinite(last.getTime())
  return <Section title="Cloud sync" footer="Sync backs up completed workouts, training plans and your food diary to Gruntz. You can turn it off separately on each device.">
    <Row icon="cloud" iconTint="var(--blue)" title="Sync across devices" subtitle={<>
      <span id={description} role="status">{busy ? progress[busy] : syncStatus(sync, enabled, pro)}</span>
      {showLast && <><br />Last sync <time dateTime={last.toISOString()}>{last.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></>}
    </>}>
      <Switch aria-describedby={description} checked={enabled} disabled={!!busy || (!pro && !enabled)} onChange={toggle} />
    </Row>
    {enabled && pro && <Row icon="reset" iconTint="var(--acc)" title={t('Sync now')} onClick={busy ? undefined : () => run('sync')} />}
    <Row icon="download" iconTint="var(--teal)" title="Export saved cloud copy"
      subtitle="Download your last backup as JSON, even after Pro ends." onClick={busy ? undefined : () => run('export')} />
    <Row icon="trash" iconTint="var(--red)" title="Delete cloud copy" danger onClick={busy ? undefined : remove} />
    {feedback && <p className="sect-f" role="status">{feedback}</p>}
  </Section>
}
