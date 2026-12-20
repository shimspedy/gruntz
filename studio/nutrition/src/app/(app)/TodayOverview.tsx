'use client'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { ActivityRings } from '@/components/ActivityRings'
import { Bar, Sheet } from '@/components/ui'
import { useApi } from '@/lib/client/api'
import type { Targets, Totals } from '@/lib/client/types'
import { addDays, PLAN_DAYS } from '@/lib/client/format'
import { useSwipeNav } from '@/lib/client/useSwipeNav'
import { nutrientIcon } from '@/lib/client/icons'
import { ringColor, ringSpecs, userRings, type RingMetric, type RingValues } from '@/lib/client/rings'
import type { MessageKey } from '@/i18n'
import type { NutrientCode } from '@/lib/nutrients/registry'

/** What each ring stands for, how far it is today, and the way to change them. */
function RingsExplained({ open, onClose, day }: { open: boolean; onClose: () => void; day: RingValues }) {
  const { t, fmt, user } = useApp()
  const conf = userRings(user)
  const fmtV = (m: RingMetric, v: number | undefined) =>
    v === undefined ? '?' : m === 'energy' ? fmt.energy(v) : m === 'water' ? fmt.litres(v) : m === 'supplements' ? String(v) : `${fmt.num(v, 0)} g`
  return (
    <Sheet open={open} onClose={onClose} title={t('rings.explainTitle')}>
      <p className="small muted mb-3">{t('rings.explainIntro')}</p>
      <section className="sect-b mb-3">
        {conf.map((r, i) => {
          const v = day.values[r.metric]
          const g = day.targets[r.metric]
          const pct = v !== undefined && g ? Math.round((v / g) * 100) : null
          return (
            <div key={r.metric} className="lrow">
              <span className="meal-i" style={{ '--tint': ringColor(r.color) } as React.CSSProperties}><Icon name={nutrientIcon(r.metric)} /></span>
              <span className="lrow-m">
                <span className="lrow-t">{t(i === 0 ? 'rings.outer' : i === conf.length - 1 ? 'rings.inner' : 'rings.middle')} · {r.metric === 'supplements' ? t('tab.supplements') : t(`nutrient.${r.metric}` as MessageKey)}</span>
                <span className="lrow-s num">{fmtV(r.metric, v)}{g ? ` / ${fmtV(r.metric, g)}` : ` · ${t('rings.noGoal')}`}</span>
              </span>
              {pct !== null && <span className="lrow-v num">{pct} %</span>}
            </div>
          )
        })}
      </section>
      <p className="small muted mb-4">{t('rings.explainFull')}</p>
      <Link href="/settings/rings" className="btn tinted" onClick={onClose}><Icon name="pencil" /> {t('rings.customise')}</Link>
    </Sheet>
  )
}

/** Limits rather than goals: going well past them is worth a colour. */
const CEILING = new Set<NutrientCode>(['energy', 'carbohydrate', 'fat', 'sugars', 'sodium'])

/**
 * Show "≥" only when a real share of the entries does not state the nutrient: one food without
 * fibre among twelve should not mark the whole day as incomplete.
 */
export function isPartial(totals: Totals, c: NutrientCode): boolean {
  if (totals.flags[c] !== 'partial') return false
  return (totals.missing[c] ?? 0) / Math.max(1, totals.count) >= 0.2
}

