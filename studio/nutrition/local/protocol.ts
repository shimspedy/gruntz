import type { Patch,Snapshot } from './mixit-scope'
// What the page and the worker say to each other.
export interface LocalRequest {
  id: number
  snapshot?: Snapshot | null
  method: string
  /** path and query, as the page would have asked a server: /api/v1/me?x=1 */
  url: string
  headers: [string, string][]
  body: ArrayBuffer | null
}

export interface LocalResponse {
  id: number
  patch?: Patch
  status: number
  headers: [string, string][]
  body: ArrayBuffer | null
}

// The host owns credentials. Only these finite operations can cross this worker boundary.
export type AiRequest = {kind:'status'} | {kind:'photo'|'label', locale:string, image:string, consent:true} | {kind:'describe',locale:string,text:string,consent:true}
export type AiReply = {status:number,body:{result?:unknown,enabled?:boolean,available?:boolean,proRequired?:boolean,provider?:string}}
export type FromWorker = {type:'managed-ai'; id:number; input:AiRequest} | { type: 'response'; res: LocalResponse } | { type: 'boot'; step: string } | { type: 'boot-error'; message: string }
export type ToWorker = {type:'managed-ai-reply'; id:number; reply:AiReply} | { type: 'request'; req: LocalRequest } | { type: 'abort'; id: number }
