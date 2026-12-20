import {hasGruntzPro,localBilling,openGruntzPro} from './gruntz-pro.js'
import {api} from './api.js'
import { host } from './gruntz-host.js'
import { manageAccount } from './gruntz-auth.js'

const availability = (enabled, available, proRequired = false) => ({
  status:200,body:{enabled,available,proRequired,provider:localBilling?'OpenAI':'Gruntz AI',thirdParty:true}
})
const failure = (status,code,error) => ({status,body:{code,error}})
const unavailable = () => failure(503,'ai_unavailable','Estimates are unavailable. You can still log foods manually.')
const unauthorized = () => failure(401,'unauthorized','Sign in to Gruntz to use estimates.')

function upgrade() {
  void openGruntzPro('AI meal estimates')
  return {status:402,body:{proRequired:true,enabled:false,available:false,code:'pro-required',error:'AI estimates are included with Gruntz Pro.'}}
}

// Only the chosen item may leave the profile. Never forward worker-supplied
// account information or other diary fields to either inference service.
function estimateInput({kind,text,image,locale}) {
  const language = typeof locale === 'string' && /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(locale) ? locale : 'en'
  if (kind==='describe' && typeof text==='string' && text.trim() && text.length<=1000)
    return {kind,consent:true,locale:language,text:text.trim()}
  if ((kind==='label'||kind==='photo') && typeof image==='string' && image.startsWith('/9j/'))
    return {kind,consent:true,locale:language,image}
  return null
}

// The diary checks per-profile consent before requesting an estimate. The
// host checks again and keeps authentication outside the worker and frame.
export function hostedNutritionAi(check,request=api){
  return async input=>{
    const st=check(), uid=st.user?.id, status=input?.kind==='status'
    if(!uid) return status ? availability(false,false) : unauthorized()
    if(!localBilling && (st.user.deviceLocal || !st.sync?.server))
      return status ? availability(false,false) : unavailable()
    if(!hasGruntzPro(uid)) return status ? availability(false,false,true) : upgrade()
    if (!host()?.signedIn) {
      if (status) return availability(true,false)
      void manageAccount()
      return unauthorized()
    }
    const online=globalThis.navigator?.onLine!==false
    if(status && localBilling) return availability(true,online)

    let item
    if(!status){
      if(input?.consent!==true) return failure(403,'consent_required','Allow AI analysis in Nutrition settings first.')
      item=estimateInput(input)
      if(!item) return failure(400,'invalid_request','Choose a meal photo, food label or meal description.')
      if(item.image?.length > Math.ceil(2621440/3)*4) return failure(413,'too_large','Choose a smaller JPEG photo.')
      if(!online) return unavailable()
    }

    let body
    try {
      if(localBilling){
        const {callGruntzNutrition}=await import('./gruntz-auth.js')
        if(check().user?.id!==uid) return unauthorized()
        if(!hasGruntzPro(uid)) return upgrade()
        body=await callGruntzNutrition(uid,item)
      } else {
        body=await (status ? request('/api/nutrition/ai/status') :
          request('/api/nutrition/ai/estimate',{method:'POST',body:JSON.stringify(item),timeout:75000}))
      }
    } catch(e){
      if(check().user?.id!==uid || e?.status===401) return unauthorized()
      if(e?.status===402) return status ? availability(false,false,true) : upgrade()
      if(e?.status===429) return failure(429,'ai_limited','The estimate limit was reached. Try again later.')
      if(e?.status===413) return failure(413,'too_large','Choose a smaller JPEG photo.')
      if(e?.status===422) return failure(422,'invalid_upload','Gruntz could not read that item.')
      return unavailable()
    }
    if(check().user?.id!==uid) return unauthorized()
    if(status) return {status:200,body}
    if(!body?.result || typeof body.result!=='object' || Array.isArray(body.result)) return unavailable()
    return {status:200,body:{result:body.result}}
  }
}