export function Overview({ totals, targets, doses, water }: { totals: Totals; targets: Targets | null; doses?: { due: number; taken: number }; water: number }) {
  const { t, fmt, user } = useApp()
  const conf = userRings(user)
  // an empty day is a real zero; "unknown" only when entries exist but none states the value
  const val = (c: NutrientCode) => (totals.count === 0 ? 0 : totals.totals[c])
  const eaten = val('energy')
  const goal = targets?.energy
  const remaining = goal && eaten !== undefined ? goal - eaten : null
  const day = {
    values: { energy: val('energy'), protein: val('protein'), carbohydrate: val('carbohydrate'), fat: val('fat'), fibre: val('fibre'), water, supplements: doses?.due ? doses.taken : undefined },
    targets: { energy: targets?.energy, protein: targets?.protein, carbohydrate: targets?.carbohydrate, fat: targets?.fat, fibre: targets?.fibre, water: targets?.water, supplements: doses?.due || undefined },
  }
  const [explain, setExplain] = useState(false)
  const stat = (c: RingMetric, color: string) => {
    const v = day.values[c]
    const g = day.targets[c]
    if (c === 'supplements')
      return (
        <div key={c} className="ov-stat" style={{ '--c': color } as React.CSSProperties}>
          <dt><Icon name="pill" /><span>{t('tab.supplements')}</span></dt>
          <dd className="ov-v num">{doses?.due ? <><b>{doses.taken}</b><span>/{doses.due}</span></> : <span>{t('rings.noneDue')}</span>}</dd>
        </div>
      )
    if (c === 'water')
      return (
        <div key={c} className="ov-stat" style={{ '--c': color } as React.CSSProperties}>
          <dt><Icon name="glass" /><span>{t('drinks.water')}</span></dt>
          <dd className="ov-v num"><b>{fmt.fromMl(water) === water ? fmt.num(water / 1000, 1) : fmt.num(fmt.fromMl(water), 0)}</b><span>{g ? `/${fmt.fromMl(g) === g ? fmt.num(g / 1000, 1) : fmt.num(fmt.fromMl(g), 0)}` : ''} {fmt.volumeUnit === 'ml' ? 'l' : 'fl oz'}</span></dd>
        </div>
      )
    const partial = isPartial(totals, c as NutrientCode)
    const over = !!g && v !== undefined && v > g * 1.1 && CEILING.has(c as NutrientCode)
    const n = (x: number) => (c === 'energy' ? fmt.energyNum(x) : fmt.num(x, 0))
    const unit = c === 'energy' ? fmt.energyUnit : 'g'
    return (
      <div key={c} className="ov-stat" style={{ '--c': color } as React.CSSProperties}>
        <dt><Icon name={nutrientIcon(c)} /><span>{c === 'carbohydrate' ? <abbr title={t('nutrient.carbohydrate')} className="no-underline">{t('nutrient.carbohydrateShort')}</abbr> : t(`nutrient.${c}` as MessageKey)}</span></dt>
        <dd className="ov-v num">
          <b className={over ? 'over' : undefined}>{v === undefined ? <span className="miss">?</span> : <>{partial && <span className="miss">≥</span>}{n(v)}</>}</b>
          <span>{g ? `/${n(g)}` : ''}{c === 'energy' ? '' : ` ${unit}`}</span>
        </dd>
      </div>
    )
  }
  const minor: NutrientCode[] = ['fibre', 'sugars', ...(user.settings.showMicronutrients as NutrientCode[])]
  return (
    <>
      <div className="flex items-center gap-6">
        <button type="button" onClick={() => setExplain(true)} aria-label={t('rings.explainTitle')} className="flex-none press rounded-full">
          <ActivityRings
            size={128}
            rings={ringSpecs(conf, day)}
            label={`${eaten !== undefined ? fmt.energy(eaten) : t('common.unknown')} ${t('dash.consumed')}${goal ? `, ${t('dash.goal')} ${fmt.energy(goal)}` : ''}`}
          />
        </button>
        <div className="flex-1 min-w-0">
          <div className="ov-big num">{remaining !== null ? fmt.energyNum(Math.abs(remaining)) : eaten !== undefined ? fmt.energyNum(eaten) : '?'}</div>
          <div className="small muted">{remaining !== null ? `${fmt.energyUnit} ${remaining >= 0 ? t('dash.remaining') : t('dash.over')}` : `${fmt.energyUnit} ${t('dash.consumed')}`}</div>
          {totals.flags.energy === 'estimated' && <div className="est small mt-1">{t('food.estimated')}</div>}
        </div>
      </div>
      <dl className="ov-stats" style={{ gridTemplateColumns: `repeat(${conf.length === 4 ? 2 : conf.length}, 1fr)` }}>
        {conf.map((r) => stat(r.metric, ringColor(r.color)))}
      </dl>
      {isPartial(totals, 'energy') && <p className="small miss mt-2">{t('dash.partial', { value: fmt.energyNum(eaten ?? 0), n: totals.missing.energy ?? 0 })}</p>}
      {!conf.some((r) => r.metric === 'fat') && (
      <div className="mt-4">
        <div className="flex justify-between text-[0.9375rem] mb-1.5">
          <span>{t('nutrient.fat')}</span>
          <span className="num">
            {val('fat') === undefined ? <span className="miss">{t('common.unknown')}</span> : <>{isPartial(totals, 'fat') && <span className="miss">≥ </span>}{fmt.num(val('fat')!, 0)}</>}
            <span className="muted">{targets?.fat ? ` / ${fmt.num(targets.fat, 0)} g` : ' g'}</span>
          </span>
        </div>
        <Bar value={val('fat') ?? 0} max={targets?.fat ?? (val('fat') || 1)} color="var(--fat)" label={t('nutrient.fat')} />
      </div>
      )}
      <details className="mt-3" data-noswipe>
        <summary className="small muted cursor-pointer select-none">{t('dash.details')}</summary>
        <dl className="mt-2 text-[0.9375rem]">
          {minor.map((c) => {
            const v = val(c)
            const g = c === 'fibre' || c === 'sugars' || c === 'sodium' ? targets?.[c] : undefined
            return (
              <div key={c} className="flex justify-between py-1.5 hair">
                <dt className="flex items-center gap-2"><Icon name={nutrientIcon(c)} className="dim" />{t(`nutrient.${c}` as MessageKey)}</dt>
                <dd className="num">
                  {v === undefined ? (
                    <span className="dim">{t('common.unknown')}</span>
                  ) : (
                    <>
                      {isPartial(totals, c) && <span className="miss" title={t('dash.legend.missing')}>≥ </span>}
                      {fmt.nutrient(c, v)}
                      {g ? <span className="muted"> / {fmt.nutrient(c, g)}</span> : null}
                    </>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      </details>
      <RingsExplained open={explain} onClose={() => setExplain(false)} day={day} />
    </>
  )
}

/** The week around the shown day, each day with its rings; tap to jump. */
export function WeekStrip({ date, today, onPick }: { date: string; today: string; onPick: (d: string) => void }) {
  const { fmt } = useApp()
  const start = addDays(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7))
  const r = useApi<{ days: (RingValues & { date: string })[] }>(`/api/v1/analytics/rings?from=${start}&to=${addDays(start, 6)}`)
  const conf = userRings(useApp().user)
  // swipe the strip for the week before or after (never past today)
  const strip = useRef<HTMLDivElement>(null)
  const lastDay = addDays(today, PLAN_DAYS)
  const later = addDays(date, 7) > lastDay ? lastDay : addDays(date, 7)
  useSwipeNav(strip, { onPrev: () => onPick(addDays(date, -7)), onNext: () => onPick(later), canNext: date < lastDay })
  return (
    <div className="wk-strip" role="tablist" ref={strip}>
      {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => {
        const day = r.data?.days.find((x) => x.date === d)
        return (
          <button
            key={d}
            role="tab"
            aria-selected={d === date}
            aria-label={fmt.date(d, { weekday: 'long', day: 'numeric', month: 'long' })}
            className={'wk-d' + (d === date ? ' on' : '') + (d === today ? ' today' : '')}
            disabled={d > lastDay}
            onClick={() => onPick(d)}
          >
            <span className="wk-w">{fmt.date(d, { weekday: 'narrow' })}</span>
            <ActivityRings
              size={30}
              animate={false}
              rings={ringSpecs(conf, day)}
            />
          </button>
        )
      })}
    </div>
  )
}
