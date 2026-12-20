'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { lastPortion, logLast, sheetFoodFromFood } from '@/components/FoodSheet'
import { defaultMeal } from '@/components/AddSheet'
import { whatFits } from '@/lib/client/suggest'
import { nutrientsFor } from '@/lib/nutrients/calc'
import Icon from '@/components/Icon'
import { mondayOf, weekBalance } from '@/lib/weekBalance'
import { toast, errorText } from '@/components/ui'
import { useApi } from '@/lib/client/api'
import type { Day, Food, Targets, Totals } from '@/lib/client/types'
import { addDays, localISO } from '@/lib/client/format'
import { proteinFeedings, sessionKcal, usualStartMinutes } from '@/lib/training'

interface Training {
  linked: boolean
  workouts: { d: string; name: string; minutes: number | null; sets: number; prs: number; volumeKg?: number; endMs?: number }[]
  plan: Record<string, string>
}

export function WhatFits({ totals, targets, date }: { totals: Totals; targets: Targets; date: string }) {
  const { t, fmt, user } = useApp()
  const recent = useApi<{ items: Food[] }>('/api/v1/foods/recent')
  const [hidden, setHidden] = useState(false)
  const eaten = totals.totals
  const left = { energy: targets.energy !== undefined ? targets.energy - (eaten.energy ?? 0) : undefined, protein: targets.protein !== undefined ? targets.protein - (eaten.protein ?? 0) : undefined }
  const imperial = user.unitSystem === 'imperial'
  const cands = (recent.data?.items ?? []).flatMap((f) => {
    if (!f.last) return []
    try {
      const n = nutrientsFor(sheetFoodFromFood(f).basis, { amount: f.last.amount, unit: f.last.unit }).nutrients
      return [{ id: f.id, name: f.name, energy: n.energy, protein: n.protein, food: f }]
    } catch {
      return []
    }
  })
  const picks = totals.count > 0 ? whatFits(cands, left) : []
  if (hidden || !picks.length) return null
  return (
    <section className="card" aria-labelledby="fits-h">
      <div className="row-between">
        <h2 id="fits-h" className="h-ic !m-0"><Icon name="sparkles" />{t('fits.title')}</h2>
        <button className="iconbtn" onClick={() => setHidden(true)} aria-label={t('common.close')}><Icon name="xmark" /></button>
      </div>
      <p className="small muted mt-1">{left.protein !== undefined && left.protein >= 15 ? t('fits.protein', { g: fmt.num(left.protein, 0) }) : t('fits.energy', { kcal: fmt.energyNum(Math.max(0, left.energy ?? 0)) })}</p>
      <div className="sect-b !bg-surface-2 mt-2">
        {picks.map((p) => (
          <div key={p.food.id} className="lrow">
            <span className="lrow-m">
              <span className="lrow-t clamp2">{p.food.name}</span>
              <span className="lrow-s">{lastPortion(p.food.food, t, imperial)?.label}{p.food.protein !== undefined ? ` · ${fmt.num(p.food.protein, 0)} g ${t('nutrient.protein')}` : ''}{p.proteinShare !== null && left.protein! >= 15 ? ` · ${t('fits.closes', { pct: Math.round(p.proteinShare * 100) })}` : ''}</span>
            </span>
            <span className="lrow-v num">{p.food.energy !== undefined ? fmt.energyNum(p.food.energy) : ''}</span>
            <button className="quick-add" onClick={() => void logLast(p.food.food, date, defaultMeal(user.settings.mealSlots), t).catch((e) => toast(errorText(e, t), true))} aria-label={t('add.again', { name: p.food.name, amount: lastPortion(p.food.food, t, imperial)?.label ?? '' })}>
              <Icon name="plus" />
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

/** A nudge on Today when the weekly check-in is due; nothing otherwise. */
export function CheckInPill({ today }: { today: string }) {
  const { t } = useApp()
  const r = useApi<{ due: boolean }>(`/api/v1/checkin?date=${today}`)
  if (!r.data?.due) return null
  return (
    <Link href="/checkin" className="ci-pill press">
      <Icon name="sparkles" />
      <span>{t('checkin.ready')}</span>
      <Icon name="chevronRight" className="chev" />
    </Link>
  )
}

/** The week so far against the target: room for Saturday, or a heads-up. */
export function WeekPill({ today }: { today: string }) {
  const { t, fmt } = useApp()
  const from = mondayOf(today)
  const r = useApi<{ days: { date: string; logged: boolean; incomplete: boolean; food: { energy?: number }; targets: { energy?: number } | null }[] }>(from < addDays(today, -1) ? `/api/v1/analytics/history?from=${from}&to=${addDays(today, -1)}` : null)
  const b = r.data ? weekBalance(r.data.days.map((d) => ({ date: d.date, logged: d.logged, incomplete: d.incomplete, energy: d.food.energy, target: d.targets?.energy ?? null })), today) : null
  if (!b) return null
  const v = `${fmt.energyNum(Math.abs(b.kcal))} ${fmt.energyUnit}`
  return (
    <Link href="/stats" className={'train-chip' + (Math.abs(b.kcal) <= 100 ? ' done' : '')}>
      <Icon name="calendar" /> {Math.abs(b.kcal) <= 100 ? t('week.onTarget') : b.kcal < 0 ? t('week.under', { v }) : t('week.over', { v })}
    </Link>
  )
}

/** What openGym says about this day: the workout done, the one planned, or a rest day. */
export function TrainingChip({ date, weightKg }: { date: string; weightKg: number | null }) {
  const { t, fmt } = useApp()
  const r = useApi<Training>(`/api/v1/integration/opengym/training?from=${addDays(date, -28)}&to=${date}`)
  if (!r.data?.linked) return null
  const done = r.data.workouts.filter((w) => w.d === date)
  const planned = r.data.plan[date]
  if (!done.length && !planned) return null
  // only today: "usually around 17:00" and the fuel hint make no sense for next Thursday
  const usual = date === localISO() ? usualStart(r.data.workouts, fmt) : null
  return (
    <>
      {done.map((w, i) => {
        const kcal = sessionKcal(w.minutes, weightKg)
        return (
          // a tap explains the number (a tooltip alone never reaches a phone)
          <button key={i} type="button" className="train-chip done" disabled={!kcal} onClick={() => toast(t('train.kcalTitle'))}>
            <Icon name="dumbbell" /> {w.name}
            {w.minutes ? ` · ${w.minutes} min` : ''}
            {kcal ? ` · ${t('train.kcal', { kcal: `${fmt.energyNum(kcal)} ${fmt.energyUnit}` })}` : ''}
            {w.prs ? ` · ${t('train.prs', { n: w.prs })}` : ''}
          </button>
        )
      })}
      {!done.length && planned && (
        <span className={'train-chip' + (planned === 'rest' ? ' rest' : '')}>
          <Icon name={planned === 'rest' ? 'moon' : 'dumbbell'} /> {planned === 'rest' ? t('train.rest') : usual ? t('train.plannedAt', { name: planned, time: usual }) : t('train.planned', { name: planned })}
        </span>
      )}
      {!done.length && planned && planned !== 'rest' && usual && <span className="train-chip"><Icon name="clock2" /> {t('train.fuel')}</span>}
    </>
  )
}

/**
 * Protein meals: how many meals brought at least 0.4 g per kg (at least 20 g), out of four. Spreading
 * protein beats one big dinner for people who train (Schoenfeld & Aragon 2018). A nudge, not a rule.
 */
export function ProteinMeals({ day, weightKg, target, date }: { day: Day; weightKg: number | null; target?: number; date: string }) {
  const { t, fmt, user } = useApp()
  const r = useApi<Training>(`/api/v1/integration/opengym/training?from=${addDays(date, -28)}&to=${date}`)
  const meals = day.meals.filter((m) => m.entries.length)
  if (!meals.length || (!weightKg && !target)) return null
  const f = proteinFeedings(day.meals.map((m) => m.subtotal.totals.protein ?? 0), weightKg, target, user.settings.mealSlots.length)
  const lifted = !!r.data?.workouts.some((w) => w.d === date)
  return (
    <div className="pmeals" role="group" aria-label={`${t('pmeals.title')}: ${t('pmeals.count', { n: Math.min(f.count, f.goal), goal: f.goal })}`}>
      <div className="pmeals-h">
        <span>{t('pmeals.title')}</span>
        <span className="pmeals-dots" aria-hidden="true">
          {Array.from({ length: f.goal }, (_, i) => <i key={i} className={i < f.count ? 'on' : undefined} />)}
        </span>
        <span className="num muted">{t('pmeals.count', { n: Math.min(f.count, f.goal), goal: f.goal })}</span>
      </div>
      <p className="small dim">{t('pmeals.per', { g: fmt.num(f.per) })}{lifted && f.count < f.goal ? ` ${t('pmeals.lift')}` : ''}</p>
    </div>
  )
}

/** The usual start time (lib/training) as a local clock time. */
function usualStart(workouts: Training['workouts'], fmt: { time: (d: Date) => string }): string | null {
  const m = usualStartMinutes(workouts)
  return m === null ? null : fmt.time(new Date(2000, 0, 1, Math.floor(m / 60), m % 60))
}
