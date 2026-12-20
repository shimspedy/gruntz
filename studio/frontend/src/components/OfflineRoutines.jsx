import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { builtinIndex } from '../../../api/coach/core/routine-library.js'
import { EXIDX } from '../lib/exercises.js'
import { t,tn,exerciseNameFor } from '../lib/i18n.js'
import { bundledPlanPreview } from '../lib/library-link.js'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exerciseDetailSheet,planImportSheet } from '../sheets.jsx'
import { Button, Segmented } from './ui.jsx'
import { Thumb } from './Media.jsx'
import Icon from './Icon.jsx'
import { useGruntzPro,openGruntzPro } from '../lib/gruntz-pro.js'
import { freeCataloguePlan } from '../lib/gruntz-routine-access.js'
import { useCoachGate } from '../lib/use-coach-gate.js'

function CoachChoices({close, pro}) {
  const nav = useNavigate()
  const choose = mode => {
    close()
    if (!pro) return openGruntzPro(t('AI Coach'))
    nav('/coach/intake?plan=' + mode)
  }
  return <div style={{ marginBottom: 14 }}>
    <div className="small dim" style={{ marginBottom: 6 }}>{t('AI Coach')} · Pro</div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <Button variant="tinted" size="sm" style={{ flex: '1 1 125px', minHeight: 44 }} icon="sparkles" onClick={() => choose('library')}>{t('Pick a plan')}</Button>
      <Button variant="tinted" size="sm" style={{ flex: '1 1 125px', minHeight: 44 }} icon="plus" onClick={() => choose('custom')}>{t('Build my plan')}</Button>
    </div>
  </div>
}

const PAGE=24
const info = p => [p.days && t('{0} days per week',p.days),p.duration && (p.duration+' '+t('min')),p.level && t(p.level)].filter(Boolean).join(' · ')
function RoutineLibrary({close}){
  const coach = useCoachGate()
  const heading = useRef(null)
  const listOffset = useRef(0)
  const [query,setQuery]=useState(''),[plan,select]=useState(null),[scope,filter]=useState('all'),[limit,more]=useState(PAGE),pro=useGruntzPro()
  const index=useMemo(()=>builtinIndex().map(p=>({p,search:[p.title,p.description,p.level,...(p.categories||[]),...(p.equipmentKeys||[]),...[...new Set(p.sessions.flatMap(s=>s.exercises.map(e=>e.id)))].map(id=>EXIDX[id]?exerciseNameFor(EXIDX[id]):id)].join(' ').replaceAll('_',' ').toLocaleLowerCase()})),[])
  const found=useMemo(()=>{const terms=query.trim().toLocaleLowerCase().split(/\s+/);return index.filter(({p,search})=>(scope==='all'||(scope==='free'?freeCataloguePlan(p.id):!freeCataloguePlan(p.id)))&&terms.every(q=>search.includes(q)))},[index,query,scope])
  // The sheet itself scrolls. Open long plans at the top and return to the same result.
  useLayoutEffect(() => {
    const sheet = heading.current?.closest('.sheet')
    if (sheet) sheet.scrollTop = plan ? 0 : listOffset.current
  }, [plan])
  function preview(entry) {
    listOffset.current = heading.current?.closest('.sheet')?.scrollTop || 0
    select(entry)
  }
  if(plan){
    const locked=!freeCataloguePlan(plan.id)&&!pro
    const add=()=>{close();if(locked){openGruntzPro('Add this plan and unlock the full routine library.');return}planImportSheet(bundledPlanPreview(plan,useStore.getState().S.unit||'kg'))}
    return <><button ref={heading} type="button" className="plan-textbtn" onClick={()=>select(null)}>‹ {t('Routine library')}</button><h3>{plan.title}</h3>
      {plan.description&&<p className="small">{plan.description}</p>}<p className="small dim">{info(plan)}</p>
      {(plan.equipmentKeys||[]).length>0&&<p className="small">{plan.equipmentKeys.map(k=>k.replaceAll('_',' ')).join(', ')}</p>}
      {(locked?plan.sessions.slice(0,1):plan.sessions).map((s,i)=><section key={i}><h4>{s.name}</h4><div className="list">{(locked?s.exercises.slice(0,2):s.exercises).map((e,j)=><button type="button" className="item" key={e.id+j} aria-haspopup="dialog" onClick={()=>exerciseDetailSheet(EXIDX[e.id])}><Thumb ex={EXIDX[e.id]}/><div className="grow"><div className="tt">{exerciseNameFor(EXIDX[e.id])}</div><div className="ss">{e.prescriptionLabel || (e.sets+' × '+(e.sec?e.sec+' s':e.reps+' '+t('reps')))}{e.rest>0&&' · '+t('Rest')+' '+e.rest+' s'}{e.note&&' · '+e.note}</div>{e.substitutionFor&&!e.note?.includes(e.substitutionFor)&&<small className="dim">Alternative for {e.substitutionFor}</small>}</div><Icon name="chevronRight" className="chev"/></button>)}</div></section>)}
      {locked&&<p className="small dim">Preview of the first session. Unlock all {plan.sessions.length} sessions and their full prescriptions with Pro.</p>}
      {plan.author&&<p className="small dim">{plan.url?<a href={plan.url} target="_blank" rel="noreferrer">{plan.author}</a>:plan.author}{plan.license&&<> · {plan.license==='CC BY 4.0'?<a href="https://creativecommons.org/licenses/by/4.0/">{plan.license}</a>:plan.license}</>}</p>}
      <Button variant="primary" onClick={add}>{locked?'Unlock with Gruntz Pro':t('Add to my plan')}</Button></>
  }
  return <><h3 ref={heading}>{t('Routine library')}</h3>
    {coach.ok && <CoachChoices close={close} pro={pro} />}
    <input className="field" type="search" aria-label={t('Search routines')} placeholder={t('Search routines')} value={query} onChange={e=>{setQuery(e.target.value);more(PAGE)}}/>
    <div style={{marginTop:10}}>
      <Segmented value={scope} options={[
        { value:'all', label:t('All plans') }, { value:'free', label:t('Free starters') }, { value:'pro', label:t('Pro plans') }
      ]} onChange={value => { filter(value); more(PAGE) }} />
    </div>
    <p className="small dim" style={{ margin: "10px 0 6px" }} aria-live="polite">{tn('{0} routine','{0} routines',found.length)}</p>
    <div className="list">{found.slice(0,limit).map(({p})=><button type="button" className="item" key={p.id} onClick={()=>preview(p)}><div className="grow"><div className="tt">{p.title}</div><div className="ss">{[freeCataloguePlan(p.id)?'Free starter':'Pro',info(p)].filter(Boolean).join(' · ')}</div></div><Icon name="chevronRight" className="chev"/></button>)}</div>
    {found.length>limit&&<Button onClick={()=>more(limit+PAGE)}>Show more plans</Button>}{!found.length&&<p>Try an exercise name, equipment, or a different search.</p>}</>
}
export const openRoutineLibrary=()=>useUI.getState().openSheet(close=><RoutineLibrary close={close}/>)
