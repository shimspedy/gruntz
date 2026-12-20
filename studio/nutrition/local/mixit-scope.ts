// The worker URL contains only an opaque digest. No account, server address or token is logged.
export function workerScope(url:string) {
  const s = new URL(url).searchParams.get('scope')
  if (!s || !/^[a-f0-9]{64}$/.test(s)) throw new Error('Open Nutrition from your Gruntz profile.')
  return 'mixit-food-' + s
}
import { hostBridge } from '../src/lib/client/host'
export function parentBridge() {
  const bridge = hostBridge<{scope:string,ai:(input:import('./protocol').AiRequest)=>Promise<import('./protocol').AiReply>,share:(action:string,input?:Record<string,unknown>)=>Promise<any>,read:(version:number)=>Snapshot|null,commit:(rows:Patch)=>void|Promise<void>}>()
  if (!bridge || !/^[a-f0-9]{64}$/.test(bridge.scope)) throw new Error('Open Nutrition from your Gruntz profile.')
  return bridge
}
export type Row = Record<string, any>
export type Patch = Record<string,Row|null>
export type Snapshot = { version:number, records:Record<string,{value:Row|null,_ts:number}>,displayName:string,lang:string,theme:string,state:Row }
