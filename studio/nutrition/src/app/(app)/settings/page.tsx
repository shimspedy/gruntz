'use client'
// Settings root: the account card and one row per page, each showing its current value so
// most questions are answered without opening anything.
import Link from 'next/link'
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Header, Row, Section } from '@/components/ui'
import { LOCALES } from '@/i18n'
import { pendingOps } from '@/lib/client/outbox'
import { api, useApi } from '@/lib/client/api'
import type { Targets } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import { SettingsLink } from './sections'
import { searchSettings } from './search'
import { remindersOn } from './personal'
import { accentId } from '@/lib/accent'
import { IphoneSection } from './IphoneSection'
import { IS_LOCAL } from '@/lib/client/local'
import { ringColor, userRings } from '@/lib/client/rings'

export default function SettingsPage() {
  const { t, user } = useApp()
  const targets = useApi<{ current: Targets | null }>('/api/v1/me/targets')
  const ai = useApi<{ enabled: boolean }>('/api/v1/ai/status')
  const [q, setQ] = useState('')
  const hits = searchSettings(q, t, { local: IS_LOCAL, admin: user.role === 'admin' })
  const searching = q.trim().length > 0
  return (
    <>
      <Header title={t('settings.title')} back={{ label: t('tab.today'), to: '/' }} />
      <div className="fb-search mb-4" role="search">
        <span className="fb-search-i"><Icon name="magnifier" /></span>
        <input className="field" type="search" inputMode="search" enterKeyHint="search" autoCapitalize="off" placeholder={t('settings.search')} aria-label={t('settings.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="fb-clear" onClick={() => setQ('')} aria-label={t('common.clear')}>
            <Icon name="xmark" />
          </button>
        )}
      </div>
      {searching && (
        <Section>
          {hits.map((h) => (
            <Row key={h.href + h.key} title={t(h.key)} subtitle={h.page ? t(h.page) : undefined} chevron href={h.href} />
          ))}
          {hits.length === 0 && <p className="p-4 muted text-center">{t('settings.searchNone', { q: q.trim() })}</p>}
        </Section>
      )}
      {!searching && <SettingsRoot cur={targets.data?.current} ai={ai.data} />}
    </>
  )
}

function SettingsRoot({ cur, ai }: { cur: Targets | null | undefined; ai: { enabled: boolean } | undefined }) {
  const { t, fmt, user } = useApp()
  return (
    <>
      <div className="acct" aria-label={t('settings.account')}>
        <span className="acct-av" aria-hidden="true">{user.displayName.trim().charAt(0).toUpperCase() || '?'}</span>
        <span className="lrow-m"><span className="acct-n">{user.displayName}</span><span className="lrow-s">Gruntz</span></span>
      </div>

      <Section>
        <SettingsLink id="targets" value={cur?.energy !== undefined ? fmt.energy(cur.energy) : t('settings.notSet')} />
        <SettingsLink id="fasting" />
        <SettingsLink id="rings" value={<RingDots />} />
        <SettingsLink id="meals" value={String(user.settings.mealSlots.length)} />
        <Row icon="pill" tint="var(--green)" title={t('tab.supplements')} chevron href="/supplements" />
      </Section>
      <Section>
        <SettingsLink id="notifications" value={remindersOn(user.settings) ? t('notif.count', { n: remindersOn(user.settings) }) : t('notif.none')} />
      </Section>
      <Section>
        <SettingsLink id="general" value={`${LOCALES.find((l) => l.id === user.locale)?.name ?? user.locale} · ${user.energyUnit === 'kj' ? 'kJ' : 'kcal'}`} />
        <SettingsLink id="look" />
        <SettingsLink id="photos" value={ai ? (ai.enabled ? t('settings.on') : t('settings.off')) : undefined} />
      </Section>

      <IphoneSection />
      <Section>
        <SettingsLink id="data" />
        <SettingsLink id="import" subtitle="MyFitnessPal · Cronometer · Lose It!" />
        <Row icon="sparkles" tint="var(--pink, #ff375f)" title={t('settings.rerunSetup')} chevron href="/welcome?from=settings" />
        <Row icon="info" tint="var(--grey)" title={t('settings.about')} chevron href="/about" />
      </Section>
      <p className="text-center small dim mb-6">{t('app.name')}{process.env.NEXT_PUBLIC_APP_VERSION && <> · {t('settings.version', { v: process.env.NEXT_PUBLIC_APP_VERSION })}</>}</p>
    </>
  )
}

function RingDots() {
  const { user } = useApp()
  return (
    <span className="inline-flex gap-1 align-middle">
      {userRings(user).map((r) => (
        <i key={r.metric} className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: ringColor(r.color) }} />
      ))}
    </span>
  )
}
