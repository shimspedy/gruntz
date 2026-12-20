'use client'
// The settings pages. The root (settings/page.tsx) lists them; settings/[page] renders one.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { SwipeRow } from '@/components/SwipeRow'
import { ImportPage } from './ImportPage'
import { IS_LOCAL } from '@/lib/client/local'
import { saveFromApi } from '@/lib/client/saveFile'
import { MixitCoachShare } from '@/components/MixitCoachShare'
import { PhoneBackup } from './PhoneBackup'
import { LookPage, NotificationsPage, TodaySettingsPage, StatsSettingsPage } from './personal'
import { usePatchMe } from './usePatchMe'
import { PlanPage } from './plan'
import { countryCodes } from '@/lib/offCountry'
import { NumberInput, Row, Section, Segmented, SelectRow, Sheet, Stepper, Switch, toast, errorText } from '@/components/ui'
import { LOCALES } from '@/i18n'
import { MEAL_TINT, mealIcon, nutrientIcon } from '@/lib/client/icons'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addPasskey, deviceLabel, passkeyAssertion, passkeyCancelled, passkeysSupported } from '@/lib/client/passkey'
import { addDays, localISO } from '@/lib/client/format'
import { ActivityRings } from '@/components/ActivityRings'
import { ALL_SWATCHES, MAX_RINGS, RING_COLORS, RING_METRICS, isHexColor, ringColor, userRings, type RingConf, type RingColor, type RingMetric } from '@/lib/client/rings'
import type { Targets } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import { ALLERGENS } from '@/lib/allergens'
import { DEFAULT_DAY_TARGETS, balanceWeek, weekBalance } from '@/lib/dayTargets'
import { intlLocale } from '@/i18n/locales'

export const PAGES = {
  fasting: { title: 'fast.title', icon: 'moon', tint: 'var(--purple)' },
  targets: { title: 'settings.targets', icon: 'target', tint: 'var(--green)' },
  rings: { title: 'rings.title', icon: 'circle', tint: 'var(--rc-coral)' },
  notifications: { title: 'notif.title', icon: 'bell', tint: 'var(--red)' },
  meals: { title: 'settings.meals', icon: 'utensils', tint: 'var(--orange)' },
  plan: { title: 'mplan.title', icon: 'calendar', tint: 'var(--green)', parent: 'meals' },
  general: { title: 'settings.general', icon: 'globe', tint: 'var(--teal)' },
  look: { title: 'look.title', icon: 'moon', tint: 'var(--indigo)' },
  // a page under Look & Today: its back button goes there, and the settings root does not list it
  today: { title: 'today.custom.title', icon: 'house', tint: 'var(--orange)', parent: 'look' },
  stats: { title: 'stats.custom.title', icon: 'chartLine', tint: 'var(--teal)', parent: 'look' },
  photos: { title: 'settings.ai', icon: 'sparkles', tint: 'var(--purple)' },
  data: { title: 'settings.data', icon: 'lock', tint: 'var(--blue)' },
  import: { title: 'import.title', icon: 'download', tint: 'var(--indigo)' },
} as const satisfies Record<string, { title: MessageKey; icon: string; tint: string; parent?: string }>
export type PageId = keyof typeof PAGES

export { usePatchMe }

export function SettingsPageBody({ page }: { page: PageId }) {
  switch (page) {
    case 'fasting':
      return <FastingPage />
    case 'targets':
      return <TargetsPage />
    case 'rings':
      return <RingsPage />
    case 'meals':
      return <MealsPage />
    case 'plan':
      return <PlanPage />
    case 'general':
      return <GeneralPage />
    case 'look':
      return <LookPage />
    case 'today':
      return <TodaySettingsPage />
    case 'stats':
      return <StatsSettingsPage />
    case 'notifications':
      return <NotificationsPage />
    case 'photos':
      return <PhotosPage />
    case 'data':
      return <DataPage />
    case 'import':
      return <ImportPage />
  }
}

// ------------------------------------------------------------------ targets --

/** `current` includes a training/rest day adjustment; `base` is what the person set (edit that one) */
type TargetsResp = { current: Targets | null; base?: Targets | null; history: { effectiveFrom: string; targets: Targets }[] }

function TargetsPage() {
  const { t, user } = useApp()
  const r = useApi<TargetsResp>('/api/v1/me/targets')
  return (
    <>
      {r.data ? <TargetsForm key={JSON.stringify(r.data.base ?? r.data.current)} current={r.data.base ?? r.data.current} kj={user.energyUnit === 'kj'} /> : <div className="sect-b skeleton mb-5" style={{ height: 330 }} />}
      {r.data && <DayTargetsSection base={r.data.base ?? r.data.current} />}
      {r.data && <MealSplitSection base={r.data.base ?? r.data.current} />}
      <Section>
        <Row icon="sparkles" tint="var(--green)" title={t('settings.recalc')} subtitle={t('settings.recalcHint')} chevron href="/welcome?step=goal&from=settings" />
        <Row icon="info" tint="var(--grey)" title={t('how.title')} subtitle={t('how.rowHint')} chevron href="/how" />
      </Section>
      {r.data && r.data.history.length > 1 && (
        <Section title={t('settings.targetsHistory')}>
          {[...r.data.history].reverse().slice(0, 8).map((h) => (
            <TargetHistoryRow key={h.effectiveFrom} from={h.effectiveFrom} targets={h.targets} />
          ))}
        </Section>
      )}
    </>
  )
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]

