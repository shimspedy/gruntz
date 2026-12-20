// Only the parent can authorize Gruntz's managed inference endpoint. Matching foods, converting
// units and confirming portions stay inside the local nutrition service. No server address or key
// is ever configured/read here; only the meal the person expressly approved can leave this profile.
import type { Db } from '@/db'
import type { User } from '@/server/session'
import { AiProviderError, type VisionProvider } from '@/modules/ai/providers'
import type { AiReply, AiRequest, FromWorker, ToWorker } from '../protocol'

const scope = self as unknown as Pick<Worker,'postMessage'|'addEventListener'>
let id = 0
const waiting = new Map<number,(reply:AiReply)=>void>()
scope.addEventListener('message', (event:MessageEvent<ToWorker>)=>{
  const m=event.data
  if(m.type==='managed-ai-reply') waiting.get(m.id)?.(m.reply)
})
function call(input:AiRequest, signal:AbortSignal):Promise<AiReply> {
  return new Promise((resolve,reject)=>{
    const key=++id
    const clear=()=>{waiting.delete(key);signal.removeEventListener('abort',abort)}
    const abort=()=>{clear();reject(new AiProviderError('timeout','Gruntz AI did not answer in time.'))}
    if(signal.aborted) {abort();return}
    waiting.set(key,reply=>{clear();resolve(reply)})
    signal.addEventListener('abort',abort,{once:true})
    scope.postMessage({type:'managed-ai',id:key,input} satisfies FromWorker)
  })
}
export async function managedStatus(_db:Db,user:User) {
  let reply:AiReply
  try { reply=await call({kind:'status'},AbortSignal.timeout(8000)) }
  catch { reply={status:503,body:{}} }
  const provider = reply.body.provider === 'OpenAI' ? 'OpenAI' : 'Gruntz AI'
  return {proRequired:reply.body.proRequired===true,enabled:reply.status===200 && reply.body.enabled===true,available:reply.status===200 && reply.body.available===true,provider,model:null,thirdParty:true,consentRequired:!user.settings.aiPhotoConsent,canConfigure:false,photoRetentionDays:user.settings.photoRetentionDays}
}
export async function resolveProvider(_db:Db,user:User):Promise<VisionProvider> {
  return {
    id:'Gruntz AI',model:'Gruntz AI',thirdParty:true,
    ping:async()=>true,
    async analyze(image,signal,locale='en',task){
      if(!user.settings.aiPhotoConsent) throw new AiProviderError('refused','Enable Gruntz AI in Nutrition Settings first.')
      const input:AiRequest = task?.kind==='text'
        ? {kind:'describe',text:task.text??'',locale,consent:true}
        : {kind:task?.kind==='label'?'label':'photo',image,locale,consent:true}
      const r=await call(input,signal)
      if(r.status>=200 && r.status<300 && r.body.result!=null) return r.body.result
      if(r.status===429) throw new AiProviderError('rate_limit','Too many Gruntz AI requests. Try again later.')
      if(r.status===413) throw new AiProviderError('too_large','Choose a smaller JPEG image.')
      if(r.status===422) throw new AiProviderError('refused','Gruntz AI could not read that input.')
      throw new AiProviderError('unavailable','Gruntz AI is unavailable. You can still add foods manually.')
    }
  }
}
