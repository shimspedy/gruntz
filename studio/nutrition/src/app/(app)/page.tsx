'use client'
import { navHistory } from '@/lib/client/nav'
import { embeddedHost } from '@/lib/client/host'
// Today: energy and macros against the user's own targets, the meal timeline, quick actions
// and today's supplements. Tracked, estimated and missing values are always told apart.
import { unitWord } from '@/components/units'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { FoodSheet, sheetFoodFromEntry } from '@/components/FoodSheet'
import Icon from '@/components/Icon'
import { PlanDaySheet } from '@/components/PlanDaySheet'
import { dayText } from '@/lib/aiText'
import { copyText } from '@/lib/client/clipboard'
import { DayNote } from '@/components/DayNote'
import { WhatsNew } from '@/components/WhatsNew'
import { FastingCard } from '@/components/FastingCard'
import { GettingStarted } from '@/components/GettingStarted'
import { SwipeRow } from '@/components/SwipeRow'
import { Empty, ErrorBox, Segmented, Skeleton, toast, errorText, Tip } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addDays, localISO, PLAN_DAYS } from '@/lib/client/format'
import { useSwipeNav } from '@/lib/client/useSwipeNav'
import { MEAL_TINT, mealIcon } from '@/lib/client/icons'
import type { Day, Entry, StackItem, Targets, Totals } from '@/lib/client/types'
import { syncDayToHealth } from '@/lib/client/appleHealth'
import { todayHidden, todayVisible, type TodayCard } from '@/lib/todayLayout'
import { isLogged, plannedOn, type MealPlanItem } from '@/lib/mealPlan'
import { isPartial, Overview, WeekStrip } from './TodayOverview'
import { SupplementsToday } from './SupplementsToday'
import { MealMenu } from './MealMenu'
import { WhatFits, CheckInPill, WeekPill, TrainingChip, ProteinMeals } from './TodayInsights'

/** Undo a delete: the same food, amount, meal and day again (from the entry's own snapshot). */
async function logAgain(e: Entry) {
  const s = e.snapshot
  await api('/api/v1/diary/entries', {
    hint: { name: e.name, nutrients: e.nutrients },
    body: {
      date: e.date,
      mealSlot: e.mealSlot,
      amount: e.amount,
      unit: e.unit,
      sourceKind: 'copy',
      estimated: e.estimated,
      ...(e.recipeId ? { recipeId: e.recipeId } : e.foodId ? { foodId: e.foodId } : { snapshot: { name: e.name, brand: e.brand, source: s.source, basisUnit: s.basisUnit, nutrients: s.nutrients, servings: s.servings, defaultServingId: s.defaultServingId, license: s.license, attribution: s.attribution } }),
    },
  })
  invalidate('/api/v1/diary/', '/api/v1/analytics/')
}