/** Training days get more (mostly carbs), rest days a little less; the week stays the same. */
function DayTargetsSection({ base }: { base: Targets | null }) {
  const { t, fmt, user } = useApp()
  const patch = usePatchMe()
  const c = user.settings.dayTargets ?? DEFAULT_DAY_TARGETS
  const set = (next: Partial<typeof c>) => patch({ settings: { dayTargets: { ...c, ...next } } }).then(() => invalidate('/api/v1/me/targets', '/api/v1/analytics/'))
  const perWeek = c.source === 'weekdays' ? c.weekdays.length : user.settings.profile?.trainingDays ?? 3
  const restLess = perWeek > 0 && perWeek < 7 ? Math.round((c.extraKcal * perWeek) / (7 - perWeek)) : 0
  const dayName = (d: number, weekday: 'short' | 'long' = 'short') => new Intl.DateTimeFormat(intlLocale(user.locale), { weekday, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 9, 18 + d)))
  const custom = c.source === 'custom'
  const perDay = Array.from({ length: 7 }, (_, i) => c.perDay?.[i] ?? 0)
  const off = weekBalance(perDay)
  const sources = [{ value: 'opengym' as const, label: <span className="text-[0.8125rem]">Gruntz</span> }, { value: 'weekdays' as const, label: <span className="text-[0.8125rem]">{t('dayT.weekdays')}</span> }, { value: 'custom' as const, label: <span className="text-[0.8125rem]">{t('dayT.custom')}</span> }]
  return (
    <section className="sect">
      <span className="sect-t">{t('dayT.title')}</span>
      <div className="sect-b">
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="dumbbell" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('dayT.enable')}</span><span className="lrow-s">{t('dayT.enableHint')}</span></span>
          <Switch checked={c.enabled} onChange={(v) => void set({ enabled: v })} label={t('dayT.enable')} disabled={!base?.energy} />
        </div>
        {c.enabled && (
          <>
            <div className="lrow !flex-wrap gap-y-2">
              <span className="lrow-m"><span className="lrow-t">{t('dayT.source')}</span></span>
              <div style={{ width: sources.length > 2 ? '100%' : 230 }}>
                <Segmented value={c.source} onChange={(v) => void set({ source: v })} label={t('dayT.source')} options={sources} />
              </div>
            </div>
            {custom &&
              WEEKDAYS.map((d) => (
                <div key={d} className="lrow">
                  <span className="lrow-m">
                    <span className="lrow-t">{dayName(d, 'long')}</span>
                    <span className="lrow-s num">{fmt.energy((base?.energy ?? 0) + perDay[d])}</span>
                  </span>
                  <div style={{ width: 170 }}>
                    <Stepper value={perDay[d]} onChange={(v) => void set({ perDay: perDay.map((x, i) => (i === d ? Math.round(v ?? 0) : x)) })} step={50} min={-1500} max={1500} unit="kcal" ariaLabel={dayName(d, 'long')} />
                  </div>
                </div>
              ))}
            {custom && off !== 0 && (
              <div className="px-3.5 py-3">
                <button className="btn sm" onClick={() => void set({ perDay: balanceWeek(perDay) })}>{t('dayT.balance')}</button>
              </div>
            )}
            {!custom && c.source === 'weekdays' && (
              <div className="lrow !flex-wrap gap-y-2">
                <span className="lrow-m"><span className="lrow-t">{t('dayT.days')}</span></span>
                <div className="chips !flex-wrap w-full">
                  {WEEKDAYS.map((d) => (
                    <button key={d} className={'chip' + (c.weekdays.includes(d) ? ' on' : '')} aria-pressed={c.weekdays.includes(d)} onClick={() => void set({ weekdays: c.weekdays.includes(d) ? c.weekdays.filter((x) => x !== d) : [...c.weekdays, d] })}>
                      {dayName(d)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!custom && <div className="lrow">
              <span className="lrow-m"><span className="lrow-t">{t('dayT.extra')}</span></span>
              <div style={{ width: 170 }}><Stepper value={c.extraKcal} onChange={(v) => v && void set({ extraKcal: Math.round(v) })} step={50} min={50} max={1000} unit="kcal" ariaLabel={t('dayT.extra')} /></div>
            </div>}
          </>
        )}
      </div>
      <div className="sect-f">
        {!base?.energy ? t('dayT.needEnergy') : c.enabled && custom ? (off === 0 ? t('dayT.customFit') : t(off > 0 ? 'dayT.customOver' : 'dayT.customUnder', { kcal: fmt.num(Math.abs(off)) })) : c.enabled ? t('dayT.summary', { plus: fmt.num(c.extraKcal), minus: fmt.num(restLess), n: perWeek }) : t('dayT.off')}
      </div>
    </section>
  )
}

/** The usual way people spread a day, by slot id; other slots share what is left. */
const SPLIT_DEFAULT: Record<string, number> = { breakfast: 25, lunch: 35, dinner: 30, snacks: 10 }

/** A share of the day's energy per meal, so lunch shows "520 of 600 kcal". */
function MealSplitSection({ base }: { base: Targets | null }) {
  const { t, fmt, user } = useApp()
  const patch = usePatchMe()
  const slots = user.settings.mealSlots
  const fallback = () => {
    const known = slots.filter((s) => SPLIT_DEFAULT[s.id] !== undefined)
    if (known.length === slots.length) return Object.fromEntries(slots.map((s) => [s.id, SPLIT_DEFAULT[s.id]]))
    const each = Math.floor(100 / slots.length / 5) * 5
    return Object.fromEntries(slots.map((s, i) => [s.id, i === 0 ? 100 - each * (slots.length - 1) : each]))
  }
  const c = user.settings.mealSplit ?? { enabled: false, pct: fallback() }
  const set = (next: Partial<typeof c>) => patch({ settings: { mealSplit: { ...c, ...next } } })
  const sum = slots.reduce((a, s) => a + (c.pct[s.id] ?? 0), 0)
  return (
    <section className="sect">
      <span className="sect-t">{t('split.title')}</span>
      <div className="sect-b">
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="utensils" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('split.enable')}</span><span className="lrow-s">{t('split.enableHint')}</span></span>
          <Switch checked={c.enabled} onChange={(v) => void set({ enabled: v, pct: Object.keys(c.pct).length ? c.pct : fallback() })} label={t('split.enable')} disabled={!base?.energy} />
        </div>
        {c.enabled &&
          slots.map((s) => (
            <div key={s.id} className="lrow">
              <span className="lrow-m"><span className="lrow-t">{s.name}</span>{base?.energy ? <span className="lrow-s num">{fmt.energy(Math.round((base.energy * (c.pct[s.id] ?? 0)) / 100))}</span> : null}</span>
              <div style={{ width: 150 }}><Stepper value={c.pct[s.id] ?? 0} onChange={(v) => void set({ pct: { ...c.pct, [s.id]: Math.max(0, Math.min(100, Math.round(v ?? 0))) } })} step={5} min={0} max={100} unit="%" ariaLabel={s.name} /></div>
            </div>
          ))}
      </div>
      <div className="sect-f">{!base?.energy ? t('dayT.needEnergy') : c.enabled ? (sum === 100 ? t('split.ok') : t('split.sum', { pct: sum })) : t('split.off')}</div>
    </section>
  )
}

function TargetHistoryRow({ from, targets }: { from: string; targets: Targets }) {
  const { t, fmt } = useApp()
  const parts = [targets.energy !== undefined ? fmt.energy(targets.energy) : null, targets.protein !== undefined ? `${fmt.num(targets.protein, 0)} g ${t('nutrient.protein')}` : null].filter(Boolean)
  return <Row title={t('settings.since', { date: fmt.date(from, { day: 'numeric', month: 'long', year: 'numeric' }) })} subtitle={parts.join(' · ') || '–'} />
}

/** Protein / carbs / fat as a share of energy, in percent. */
const MACRO_PRESETS = [
  { id: 'balanced', p: 25, c: 45, f: 30 },
  { id: 'highProtein', p: 35, c: 35, f: 30 },
  { id: 'lowCarb', p: 30, c: 25, f: 45 },
  { id: 'keto', p: 25, c: 5, f: 70 },
]

const TARGET_FIELDS: [keyof Targets, string][] = [
  ['energy', 'kcal'],
  ['protein', 'g'],
  ['carbohydrate', 'g'],
  ['fat', 'g'],
  ['fibre', 'g'],
  ['sugars', 'g'],
  ['sodium', 'mg'],
  ['water', 'ml'],
]

function TargetsForm({ current, kj }: { current: Targets | null; kj: boolean }) {
  const { t, fmt, user } = useApp()
  const rings = userRings(user)
  const dot = (k: string) => {
    const r = rings.find((x) => x.metric === k)
    return r ? ringColor(r.color) : 'var(--grey)'
  }
  const conv = (v: number | undefined) => (v === undefined ? null : kj ? Math.round(v * 4.184) : v)
  const initial = Object.fromEntries(TARGET_FIELDS.map(([k]) => [k, k === 'energy' ? conv(current?.energy) : k === 'water' && current?.water ? fmt.fromMl(current.water) : (current?.[k] ?? null)])) as Record<string, number | null>
  const [vals, setVals] = useState(initial)
  const today = localISO()
  const [from, setFrom] = useState(today)
  const [busy, setBusy] = useState(false)
  const dateRef = useRef<HTMLInputElement>(null)
  // protein and fat per kg of body weight instead of grams: the weekly check-in keeps them in step with the weight
  const patchMe = usePatchMe()
  const savedPk = user.settings.macroPerKg ? { protein: user.settings.macroPerKg.protein ?? 2, fat: user.settings.macroPerKg.fat ?? 0.8 } : null
  const [pk, setPk] = useState<{ protein: number; fat: number } | null>(savedPk)
  // your own split in % (#15), applied like a preset: grams from today's energy target
  const [own, setOwn] = useState<{ p: number | null; c: number | null; f: number | null } | null>(null)
  const ownSum = own ? (own.p ?? 0) + (own.c ?? 0) + (own.f ?? 0) : 0
  const applySplit = (energy: number, p: number, c: number, f: number) =>
    setVals((v) => ({ ...v, protein: Math.round((energy * p) / 400 / 5) * 5, carbohydrate: Math.round((energy * c) / 400 / 5) * 5, fat: Math.round((energy * f) / 900) }))
  const dirty = JSON.stringify(vals) !== JSON.stringify(initial) || from !== today || JSON.stringify(pk) !== JSON.stringify(savedPk)
  async function save() {
    const targets: Record<string, number> = {}
    for (const [k, v] of Object.entries(vals)) if (v !== null) targets[k] = k === 'energy' && kj ? v / 4.184 : k === 'water' ? Math.round(fmt.toMl(v)) : v
    setBusy(true)
    try {
      await api('/api/v1/me/targets', { method: 'PUT', body: { effectiveFrom: from, targets } })
      if (JSON.stringify(pk) !== JSON.stringify(savedPk)) await patchMe({ settings: { macroPerKg: pk } })
      invalidate('/api/v1/me/targets', '/api/v1/analytics/', '/api/v1/checkin')
      toast(t('common.saved'))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  // macros as a share of the energy goal (4 / 4 / 9 kcal per g), and whether they add up to it
  const kcal = vals.energy ? (kj ? vals.energy / 4.184 : vals.energy) : null
  const macroKcal = { protein: (vals.protein ?? 0) * 4, carbohydrate: (vals.carbohydrate ?? 0) * 4, fat: (vals.fat ?? 0) * 9 }
  const macroSum = macroKcal.protein + macroKcal.carbohydrate + macroKcal.fat
  const share = (k: keyof typeof macroKcal) => (kcal && vals[k] ? Math.round((macroKcal[k] / kcal) * 100) : null)
  const off = kcal && vals.protein && vals.carbohydrate && vals.fat ? Math.round(macroSum - kcal) : null
  // lifters think in grams of protein per kg of body weight: show it next to the grams
  const recentW = useApi<{ items: { date: string; weightKg: number }[] }>(`/api/v1/body-weights?from=${addDays(today, -60)}&to=${today}`)
  const lastKg = recentW.data?.items.length ? recentW.data.items[recentW.data.items.length - 1].weightKg : null
  const perKg = lastKg && vals.protein ? vals.protein / lastKg : null
  const r5 = (v: number) => Math.round(v / 5) * 5
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v * 10) / 10))
  /** grams from the per-kg values; carbohydrate takes what is left of the energy */
  const fromPk = (next: { protein: number; fat: number }, energyKcal: number | null) => {
    if (!lastKg) return {}
    const protein = r5(next.protein * lastKg)
    const fat = r5(next.fat * lastKg)
    return { protein, fat, ...(energyKcal ? { carbohydrate: r5(Math.max(0, (energyKcal - protein * 4 - fat * 9) / 4)) } : {}) }
  }
  const togglePk = (on: boolean) => {
    if (!on) return setPk(null)
    if (!lastKg) return
    const next = { protein: clamp(vals.protein ? vals.protein / lastKg : 2, 0.5, 4), fat: clamp(vals.fat ? vals.fat / lastKg : 0.8, 0.3, 2.5) }
    setPk(next)
    setVals((v) => ({ ...v, ...fromPk(next, kcal) }))
  }
  const setPkField = (k: 'protein' | 'fat', v: number | null) => {
    if (!pk || v === null) return
    const next = { ...pk, [k]: k === 'protein' ? Math.min(4, v) : Math.min(2.5, v) }
    setPk(next)
    if (next[k] >= (k === 'protein' ? 0.5 : 0.3)) setVals((s) => ({ ...s, ...fromPk(next, kcal) }))
  }
  const setField = (k: string, v: number | null) =>
    setVals((s) => {
      const out = { ...s, [k]: v }
      // with per-kg macros a new energy target moves the carbs, protein and fat stay
      if (pk && k === 'energy' && v) Object.assign(out, fromPk(pk, kj ? v / 4.184 : v))
      return out
    })
  const fromLabel = from === today ? t('common.today') : from === addDays(today, -1) ? t('common.yesterday') : fmt.date(from, { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <>
      <section className="sect" id="targets">
        <div className="sect-b">
          {TARGET_FIELDS.map(([k, u]) => (
            <Fragment key={k}>
            {k === 'protein' && (
              <div className="lrow">
                <span className="lrow-m"><span className="lrow-t">{t('perKg.enable')}</span><span className="lrow-s">{lastKg ? t('perKg.hint', { kg: fmt.weight(lastKg) }) : t('perKg.needWeight')}</span></span>
                <Switch checked={!!pk} onChange={togglePk} label={t('perKg.enable')} disabled={!lastKg && !pk} />
              </div>
            )}
            {k === 'protein' && kcal && !pk ? (
              <div className="lrow !flex-wrap gap-y-2">
                <span className="lrow-m"><span className="lrow-s">{t('preset.hint')}</span></span>
                <div className="chips !flex-wrap w-full">
                  {MACRO_PRESETS.map((p) => (
                    <button key={p.id} className="chip" onClick={() => applySplit(kcal, p.p, p.c, p.f)}>
                      {t(`preset.${p.id}` as MessageKey)} <span className="dim">{p.p}/{p.c}/{p.f}</span>
                    </button>
                  ))}
                  <button className={'chip' + (own ? ' on' : '')} aria-expanded={!!own} onClick={() => setOwn(own ? null : { p: 30, c: 40, f: 30 })}>{t('preset.own')}</button>
                </div>
                {own && (
                  <div className="flex flex-wrap items-center gap-2 w-full">
                    {(['p', 'c', 'f'] as const).map((k) => (
                      <span key={k} className="inline-flex items-center gap-1">
                        <NumberInput className="t-in num !w-[64px]" value={own[k]} onChange={(v) => setOwn((o) => (o ? { ...o, [k]: v } : o))} ariaLabel={t(k === 'p' ? 'nutrient.protein' : k === 'c' ? 'nutrient.carbohydrate' : 'nutrient.fat') + ' %'} />
                        <span className="t-u">% {t(k === 'p' ? 'nutrient.protein' : k === 'c' ? 'nutrient.carbohydrate' : 'nutrient.fat')}</span>
                      </span>
                    ))}
                    <button className="btn tinted sm" disabled={ownSum !== 100} onClick={() => own && applySplit(kcal, own.p ?? 0, own.c ?? 0, own.f ?? 0)}>{ownSum === 100 ? t('preset.apply') : t('preset.sum', { pct: ownSum })}</button>
                  </div>
                )}
              </div>
            ) : null}
            <label className="lrow t-row" htmlFor={'t-' + k}>
              <span className="meal-i" style={{ '--tint': dot(k) } as React.CSSProperties}><Icon name={nutrientIcon(k)} /></span>
              <span className="lrow-m"><span className="lrow-t">{t(`nutrient.${k}` as MessageKey)}</span></span>
              {pk && (k === 'protein' || k === 'fat') ? (
                <>
                  <NumberInput id={'t-' + k} className="t-in num" value={pk[k]} onChange={(v) => setPkField(k, v)} placeholder="–" ariaLabel={`${t(`nutrient.${k}` as MessageKey)} (g/kg)`} />
                  <span className="t-u">g/kg</span>
                  <span className="t-pct num">{vals[k] !== null ? `${fmt.num(vals[k]!, 0)} g` : ''}</span>
                </>
              ) : (
                <>
                  <NumberInput id={'t-' + k} className="t-in num" value={vals[k]} onChange={(v) => setField(k, v)} placeholder="–" ariaLabel={`${t(`nutrient.${k}` as MessageKey)} (${k === 'energy' && kj ? 'kJ' : k === 'water' ? fmt.volumeUnit : u})`} />
                  <span className="t-u">{k === 'energy' && kj ? 'kJ' : k === 'water' ? fmt.volumeUnit : u}</span>
                  {(k === 'protein' || k === 'carbohydrate' || k === 'fat') && <span className="t-pct num">{share(k) !== null ? `${share(k)} %` : ''}</span>}
                </>
              )}
            </label>
            </Fragment>
          ))}
        </div>
        {pk ? <div className="sect-f">{t('perKg.follows')}</div> : perKg !== null && <div className="sect-f">{t('settings.proteinPerKg', { v: fmt.num(perKg, 1) })}</div>}
        {off !== null && (
          <div className={'sect-f' + (Math.abs(off) > (kcal ?? 0) * 0.08 ? ' !text-[var(--orange-t)]' : '')}>
            {Math.abs(off) <= (kcal ?? 0) * 0.08 ? t('settings.macrosFit', { kcal: fmt.num(Math.round(macroSum)) }) : t(off > 0 ? 'settings.macrosOver' : 'settings.macrosUnder', { kcal: fmt.num(Math.abs(off)) })}
          </div>
        )}
      </section>
      <section className="sect">
        <div className="sect-b">
          <div className="lrow">
            <span className="lrow-i" style={{ '--tint': 'var(--red)' } as React.CSSProperties}><Icon name="calendar" /></span>
            <span className="lrow-m"><span className="lrow-t">{t('settings.targetsFrom')}</span></span>
            <span className="pill-date">
              {fromLabel}
              <input
                ref={dateRef}
                type="date"
                value={from}
                max={addDays(today, 365)}
                aria-label={t('settings.targetsFrom')}
                onClick={(e) => {
                  try {
                    ;(e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()
                  } catch {}
                }}
                onChange={(e) => e.target.value && setFrom(e.target.value)}
              />
            </span>
          </div>
        </div>
        <div className="sect-f">{from < today ? t('settings.targetsPast') : t('settings.targetsHint')}</div>
      </section>
      <div className={'save-bar' + (dirty ? ' show' : '')}>
        <button className="btn primary" onClick={save} disabled={busy || !dirty}>{t('common.save')}</button>
      </div>
    </>
  )
}

// -------------------------------------------------------------------- rings --

const PREVIEW_FILL = [0.82, 0.64, 0.9, 0.5]

function RingsPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  const rings = userRings(user)
  const save = (next: RingConf[]) => patch({ settings: { rings: next } })
  const label = (m: RingMetric) => (m === 'supplements' ? t('tab.supplements') : t(`nutrient.${m}` as MessageKey))
  const set = (i: number, p: Partial<RingConf>) => save(rings.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const move = (i: number, d: -1 | 1) => {
    const next = [...rings]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    save(next)
  }
  const free = RING_METRICS.filter((m) => !rings.some((r) => r.metric === m))
  const freeColor: RingColor = RING_COLORS.find((c) => !rings.some((r) => r.color === c)) ?? 'slate'
  return (
    <>
      <div className="rings-preview">
        <ActivityRings size={170} rings={rings.map((r, i) => ({ value: PREVIEW_FILL[i], goal: 1, color: ringColor(r.color) }))} />
        <ol className="rings-legend">
          {rings.map((r) => (
            <li key={r.metric}><i style={{ background: ringColor(r.color) }} />{label(r.metric)}</li>
          ))}
        </ol>
      </div>
      {rings.map((r, i) => (
        <section key={r.metric} className="sect ring-card">
          <div className="sect-b p-3.5">
            <div className="flex items-center gap-2 mb-3">
              <span className="ring-dot" style={{ background: ringColor(r.color) }} />
              <span className="font-semibold flex-1">{t('rings.ringN', { n: i + 1 })} · {label(r.metric)}</span>
              <button className="iconbtn !w-8 !h-8 !bg-surface-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('rings.outward')}><Icon name="chevronLeft" style={{ transform: 'rotate(90deg)' }} /></button>
              <button className="iconbtn !w-8 !h-8 !bg-surface-2" disabled={i === rings.length - 1} onClick={() => move(i, 1)} aria-label={t('rings.inward')}><Icon name="chevronDown" /></button>
              <button className="iconbtn !w-8 !h-8 !bg-surface-2 !text-[var(--red)]" disabled={rings.length <= 1} onClick={() => save(rings.filter((_, j) => j !== i))} aria-label={t('common.delete')}><Icon name="minus" /></button>
            </div>
            <div className="ring-metrics" role="radiogroup" aria-label={t('rings.goal')}>
              {RING_METRICS.map((m) => {
                const taken = m !== r.metric && rings.some((x) => x.metric === m)
                return (
                  <button key={m} role="radio" aria-checked={m === r.metric} disabled={taken} className={'chip' + (m === r.metric ? ' on' : '')} onClick={() => set(i, { metric: m })}>
                    {label(m)}
                  </button>
                )
              })}
            </div>
            <div className="ring-swatches" role="radiogroup" aria-label={t('rings.colour')}>
              {ALL_SWATCHES.map((c) => (
                <button key={c} role="radio" aria-checked={c === r.color} aria-label={t(`rings.colour.${c}` as MessageKey)} className={'swatch' + (c === r.color ? ' on' : '')} style={{ '--sw': ringColor(c) } as React.CSSProperties} onClick={() => set(i, { color: c })} />
              ))}
              {/* your own colour, like openGym's accent */}
              <label className={'swatch swatch-own' + (isHexColor(r.color) ? ' on' : '')} style={isHexColor(r.color) ? ({ '--sw': r.color } as React.CSSProperties) : undefined} title={t('rings.colour.own')}>
                <input type="color" aria-label={t('rings.colour.own')} value={isHexColor(r.color) ? r.color : '#ff3b30'} onChange={(e) => set(i, { color: e.target.value as RingColor })} />
              </label>
            </div>
          </div>
        </section>
      ))}
      {rings.length < MAX_RINGS && free.length > 0 && (
        <Section>
          <button className="lrow tap acc" onClick={() => save([...rings, { metric: free[0], color: freeColor }])}>
            <span className="lrow-i"><Icon name="plus" /></span>
            <span className="lrow-t">{t('rings.add')}</span>
          </button>
        </Section>
      )}
      <p className="small muted px-1 mb-6">{t('rings.hint', { n: MAX_RINGS })}</p>
    </>
  )
}

function FastingPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  return (
    <>
      <Section title={t('fast.title')}>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--purple)' } as React.CSSProperties}><Icon name="moon" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('fast.setting')}</span><span className="lrow-s">{t('fast.settingHint')}</span></span>
          <Switch checked={!!user.settings.fasting?.enabled} onChange={(v) => patch({ settings: { fasting: { goalHours: 16, startedAt: null, past: [], ...user.settings.fasting, enabled: v } } })} label={t('fast.setting')} />
        </div>
        {user.settings.fasting?.enabled && (
          <div className="lrow !block">
            <p className="small muted">{t('fast.care')} <a className="text-acc-ink" href="https://findahelpline.com" target="_blank" rel="noreferrer noopener">{t('fast.careLink')}</a></p>
          </div>
        )}
        {user.settings.fasting?.enabled && (
          <div className="lrow !flex-wrap">
            <span className="lrow-m"><span className="lrow-t">{t('fast.goal')}</span></span>
            <div style={{ width: 230 }}>
              <Segmented value={String(user.settings.fasting.goalHours)} onChange={(v) => patch({ settings: { fasting: { ...user.settings.fasting!, goalHours: Number(v) } } })} options={['12', '14', '16', '18', '20'].map((h) => ({ value: h, label: <span className="text-[0.8125rem]">{h} h</span> }))} />
            </div>
          </div>
        )}
      </Section>
    </>
  )
}

// -------------------------------------------------------------------- meals --

function MealsPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  const [slots, setSlots] = useState(user.settings.mealSlots)
  const dirty = JSON.stringify(slots) !== JSON.stringify(user.settings.mealSlots)
  return (
    <>
      <Section>
        <SettingsLink id="plan" value={user.settings.mealPlan?.length ? String(user.settings.mealPlan.length) : undefined} subtitle={t('mplan.sub')} />
      </Section>
      <Section footer={t('settings.mealsHint')}>
        {slots.map((s, i) => (
          <div key={s.id} className="lrow">
            <span className="lrow-i" style={{ '--tint': MEAL_TINT[mealIcon(s.id, s.name)] } as React.CSSProperties}><Icon name={mealIcon(s.id, s.name)} /></span>
            <input className="t-name" value={s.name} onChange={(e) => setSlots((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} aria-label={t('common.name')} />
            <button className="iconbtn !bg-transparent !text-[var(--red)]" disabled={slots.length <= 1} onClick={() => setSlots((x) => x.filter((_, j) => j !== i))} aria-label={t('common.delete')}><Icon name="minus" /></button>
          </div>
        ))}
        <button className="lrow tap acc" onClick={() => setSlots((x) => [...x, { id: `meal_${Date.now().toString(36)}`, name: t('settings.addMeal') }])} disabled={slots.length >= 10}>
          <span className="lrow-i"><Icon name="plus" /></span>
          <span className="lrow-t">{t('settings.addMeal')}</span>
        </button>
      </Section>
      <div className={'save-bar' + (dirty ? ' show' : '')}>
        <button className="btn primary" disabled={!dirty || slots.some((s) => !s.name.trim())} onClick={() => patch({ settings: { mealSlots: slots.map((s) => ({ ...s, name: s.name.trim() })) } }).then(() => toast(t('common.saved')))}>
          {t('common.save')}
        </button>
      </div>
    </>
  )
}

// ------------------------------------------------------------------ general --

/** Countries in the person's language, sorted by name (for the Open Food Facts country) */
function countryOptions(locale: string) {
  const names = new Intl.DisplayNames([locale], { type: 'region' })
  return countryCodes()
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))
}

function GeneralPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  return (
    <>
      <Section title={t('settings.language')}>
        {LOCALES.map((l) => (
          <Row key={l.id} title={l.name} onClick={() => patch({ locale: l.id })}>
            {user.locale === l.id && <span className="text-acc-ink text-[1.125rem]"><Icon name="check" /></span>}
          </Row>
        ))}
      </Section>
      <section className="sect">
        <span className="sect-t">{t('allergen.title')}</span>
        <div className="sect-b">
          <div className="lrow !flex-wrap gap-y-2">
            <div className="chips !flex-wrap w-full">
              {ALLERGENS.map((a) => {
                const on = user.settings.allergens?.includes(a) ?? false
                return (
                  <button key={a} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => patch({ settings: { allergens: on ? (user.settings.allergens ?? []).filter((x) => x !== a) : [...(user.settings.allergens ?? []), a] } })}>
                    {t(`allergen.${a}` as MessageKey).replace(/^./, (c) => c.toUpperCase())}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        <div className="sect-f">{t('allergen.hint')}</div>
      </section>
      <Section title={t('offc.title')} footer={t('offc.hint')}>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="mapPin" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('offc.country')}</span></span>
          <select className="field on2 !w-auto max-w-[52%]" value={user.settings.offCountry ?? ''} onChange={(e) => patch({ settings: { offCountry: e.target.value || null } })} aria-label={t('offc.country')}>
            <option value="">{t('offc.everywhere')}</option>
            {countryOptions(user.locale).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </div>
      </Section>
      <Section title={t('settings.units')}>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="scale" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('settings.unitSystem')}</span></span>
          <span style={{ width: 176 }}><Segmented value={user.unitSystem} onChange={(v) => patch({ unitSystem: v })} options={[{ value: 'metric', label: t('settings.metric') }, { value: 'imperial', label: t('settings.imperial') }]} /></span>
        </div>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="flame" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('settings.energy')}</span></span>
          <span style={{ width: 120 }}><Segmented value={user.energyUnit} onChange={(v) => patch({ energyUnit: v })} options={[{ value: 'kcal', label: 'kcal' }, { value: 'kj', label: 'kJ' }]} /></span>
        </div>
      </Section>
      <Section footer={t('settings.dayStartHint')}>
        <SelectRow
          icon="moon"
          tint="var(--indigo)"
          title={t('settings.dayStart')}
          value={user.settings.dayStartHour ?? 0}
          options={[0, 1, 2, 3, 4, 5, 6].map((h) => ({ value: h, label: h === 0 ? t('settings.dayStartMidnight') : `${String(h).padStart(2, '0')}:00` }))}
          onChange={(h) => patch({ settings: { dayStartHour: h } }).then(() => invalidate('/api/v1/'))}
        />
      </Section>
    </>
  )
}

