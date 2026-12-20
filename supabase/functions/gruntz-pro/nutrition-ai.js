import {Buffer} from 'node:buffer'
import {analysisJsonSchema,describedJsonSchema,labelJsonSchema,labelPrompt,promptFor,describePrompt} from './nutrition-prompts.js'
import {endpointUrl} from '../../../studio/api/coach/core/adapters/http.js'
import {wantsCompletionTokens} from '../../../studio/api/coach/core/adapters/openai.js'
const schemas={photo:analysisJsonSchema,label:labelJsonSchema,describe:describedJsonSchema}
const localeIds=new Set(['en','de','fr','it','es','pt','vi','zh-Hans','zh-Hant'])
const maxBytes=2621440
const failure=(status,code,message)=>Object.assign(new Error(message),{status,code})
export function inputFor(b){
  if(!b||!Object.hasOwn(schemas,b.kind))throw failure(400,'invalid_request','Choose a meal photo, food label or meal description.')
  if(b.consent!==true)throw failure(403,'consent_required','Agree to send this item for an estimate first.')
  const keys=b.kind==='describe'?['kind','consent','locale','text']:['kind','consent','locale','image']
  if(Object.keys(b).some(k=>!keys.includes(k)))throw failure(400,'invalid_request','Unexpected estimate field.')
  const locale=localeIds.has(b.locale)?b.locale:'en'
  if(b.kind==='describe') {
    if(typeof b.text!=='string'||!b.text.trim()||b.text.length>1000)throw failure(400,'invalid_description','Use a meal description between 1 and 1000 characters.')
    return {schema:schemas[b.kind],prompt:describePrompt('[See the separate meal description.]',locale),content:b.text.trim()}
  }
  if(typeof b.image!=='string'||b.image.length>Math.ceil(maxBytes/3)*4)throw failure(413,'too_large','Choose a smaller photo.')
  if(!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(b.image))throw failure(400,'invalid_upload','Choose a JPEG photo.')
  const img=Buffer.from(b.image,'base64')
  if(img.length<4||img.length>maxBytes||img[img.length-2]!==0xff||img[img.length-1]!==0xd9||img.toString('base64')!==b.image)throw failure(400,'invalid_upload','Choose a JPEG photo.')
  return {schema:schemas[b.kind],prompt:b.kind==='photo'?promptFor(locale):labelPrompt,content:[{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+b.image,detail:'low'}}]}
}
// Validate and allowlist the provider reply before returning it. The local diary independently
// validates the result and the user reviews portions and nutrition values before saving.
function validates(s,v){
  const t=v===null?'null':Array.isArray(v)?'array':typeof v
  if(!(Array.isArray(s.type)?s.type:[s.type]).includes(t) || s.enum&&!s.enum.includes(v))return false
  if(t==='object')return s.required.every(k=>Object.hasOwn(v,k)) && Object.keys(v).every(k=>Object.hasOwn(s.properties,k)&&validates(s.properties[k],v[k]))
  if(t==='array')return v.length<=Math.min(s.maxItems||15,15) && v.every(i=>validates(s.items,i))
  if(t==='number')return Number.isFinite(v)&&v>=0&&v<=100000
  if(t==='string')return v.length<=300
  return true
}
async function readReply(r){
  const reader=r.body?.getReader();if(!reader)throw Error('empty')
  let bytes=0;const chunks=[]
  for(;;){const {done,value}=await reader.read();if(done)break
    bytes+=value.byteLength
    if(bytes>131072){await reader.cancel();throw Error('large')}
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export async function inferNutrition(config,body,transport=fetch){
  const {schema,prompt,content}=inputFor(body)
  const model=config.nutrition,base=config.base
  try{
    const r=await transport(endpointUrl(base,'/v1/chat/completions'),{method:'POST',redirect:'error',signal:AbortSignal.timeout(65000),headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},
      body:JSON.stringify({model,store:false,[wantsCompletionTokens({model,base})?'max_completion_tokens':'max_tokens']:2500,response_format:{type:'json_object'},
        messages:[{role:'system',content:prompt+'\nReturn a JSON object with this JSON Schema:\n'+JSON.stringify(schema)},{role:'user',content}]})})
    if(!r.ok){await r.body?.cancel();throw Error('provider')}
    const result=JSON.parse((await readReply(r))?.choices?.[0]?.message?.content)
    if(!validates(schema,result)||result.isFood===false&&result.foods.length)throw Error('format')
    return result
  }catch{throw failure(502,'ai_unavailable','The estimate could not be completed. Try again or enter it manually.')}
}
