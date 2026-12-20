'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Sheet, toast, errorText } from '@/components/ui'
import { api, invalidate } from '@/lib/client/api'
import type { Day } from '@/lib/client/types'
import { addDays, localISO, PLAN_DAYS } from '@/lib/client/format'
import { newPlanId, weekdayOf } from '@/lib/mealPlan'
import { usePatchMe } from './settings/usePatchMe'

/** the week from Monday, as the chips show it (0 = Sunday) */
const PLAN_WEEK = [1, 2, 3, 4, 5, 6, 0]

export function MealMenu({ mealId, day, date, onClose, onCopyYesterday }: { mealId: string | null; day?: Day; date: string; onClose: () => void; onCopyYesterday: (id: string) => void }) {
  const { t, fmt, user } = useApp()
  const patchMe = usePatchMe()
  const router = useRouter()
  const [name, setName] = useState('')
  const [targets, setTargets] = useState<string[]>([])
  // meal plan: this meal again on these weekdays (today's weekday ticked to start with)
  const [planDays, setPlanDays] = useState<number[]>(() => [weekdayOf(date)])
  const [planning, setPlanning] = useState(false)
  const [copying, setCopying] = useState(false)
  // meal prep: the same meal on the next days (up to the end of the planning window)
  const lastDay = addDays(localISO(), PLAN_DAYS)
  const nextDays = Array.from({ length: 7 }, (_, i) => addDays(date, i + 1)).filter((d) => d <= lastDay)
  const meal = day?.meals.find((m) => m.id === mealId)
  if (!meal) return null
  async function save() {
    if (!meal || !meal.entries.length) return
    try {
      // no name typed: it takes the meal's name, as the placeholder promises
      await api('/api/v1/saved-meals', { body: { name: name.trim() || meal.name, entryIds: meal.entries.filter((e) => !e.pending).map((e) => e.id) } })
      invalidate('/api/v1/saved-meals')
      toast(t('common.saved'))
      setName('')
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function plan() {
    if (!meal || !meal.entries.length || !planDays.length) return
    setPlanning(true)
    try {
      const r = await api<{ meal: { id: string } }>('/api/v1/saved-meals', { body: { name: name.trim() || meal.name, entryIds: meal.entries.filter((e) => !e.pending).map((e) => e.id) } })
      await patchMe({ settings: { mealPlan: [...(user.settings.mealPlan ?? []), { id: newPlanId(), mealId: r.meal.id, slot: meal.id, days: planDays }] } })
      invalidate('/api/v1/saved-meals', '/api/v1/diary/')
      toast(t('mplan.added', { n: planDays.length }), false, { label: t('mplan.see'), run: () => router.push('/settings/plan') })
      setName('')
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setPlanning(false)
    }
  }
  return (
    <Sheet open={!!mealId} onClose={onClose} title={meal.name}>
      <button className="btn mb-2" onClick={() => { onCopyYesterday(meal.id); onClose() }}>
        <Icon name="copy" /> {t('meal.copyFromYesterday')}
      </button>
      {meal.entries.some((e) => e.foodId) && (
        <button className="btn mb-2" onClick={() => { onClose(); router.push(`/recipes/new?from=${date}&meal=${meal.id}`) }}>
          <Icon name="book" /> {t('meal.makeRecipe')}
        </button>
      )}
      {meal.entries.length > 0 && nextDays.length > 0 && (
        <div className="mt-3">
          <span className="lbl">{t('meal.copyTo')}</span>
          <div className="chips !flex-wrap">
            {nextDays.map((d) => (
              <button key={d} className={'chip' + (targets.includes(d) ? ' on' : '')} aria-pressed={targets.includes(d)} onClick={() => setTargets((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}>
                {fmt.date(d, { weekday: 'short', day: 'numeric' })}
              </button>
            ))}
          </div>
          <button
            className="btn tinted mt-2"
            disabled={!targets.length || copying}
            onClick={async () => {
              setCopying(true)
              try {
                for (const d of targets) await api('/api/v1/diary/copy', { body: { fromDate: date, toDate: d, fromMeal: meal.id, toMeal: meal.id } })
                invalidate('/api/v1/diary/', '/api/v1/analytics/')
                toast(t('meal.copiedTo', { n: targets.length }))
                setTargets([])
                onClose()
              } catch (e) {
                toast(errorText(e, t), true)
              } finally {
                setCopying(false)
              }
            }}
          >
            <Icon name="calendar" /> {t('meal.copyToGo', { n: targets.length })}
          </button>
        </div>
      )}
      {meal.entries.length > 0 && (
        <div className="mt-3">
          <label className="lbl" htmlFor="meal-name">{t('meal.saveName')}</label>
          <div className="flex gap-2">
            <input id="meal-name" className="field on2" value={name} onChange={(e) => setName(e.target.value)} placeholder={meal.name} />
            <button className="btn tinted sm" onClick={save} disabled={!meal.entries.length}>{t('common.save')}</button>
          </div>
          <p className="small muted mt-2">{t('meal.save')} · {t('dash.entries', { n: meal.entries.length })}</p>
        </div>
      )}
      {meal.entries.length > 0 && (
        <div className="mt-3">
          <span className="lbl">{t('mplan.every')}</span>
          <div className="chips !flex-wrap">
            {PLAN_WEEK.map((d) => (
              <button key={d} className={'chip' + (planDays.includes(d) ? ' on' : '')} aria-pressed={planDays.includes(d)} onClick={() => setPlanDays((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}>
                {fmt.date(`2026-10-${18 + d}`, { weekday: 'short' })}
              </button>
            ))}
          </div>
          <button className="btn tinted mt-2" disabled={!planDays.length || planning} onClick={() => void plan()}>
            <Icon name="calendar" /> {t('mplan.go', { n: planDays.length })}
          </button>
          <p className="small muted mt-2">{t('mplan.hint')}</p>
        </div>
      )}
    </Sheet>
  )
}