// ------------------------------------------------------------------- photos --

function PhotosPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  const s = useApi<{ enabled: boolean; provider: string; model: string | null; thirdParty: boolean; available: boolean }>('/api/v1/ai/status')
  return (
    <>
      <section className="sect" id="ai">
        <div className="sect-b">
          <Row icon="sparkles" tint="var(--purple)" title={'Gruntz AI'} value={s.data ? (s.data.available ? t('settings.on') : t('settings.off')) : '…'} />
          <div className="lrow">
            <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="shield" /></span>
            <span className="lrow-m"><span className="lrow-t">{t('settings.aiConsent')}</span><span className="lrow-s">{s.data?.provider && t('settings.aiConsentHint', { provider: s.data.provider })}</span></span>
            <Switch checked={user.settings.aiPhotoConsent} disabled={!user.settings.aiPhotoConsent && !s.data?.enabled} onChange={(v) => void patch({ settings: { aiPhotoConsent: v } }).then(() => invalidate('/api/v1/ai/status'))} label={t('settings.aiConsent')} />
          </div>
          <SelectRow icon="clock" tint="var(--grey)" title={t('settings.retention')} value={user.settings.photoRetentionDays} onChange={(d) => patch({ settings: { photoRetentionDays: d } })} options={[0, 1, 7, 30].map((d) => ({ value: d, label: t(`settings.retention.${d}` as MessageKey) }))} />
        </div>
        <div className="sect-f">{user.settings.photoRetentionDays ? t('photo.retention.days', { n: user.settings.photoRetentionDays }) : t('photo.retention.none')}</div>
      </section>
    </>
  )
}

