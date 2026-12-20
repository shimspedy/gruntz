// A native/web bundle substitutes the operator-managed Gruntz runtime here.
import type { Db } from '@/db'
import type { User } from '@/server/session'
import { providerFor } from './providers'
import { loadAiConfig } from './settings'

export async function resolveProvider(db:Db,user:User) {
  return providerFor((await loadAiConfig(db)).cfg,user.id)
}
export async function managedStatus(_db:Db,_user:User):Promise<null | {enabled:boolean,available:boolean,provider:string,model:string|null,thirdParty:boolean,consentRequired:boolean,canConfigure:boolean,photoRetentionDays:number}> {return null}
