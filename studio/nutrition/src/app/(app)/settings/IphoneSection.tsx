'use client'
// Settings → iPhone app: only inside the openNutrition iPhone app (mobile/). Which server this phone
// talks to and the way to another one, and Apple Health (write only, a switch on this phone).
import { useState, useSyncExternalStore } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Section, Switch, toast } from '@/components/ui'
import { useHasPlugin } from '@/lib/client/native'
import { appleHealthEnabled, disableAppleHealth, enableAppleHealth, isHealthConnect } from '@/lib/client/appleHealth'

const noSubscribe = () => () => {}

export function IphoneSection() {
  const { t } = useApp()
  const health = useHasPlugin('OnHealth')
  const savedOn = useSyncExternalStore(noSubscribe, appleHealthEnabled, () => false)
  const [healthOn, setHealthOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  if (!health) return null
  const on = healthOn ?? savedOn
  // Android's Health Connect or Apple Health: the same switch, its own words
  const hc = isHealthConnect()
  const hk = (k: 'health' | 'healthHint' | 'healthOn' | 'healthDenied' | 'healthUnavailable') => (hc ? (`iphone.hc.${k}` as const) : (`iphone.${k}` as const))

  async function toggleHealth(v: boolean) {
    if (!v) {
      disableAppleHealth()
      setHealthOn(false)
      return
    }
    setBusy(true)
    try {
      const r = await enableAppleHealth()
      if (r === 'on') {
        setHealthOn(true)
        toast(t(hk('healthOn')))
      } else if (r === 'install') toast(t('iphone.hc.install'))
      else toast(t(r === 'denied' ? hk('healthDenied') : hk('healthUnavailable')), true)
    } catch {
      toast(t(hk('healthUnavailable')), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title={hc ? 'Health Connect' : 'Apple Health'} footer={t(hk('healthHint'))}>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--pink, #ff375f)' } as React.CSSProperties}><Icon name="heart" /></span>
          <span className="lrow-m"><span className="lrow-t">{t(hk('health'))}</span></span>
          <Switch checked={on} onChange={(v) => void toggleHealth(v)} label={t(hk('health'))} disabled={busy} />
        </div>
    </Section>
  )
}
