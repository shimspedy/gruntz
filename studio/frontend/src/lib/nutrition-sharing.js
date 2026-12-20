import { api } from './api.js'

// The personal worker never sees session cookies, mobile tokens or a cloud account credential.
export function nutritionSharing(current, request = api) {
  return async function share(action, input={}) {
    const st=current(), server=st.sync?.server
    if (!st.user?.id || !server) return {available:false}
    const path='/api/nutrition/coach-links'
    if (action==='list') {
      const data=await request(path)
      current()
      return {available:true,links:data.links}
    }
    if (action==='revoke') {
      await request(path+'/revoke',{method:'POST',body:JSON.stringify({id:input.id})})
      current()
      return {available:true}
    }
    if(action!=='create')throw Error('Unknown sharing action.')
    const sync=await st.syncNow()
    current()
    if(sync?.status!=='ok')throw Error('Sync your Gruntz profile with your server before creating a link.')
    const result=await request(path,{method:'POST',body:JSON.stringify(input)})
    current()
    const base=new URL(server), link=new URL('/nutrition-app/share/index.html',base)
    if (base.pathname!=='/')link.searchParams.set('app',base.pathname)
    link.hash=result.token
    return {available:true,link:result.link,url:link.href}
  }
}