// --------------------------------------------------------------------- data --

const EXPORTS: { path: string; title: MessageKey; tint: string }[] = [
  { path: '/api/v1/me/export', title: 'settings.export', tint: 'var(--blue)' },
  { path: '/api/v1/me/export?format=csv&kind=diary', title: 'settings.exportCsvDiary', tint: 'var(--green)' },
  { path: '/api/v1/me/export?format=csv&kind=weights', title: 'settings.exportCsvWeights', tint: 'var(--green)' },
  { path: '/api/v1/me/export?format=csv&kind=intakes', title: 'settings.exportCsvIntakes', tint: 'var(--green)' },
  { path: '/api/v1/me/export?format=csv&kind=measurements', title: 'settings.exportCsvMeasurements', tint: 'var(--green)' },
  { path: '/api/v1/me/export?format=csv&kind=notes', title: 'settings.exportCsvNotes', tint: 'var(--green)' },
]

function DataPage() {
  const { t } = useApp()
  return (<>
      <PhoneBackup />
      <Section>
        {EXPORTS.map((x) => (
          // in the on-phone app a link to /api would leave the app: the file is handed over instead
          <Row key={x.path} icon="download" tint={x.tint} title={t(x.title)} {...(IS_LOCAL ? { onClick: () => void saveFromApi(x.path, 'gruntz-nutrition-export').catch((e) => toast(errorText(e, t), true)) } : { href: x.path })} />
        ))}
        <Row icon="shield" tint="var(--teal)" title={t('settings.privacy')} chevron href="/privacy" />
      </Section>
      <MixitCoachShare />
    </>
  )
}

export function SettingsLink({ id, value, subtitle }: { id: PageId; value?: React.ReactNode; subtitle?: string }) {
  const { t } = useApp()
  const p = PAGES[id]
  return (
    <Link className="lrow tap set-link" href={`/settings/${id}`}>
      <span className="lrow-i" style={{ '--tint': p.tint } as React.CSSProperties}><Icon name={p.icon} /></span>
      <span className="lrow-m">
        <span className="lrow-t">{t(p.title)}</span>
        {subtitle && <span className="lrow-s">{subtitle}</span>}
        {/* phones: the value moves under the title, so "Language & units" keeps one line (openGym P10) */}
        {value && !subtitle && <span className="lrow-s set-v-under">{value}</span>}
      </span>
      {value && <span className="lrow-v set-v-side">{value}</span>}
      <span className="lrow-c"><Icon name="chevronRight" /></span>
    </Link>
  )
}