export default function TodayPage() {
  const { t, fmt, user } = useApp()
  const params = useSearchParams()
  const today = localISO()
  // the past, today and up to a week of planning; anything further in the URL lands on today
  const asked = params.get('date') ?? today
  const date = asked > addDays(today, PLAN_DAYS) ? today : asked
  const day = useApi<Day>(`/api/v1/diary/${date}`)
  const targets = useApi<{ current: Targets | null; day?: { training: boolean | null; delta: number } }>(`/api/v1/me/targets?date=${date}`)
  const stack = useApi<{ items: StackItem[] }>(`/api/v1/stack?date=${date}`)
  // the latest weigh-in up to this day: protein per meal (0.4 g/kg) and a session's rough cost
  const weights = useApi<{ items: { date: string; weightKg: number }[] }>(`/api/v1/body-weights?from=${addDays(date, -90)}&to=${date}`)
  const lastKg = weights.data?.items.length ? weights.data.items[weights.data.items.length - 1].weightKg : null
  // neighbours preloaded, so a swipe lands on a filled card
  const prev = useApi<Day>(`/api/v1/diary/${addDays(date, -1)}`)
  const prevMeals = prev.data?.meals.reduce((a, m) => a + m.entries.length, 0) ?? 0
  // the iPhone app with Apple Health switched on: the day shown (and the one before, often edited
  // the morning after) go there whenever they change; does nothing anywhere else
  useEffect(() => {
    if (day.data) void syncDayToHealth(day.data)
  }, [day.data])
  useEffect(() => {
    if (prev.data) void syncDayToHealth(prev.data)
  }, [prev.data])
  const lastDay = addDays(today, PLAN_DAYS)
  useApi<Day>(date < lastDay ? `/api/v1/diary/${addDays(date, 1)}` : null)
  const card = useRef<HTMLDivElement>(null)
  const allDoses = (stack.data?.items ?? []).flatMap((i) => i.today.doses)
  const doses = stack.data ? { due: allDoses.length, taken: allDoses.filter((d) => d.taken).length } : undefined
  useSwipeNav(card, { onPrev: () => setDate(addDays(date, -1)), onNext: () => setDate(addDays(date, 1)), canNext: date < lastDay })
  const [scope, setScope] = useState<'combined' | 'food'>('combined')
  const [editing, setEditing] = useState<Entry | null>(null)
  const [mealMenu, setMealMenu] = useState<string | null>(null)

  const setDate = (d: string) => navHistory().replaceState(null, '', d === today ? '/nutrition-app/' : `/nutrition-app/?date=${d}`)
  const relative = date === today || date === addDays(today, -1) || date === addDays(today, 1)
  const planned = date > today
  const [planOpen, setPlanOpen] = useState(false)
  // "usually with": the coffee that always comes with the toast, one tap away
  const hasFood = !!day.data?.meals.some((m) => m.entries.some((e) => e.foodId))
  const comp = useApi<{ meals: Record<string, { foodId: string; name: string; amount: number; unit: string; energy: number | null; with: string }[]> }>(hasFood ? `/api/v1/diary/companions?date=${date}` : null)
  async function addCompanion(slot: string, c: { foodId: string; name: string; amount: number; unit: string }) {
    try {
      await api('/api/v1/diary/entries', { body: { date, mealSlot: slot, foodId: c.foodId, amount: c.amount, unit: c.unit, sourceKind: 'recent' } })
      invalidate('/api/v1/diary', '/api/v1/analytics/')
      toast(t('meal.added', { name: c.name }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  // with a meal split, each meal shows its share of the day's energy
  const split = user.settings.mealSplit
  const mealGoal = (id: string) => (split?.enabled && split.pct[id] && tg?.energy ? Math.round((tg.energy * split.pct[id]) / 100) : null)
  // a day still (nearly) empty, today or ahead: offer a day from your own meals. One meal already in
  // (the breakfast you prepped) is fine; once the planner has filled the day, the offer goes away.
  const filledMeals = day.data?.meals.filter((m) => m.entries.length).length ?? 0
  const canPlan = !!targets.data?.current?.energy && !!day.data && (planned ? filledMeals <= 1 : date === today && filledMeals === 0)
  // "Heute" over the full date; an older day shows its weekday over the date, not the date twice
  const label = date === today ? t('common.today') : date === addDays(today, -1) ? t('common.yesterday') : date === addDays(today, 1) ? t('common.tomorrow') : fmt.date(date, { weekday: 'long' })
  const tg = targets.data?.current ?? null
  const totals: Totals | undefined = day.data ? (scope === 'combined' ? day.data.totals.combined : day.data.totals.food) : undefined
  const hasSupplements = !!day.data && day.data.totals.supplements.count > 0
  // the meal plan: saved meals set to this weekday, each in its meal until eaten
  const onPlan = plannedOn(user.settings.mealPlan, date)
  const savedMeals = useApi<{ items: { id: string; name: string; items: { name: string }[]; totals: Totals }[] }>(onPlan.length ? '/api/v1/saved-meals' : null)
  const [ticking, setTicking] = useState<string | null>(null)
  const openPlan = (slot: string) =>
    onPlan.flatMap((p) => {
      const m = p.slot === slot && day.data && !isLogged(p, day.data.meals.flatMap((x) => x.entries)) ? savedMeals.data?.items.find((x) => x.id === p.mealId) : undefined
      return m ? [{ p, m }] : []
    })
  async function logPlanned(p: MealPlanItem, name: string) {
    setTicking(p.id)
    try {
      const r = await api<{ entries: { id: string }[] }>(`/api/v1/saved-meals/${p.mealId}/log`, { body: { date, mealSlot: p.slot } })
      invalidate('/api/v1/diary', '/api/v1/analytics/')
      toast(t('mplan.logged', { name }), false, {
        label: t('common.undo'),
        run: () =>
          void Promise.all(r.entries.map((e) => api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })))
            .then(() => invalidate('/api/v1/diary', '/api/v1/analytics/'))
            .catch((e) => toast(errorText(e, t), true)),
      })
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setTicking(null)
    }
  }

  async function removeEntry(e: Entry) {
    try {
      await api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })
      // an entry that never reached the server is simply gone (its placeholder cannot be re-logged)
      toast(t('common.deleted'), false, e.pending ? undefined : { label: t('common.undo'), run: () => void restoreEntry(e) })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
    } catch (err) {
      toast(errorText(err, t), true)
    }
  }
  async function restoreEntry(e: Entry) {
    try {
      await logAgain(e)
    } catch (err) {
      toast(errorText(err, t), true)
    }
  }
  async function duplicateEntry(e: Entry) {
    try {
      await api(`/api/v1/diary/entries/${e.id}/duplicate`, { body: {} })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('common.saved'))
    } catch (err) {
      toast(errorText(err, t), true)
    }
  }

  async function copyFrom(fromDate: string, fromMeal?: string, toMeal?: string) {
    try {
      const r = await api<{ entries?: { id: string }[]; queued?: boolean }>('/api/v1/diary/copy', { body: { fromDate, toDate: date, fromMeal, toMeal } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      const copied = r.entries ?? []
      // a copy landed in the wrong meal or by accident: one tap takes it all back
      const undoCopy = async () => {
        try {
          await Promise.all(copied.map((e) => api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })))
          invalidate('/api/v1/diary/', '/api/v1/analytics/')
        } catch (err) {
          toast(errorText(err, t), true)
        }
      }
      toast(r.queued ? t('sync.pending') : t('meal.copied', { n: copied.length }), false, copied.length ? { label: t('common.undo'), run: () => void undoCopy() } : undefined)
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }

  // Today's cards by id, drawn in the person's own order (Settings, Look & Today; lib/todayLayout.ts).
  // The default order is the one this screen always had. Getting started and What's new are not
  // cards of their own: they stay right under the overview.
  const blocks: Record<TodayCard, React.ReactNode> = {
    week: (
      <>
        <WeekStrip date={date} today={today} onPick={setDate} />
      </>
    ),
    overview: (
      <>
        <Tip id="swipe-day" icon="sparkles">{t('tip.swipeDay')}</Tip>

        {day.error && <ErrorBox error={day.error} onRetry={day.reload} t={t} stale={!!day.data} />}

        {/* overview: swipe sideways for the day before or after */}
        <section className="card overview" ref={card} aria-labelledby="ov-h" aria-roledescription={t('dash.swipeHint')}>
          <h2 id="ov-h" className="flex justify-between items-center gap-2 min-h-[38px]">
            <span>{t('dash.overview')}</span>
            {hasSupplements && (
              <span style={{ width: '10.625rem', maxWidth: '60%' }} data-noswipe>
                <Segmented
                  value={scope}
                  onChange={setScope}
                  options={[
                    { value: 'combined', label: <span className="text-[0.75rem]">{t('dash.all')}</span> },
                    { value: 'food', label: <span className="text-[0.75rem]">{t('dash.foodOnly')}</span> },
                  ]}
                />
              </span>
            )}
          </h2>
          {!totals ? <Skeleton h={232} /> : <Overview totals={totals} targets={tg} doses={doses} water={day.data?.drinks.ml ?? 0} />}
          {day.data && <ProteinMeals day={day.data} weightKg={lastKg} target={tg?.protein} date={date} />}
          {!tg && totals && (
            <Link href="/settings/targets" className="btn tinted sm mt-3">
              <Icon name="target" /> {t('dash.setGoals')}
            </Link>
          )}
        </section>

        {date === today && <GettingStarted />}
        {date === today && <WhatsNew />}
      </>
    ),
    fits: (
      <>
        {date === today && totals && tg && <WhatFits totals={totals} targets={tg} date={date} />}
      </>
    ),
    fasting: (
      <>
        {date === today && <FastingCard />}
      </>
    ),
    meals: (
      <>
        {day.data && day.data.possibleDoubleCount.length > 0 && (
          <div className="banner" role="note">
            <Icon name="warning" />
            <span>{t('dash.doubleCount')}</span>
          </div>
        )}

        {/* meals */}
        <div className="sec-t">
          <span className="h-ic"><Icon name="utensils" />{t('dash.meals')}</span>
          {day.data && day.data.meals.every((m) => m.entries.length === 0) && prevMeals > 0 && (
            <button className="btn plain xs" onClick={() => copyFrom(addDays(date, -1))}>
              <Icon name="repeat" /> {t('meal.repeatYesterday')}
            </button>
          )}
        </div>
        {day.data && day.data.meals.some((m) => m.entries.length > 0) && <Tip id="swipe-entry" icon="arrowsCycle">{t('tip.swipeEntry')}</Tip>}
        {day.data && day.data.totals.food.count === 0 && !day.data.meals.some((m) => openPlan(m.id).length) && (
          <Empty icon="bowl" title={t('dash.emptyDay')} action={date === today ? <Link href="/settings/import" className="btn plain sm">{t('welcome.import')}</Link> : undefined}>
            {t('dash.emptyDayHint')}
          </Empty>
        )}
        {!day.data && !day.error && (
          <>
            <Skeleton h={70} />
            <Skeleton h={70} />
          </>
        )}
        {day.data?.meals.map((m) => {
          // an empty meal with nothing to offer is one quiet row; neighbouring ones group into one list
          const plan = openPlan(m.id)
          const bare = !m.entries.length && !plan.length && !prev.data?.meals.find((x) => x.id === m.id)?.entries.length && !comp.data?.meals[m.id]?.length
          return (
          <section key={m.id} className={'card !p-0 overflow-hidden' + (m.entries.length ? '' : ' meal-empty') + (bare ? ' meal-bare' : '')} aria-label={m.name}>
            <div className={'flex items-center gap-3 px-4 ' + (m.entries.length ? 'pt-3 pb-2' : 'py-2.5')}>
              <span className="meal-i" style={{ '--tint': MEAL_TINT[mealIcon(m.id, m.name)] } as React.CSSProperties} aria-hidden="true"><Icon name={mealIcon(m.id, m.name)} /></span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[1.0625rem]">{m.name}</div>
                <div className="small muted num">
                  {mealGoal(m.id) !== null
                    ? m.entries.length
                      ? t('meal.ofGoal', { v: m.subtotal.totals.energy !== undefined ? fmt.energyNum(m.subtotal.totals.energy) : '?', goal: fmt.energy(mealGoal(m.id)!) })
                      : t('meal.budget', { goal: fmt.energy(mealGoal(m.id)!) })
                    : m.entries.length ? (m.subtotal.totals.energy !== undefined ? fmt.energy(m.subtotal.totals.energy) : t('common.unknown')) : bare ? null : t('meal.empty')}
                  {isPartial(m.subtotal, 'energy') && <span className="miss"> · ≥</span>}
                  {m.entries.length > 0 && m.subtotal.totals.protein !== undefined && ` · ${fmt.num(m.subtotal.totals.protein, 0)} g ${t('nutrient.protein')}`}
                </div>
              </div>
              <button className="iconbtn" onClick={() => setMealMenu(m.id)} aria-label={t('common.more')}>
                <Icon name="more" />
              </button>
              <Link href={`/add?date=${date}&meal=${m.id}`} className="iconbtn !bg-acc-soft !text-acc-ink" aria-label={t('dash.addTo', { meal: m.name })}>
                <Icon name="plus" />
              </Link>
            </div>
            {plan.map(({ p, m: sm }) => (
              <button key={p.id} className="lrow tap meal-again plan-row" disabled={ticking === p.id} onClick={() => void logPlanned(p, sm.name)} aria-label={t('mplan.tick', { name: sm.name })}>
                <span className="plan-tick" aria-hidden="true"><Icon name="check" /></span>
                <span className="lrow-m">
                  <span className="lrow-t clamp2">{sm.name}</span>
                  <span className="lrow-s truncate">{t('mplan.planned')} · {sm.items.slice(0, 2).map((i) => i.name.split(',')[0]).join(', ')}{sm.items.length > 2 ? ` +${sm.items.length - 2}` : ''}</span>
                </span>
                {sm.totals.totals.energy !== undefined && <span className="lrow-v num muted">{fmt.energy(sm.totals.totals.energy)}</span>}
              </button>
            ))}
            {m.entries.length === 0 && !plan.length && (() => {
              // an empty meal offers what was eaten there the day before: one tap, done
              const was = prev.data?.meals.find((x) => x.id === m.id)
              if (!was?.entries.length) return null
              const names = was.entries.map((e) => e.name.split(',')[0]).slice(0, 2).join(', ') + (was.entries.length > 2 ? ` +${was.entries.length - 2}` : '')
              return (
                <button className="lrow tap meal-again" onClick={() => copyFrom(addDays(date, -1), m.id, m.id)}>
                  <span className="meal-again-i" aria-hidden="true"><Icon name="repeat" /></span>
                  <span className="lrow-m">
                    <span className="lrow-t">{t(date === today ? 'meal.likeYesterday' : 'meal.likeDayBefore')}</span>
                    <span className="lrow-s truncate">{names}</span>
                  </span>
                  {was.subtotal.totals.energy !== undefined && <span className="lrow-v num muted">{fmt.energy(was.subtotal.totals.energy)}</span>}
                </button>
              )
            })()}
            {m.entries.map((e) => (
              <SwipeRow key={e.id} onDelete={() => removeEntry(e)} onCopy={() => duplicateEntry(e)} deleteLabel={t('common.delete')} copyLabel={t('common.duplicate')}>
              <button className={'lrow tap' + (e.pending ? ' opacity-70' : '')} onClick={() => (e.pending ? toast(t('sync.pending')) : setEditing(e))}>
                <span className="lrow-m">
                  <span className="lrow-t clamp2">{e.pending && <span className="pending-dot me-1" title={t('sync.pending')}><Icon name="clock2" label={t('sync.pending')} /></span>}{e.name}</span>
                  <span className="lrow-s truncate">
                    {formatAmount(e, fmt, t)}
                    {e.brand ? ` · ${e.brand}` : ''}
                    {e.estimated && <span className="est"> · {t('food.estimated')}</span>}
                  </span>
                </span>
                <span className="lrow-v num">{e.nutrients.energy !== undefined ? fmt.energyNum(e.nutrients.energy) : <span className="miss">?</span>}</span>
              </button>
              </SwipeRow>
            ))}
            {comp.data?.meals[m.id]?.map((c) => (
              <button key={c.foodId} className="lrow tap meal-again" onClick={() => void addCompanion(m.id, c)}>
                <span className="meal-again-i" aria-hidden="true"><Icon name="plus" /></span>
                <span className="lrow-m">
                  <span className="lrow-t clamp2">{c.name}</span>
                  <span className="lrow-s truncate">{t('meal.usuallyWith', { name: c.with.split(',')[0], amount: c.unit === 'g' || c.unit === 'ml' ? fmt.grams(c.amount, c.unit) : `${fmt.num(c.amount)} ×` })}</span>
                </span>
                {c.energy !== null && <span className="lrow-v num muted">{fmt.energy(c.energy)}</span>}
              </button>
            ))}
          </section>
          )
        })}
      </>
    ),
    supplements: (
      <>
        <SupplementsToday items={stack.data?.items} date={date} />
      </>
    ),
    note: (
      <>
        {day.data && <DayNote key={date} date={date} note={day.data.note} />}
      </>
    ),
  }
  // the day as text for the person's own AI chat (Discord); the same lines paste back in through Describe
  async function copyDay() {
    if (!day.data) return
    const d = day.data
    const entries = (list: Entry[]) => list.map((e) => ({ name: e.name, amount: e.snapshot.source === 'custom' ? `1 × ${t('common.serving')}` : formatAmount(e, fmt, t), nutrients: e.nutrients }))
    const text = dayText({
      title: fmt.date(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      meals: d.meals.map((m) => ({ name: m.name, entries: entries(m.entries) })),
      totals: d.totals.combined.totals,
      targets: targets.data?.current ?? null,
      note: d.note,
    })
    const ok = await copyText(text)
    toast(ok ? t('day.copied') : t('common.copyFailed'), !ok)
  }
  const hiddenToday = todayHidden(user.settings.today)

  return (
    <>
      <header className={date === today ? 'hdr day-hdr is-today' : 'hdr day-hdr'}>
        <div>
          <h1>{label}</h1>
          <div className="sub">{relative ? fmt.date(date, { weekday: 'long', day: 'numeric', month: 'long' }) : fmt.date(date, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div className="flex gap-2 items-center">
          {date !== today && (
            <button className="btn tinted xs" onClick={() => setDate(today)}>
              {t('common.today')}
            </button>
          )}
          <Link href={`/calendar?view=month&d=${date}&sel=${date}`} className="iconbtn" aria-label={t('cal.title')}>
            <Icon name="calendar" />
          </Link>
          <Link href="/settings" className="iconbtn" aria-label={t('tab.settings')} onClick={openSharedSettings}>
            <Icon name="gear" />
          </Link>
        </div>
      </header>

      {date === today && <CheckInPill today={today} />}
      {/* one wrapping row of day chips instead of a stack of rows (design-taste app-screens §12) */}
      <div className="train-chips">
        {planned && <span className="train-chip"><Icon name="calendar" /> {t('plan.chip')}</span>}
        {canPlan && <button className="train-chip" onClick={() => setPlanOpen(true)}><Icon name="sparkles" /> {t('autoplan.chip')}</button>}
        {planned && <Link href="/shopping" className="train-chip done"><Icon name="bag" /> {t('plan.shopping')}</Link>}
        {!hiddenToday.has('training') && <TrainingChip date={date} weightKg={lastKg} />}
        {date === today && <WeekPill today={today} />}
        {targets.data?.day && targets.data.day.delta !== 0 && (
          <span className={'train-chip' + ((targets.data.day.training ?? targets.data.day.delta > 0) ? ' done' : ' rest')}>
            <Icon name={targets.data.day.training === null ? (targets.data.day.delta > 0 ? 'flame' : 'moon') : targets.data.day.training ? 'dumbbell' : 'moon'} />
            {targets.data.day.training === null ? t(targets.data.day.delta > 0 ? 'dayT.pillHigh' : 'dayT.pillLow', { kcal: fmt.num(Math.abs(targets.data.day.delta)) }) : targets.data.day.training ? t('dayT.pillTrain', { kcal: fmt.num(targets.data.day.delta) }) : t('dayT.pillRest', { kcal: fmt.num(-targets.data.day.delta) })}
          </span>
        )}
      </div>
      <PlanDaySheet key={date} open={planOpen} onClose={() => setPlanOpen(false)} date={date} />
      {todayVisible(user.settings.today).map((id) => (
        <Fragment key={id}>{blocks[id]}</Fragment>
      ))}

      <p className="small dim mt-4 flex flex-wrap gap-x-4 gap-y-1">
        <span><span className="est">●</span> {t('dash.legend.estimated')}</span>
        <span><span className="miss">≥</span> {t('dash.legend.missing')}</span>
      </p>
      {day.data && (day.data.meals.some((m) => m.entries.length) || day.data.drinks.entries.length > 0) && (
        <button type="button" className="btn plain dim small !w-auto mt-2 inline-flex items-center gap-1.5" onClick={() => void copyDay()}>
          <Icon name="copy" /> {t('day.copyText')}
        </button>
      )}

      <FoodSheet
        open={!!editing}
        onClose={() => setEditing(null)}
        food={editing ? sheetFoodFromEntry(editing) : null}
        entry={editing ?? undefined}
        date={date}
        meal={editing?.mealSlot ?? 'breakfast'}
        footer={
          editing && (
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                className="btn"
                onClick={async () => {
                  try {
                    await api(`/api/v1/diary/entries/${editing.id}/duplicate`, { body: {} })
                    invalidate('/api/v1/diary/', '/api/v1/analytics/')
                    setEditing(null)
                    toast(t('common.saved'))
                  } catch (e) {
                    toast(errorText(e, t), true)
                  }
                }}
              >
                <Icon name="copy" /> {t('common.duplicate')}
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  try {
                    const e = editing
                    setEditing(null)
                    await removeEntry(e)
                  } catch (e) {
                    toast(errorText(e, t), true)
                  }
                }}
              >
                <Icon name="trash" /> {t('common.delete')}
              </button>
            </div>
          )
        }
      />
      <MealMenu
        mealId={mealMenu}
        day={day.data}
        date={date}
        onClose={() => setMealMenu(null)}
        onCopyYesterday={(id) => copyFrom(addDays(date, -1), id, id)}
      />
    </>
  )
}

function formatAmount(e: Entry, fmt: ReturnType<typeof useApp>['fmt'], t: ReturnType<typeof useApp>['t']): string {
  if (e.snapshot.source === 'custom') return t('source.custom')
  if (e.unit.startsWith('serving')) {
    const s = e.snapshot.servings.find((x) => `serving:${x.id}` === e.unit) ?? e.snapshot.servings.find((x) => x.id === e.snapshot.defaultServingId)
    const what = s ? unitWord(s.label, t) : t('common.serving')
    const eq = e.equivalentQuantity && e.equivalentUnit ? ` (${fmt.grams(e.equivalentQuantity, e.equivalentUnit)})` : ''
    return `${fmt.num(e.amount)} × ${what}${eq}`
  }
  if (e.unit === 'g' || e.unit === 'ml') return fmt.grams(e.amount, e.unit)
  return `${fmt.num(e.amount)} ${e.unit.replace('_', ' ')}`
}

/** Inside Gruntz there is one Settings screen for Training and Nutrition. It lives in the main
 *  app, which reaches these nutrition settings from its Nutrition row. Standalone, keep our own. */
function openSharedSettings(e: { preventDefault(): void }) {
  try {
    const host = embeddedHost()
    if (host) {
      e.preventDefault()
      host.openSettings()
    } else if (window.parent !== window && window.parent.location.origin === window.location.origin) {
      e.preventDefault()
      window.parent.location.hash = '#/settings'
    }
  } catch { /* a foreign parent: fall through to the nutrition settings */ }
}
