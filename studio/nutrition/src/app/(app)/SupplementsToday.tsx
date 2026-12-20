'use client'
import { unitWord } from '@/components/units'
import Link from 'next/link'
import { Fragment } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { SwipeRow } from '@/components/SwipeRow'
import { toast, errorText } from '@/components/ui'
import { api, invalidate } from '@/lib/client/api'
import type { StackItem } from '@/lib/client/types'

export function SupplementsToday({ items, date }: { items?: StackItem[]; date: string }) {
  const { t } = useApp()
  if (!items) return null
  const due = items.filter((i) => i.today.doses.length > 0)
  if (!due.length) return null
  const allTaken = due.every((i) => i.today.doses.every((d) => d.taken))
  // doses by time of day, so a morning stack can be taken in one tap
  const groups = [...due.flatMap((i) => i.today.doses.map((d) => ({ i, d }))).reduce((m, x) => m.set(x.d.time, [...(m.get(x.d.time) ?? []), x]), new Map<string, { i: StackItem; d: StackItem['today']['doses'][number] }[]>())].sort((a, b) => a[0].localeCompare(b[0]))
  async function takeAll(list: { i: StackItem; d: StackItem['today']['doses'][number] }[]) {
    try {
      for (const { i, d } of list) await api('/api/v1/intakes', { body: { supplementId: i.supplementId, servings: d.servings, date, scheduledTime: d.time } })
      invalidate('/api/v1/stack', '/api/v1/diary/', '/api/v1/intakes', '/api/v1/analytics/')
      toast(t('supp.takenAll', { n: list.length }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function take(i: StackItem, time: string, servings: number) {
    try {
      await api('/api/v1/intakes', { body: { supplementId: i.supplementId, servings, date, scheduledTime: time } })
      invalidate('/api/v1/stack', '/api/v1/diary/', '/api/v1/intakes', '/api/v1/analytics/')
      toast(t('supp.taken'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <>
      <div className="sec-t">
        <span className="h-ic"><Icon name="pill" />{t('dash.supplementsToday')}</span>
        <Link href="/supplements" className="hit text-acc-ink">{t('common.more')}</Link>
      </div>
      <section className="sect-b mb-3">
        {groups.map(([time, list]) => {
          const open = list.filter((x) => !x.d.taken)
          return (
            <Fragment key={time}>
              {open.length > 1 && (
                <div className="lrow !min-h-0 !py-2">
                  <span className="lrow-s flex-1 num">{time}</span>
                  <button className="btn plain xs !px-0" onClick={() => takeAll(open)}><Icon name="checkCircle" /> {t('supp.takeAll', { n: open.length })}</button>
                </div>
              )}
              {list.map(({ i, d }) => (
                <SwipeRow key={i.id + d.time} className={d.taken ? 'swrow-off' : undefined} onCopy={d.taken ? undefined : () => take(i, d.time, d.servings)} copyIcon="check" copyLabel={t('supp.take')}>
                <div className="lrow">
                  <span className="lrow-m">
                    <span className="lrow-t clamp2">{i.supplement.name}</span>
                    <span className="lrow-s">{d.time} · {d.servings} × {i.supplement.servingQuantity} {unitWord(i.supplement.servingUnit, t)}</span>
                  </span>
                  {d.taken ? (
                    <span className="tag acc"><Icon name="check" /> {t('supp.taken')}</span>
                  ) : (
                    <button className="btn tinted xs" onClick={() => take(i, d.time, d.servings)}>{t('supp.take')}</button>
                  )}
                </div>
                </SwipeRow>
              ))}
            </Fragment>
          )
        })}
      </section>
      {allTaken && <p className="small muted mb-3">{t('dash.allTaken')}</p>}
    </>
  )
}
