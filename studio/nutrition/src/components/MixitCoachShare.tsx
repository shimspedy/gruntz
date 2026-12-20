'use client'
import {useEffect,useState} from 'react'
import {parentBridge} from '../../local/mixit-scope'
import {Section} from './ui'

const options=[
  ['foods','Foods and meal names'],['notes','Diary notes'],['body','Body weight and measurements'],['training','Workout summaries and strength trends'],['checkins','Nutrition check-ins']
] as const
type Link = {id:string,name:string,expires:number,includes:Record<string,boolean>}

export function MixitCoachShare() {
  const [available,canShare]=useState<boolean|null>(null),[links,setLinks]=useState<Link[]>([]),[label,setLabel]=useState(''),[days,duration]=useState(30)
  const [includes,setIncludes]=useState<Record<string,boolean>>({}),[consent,confirm]=useState(false),[url,setUrl]=useState(''),[newId,setId]=useState('')
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  useEffect(()=>{let live=true;Promise.resolve().then(()=>parentBridge().share('list')).then(x=>{if(live){canShare(x.available);setLinks(x.links||[])}}).catch(e=>{if(live)setError(String(e.message||e))});return ()=>{live=false}},[])
  async function submit(id?:string) {
    setBusy(true);setMessage('');setError('')
    try{
      const bridge=parentBridge()
      if (id){await bridge.share('revoke',{id});setLinks(a=>a.filter(x=>x.id!==id));if(id===newId)setUrl('');setMessage('Link revoked.')}
      else{const r=await bridge.share('create',{name:label,days,includes,consent,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone})
        if(!r.available){canShare(false);return}
        setLinks(a=>[...a,r.link]);setUrl(r.url);setId(r.link.id);confirm(false);setMessage('Link created. Copy it now to share with your coach.')
      }
    }catch(e){setError(e instanceof Error?e.message:'The server could not be reached.')}finally{setBusy(false)}
  }
  return <Section title="Coach sharing"><div className="p-4 grid gap-3">
    {error&&<p role="alert" className="small">{error}</p>}
    {available===null&&!error&&<p>Checking your Gruntz profile…</p>}
    {available===false&&<p>Sign in to your Gruntz account to share a read-only coach link.</p>}
    {available&&<>
      <p>Anyone with a link can read your first name and the past four weeks of daily calorie and macro totals and targets. You decide whether to include anything else. Photos are private.</p>
      <label>Link name<input className="field" maxLength={60} value={label} placeholder="Coach" onChange={e=>setLabel(e.target.value)}/></label>
      <label>Expires after <select value={days} onChange={e=>duration(Number(e.target.value))}>{[7,30,90].map(n=><option key={n} value={n}>{n} days</option>)}</select></label>
      <fieldset><legend>Optional details</legend>{options.map(([k,v])=><label className="flex gap-2 py-1" key={k}><input type="checkbox" checked={!!includes[k]} onChange={e=>{setIncludes({...includes,[k]:e.target.checked});confirm(false)}}/>{v}</label>)}</fieldset>
      <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>confirm(e.target.checked)}/>I agree to share these details with anyone who has this link.</label>
      <button className="btn tinted" type="button" disabled={busy||!consent} onClick={()=>void submit()}>Create coach link</button>
      {url&&<><label>New read-only link<input aria-label="New read-only link" className="field" value={url} readOnly onFocus={e=>e.target.select()}/></label>
        <button className="btn plain" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(url);setMessage('Link copied.')}catch{setMessage('Select the link above and copy it.')}}}>Copy link</button></>}
      <p className="small muted">Links update when your Gruntz diary syncs. Revoking a link ends future access. The link cannot be displayed again after leaving this screen.</p>
      {links.map(l=><div className="flex items-center gap-2 justify-between" key={l.id}><span>{l.name}<small className="block">Expires {new Date(l.expires).toLocaleDateString()}</small></span><button className="btn plain sm" type="button" disabled={busy} onClick={()=>void submit(l.id)}>Revoke {l.name}</button></div>)}
    </>}
    {message&&<p className="small" role="status">{message}</p>}
  </div></Section>
}
