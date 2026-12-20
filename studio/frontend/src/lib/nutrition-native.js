// The embedded local diary can request only its own health, barcode and notification operations.
// No native capability is exposed to standalone or remote pages.
const reminder = id => Number.isInteger(id) && id>=4_200_000 && id<4_200_000+8*1440
const permitted = {
  OnHealth: new Set(['status','requestPermissions','saveDay','removeDay','openSettings']),
  BarcodeScanner: new Set(['scan']),
  LocalNotifications: new Set(['requestPermissions','checkPermissions','checkExactNotificationSetting','getPending','cancel','schedule']),
}
const getCap = () => typeof window!=='undefined' ? window.Capacitor : null
export function diaryNative(check, capFn=getCap, scanner=async()=>{const m=await import('./scan.js');return m.scanCode()}) {
  function hasPlugin(name) {
    const c=capFn()
    if(!permitted[name] || !c?.isNativePlatform?.()) return false
    if(name==='BarcodeScanner' && import.meta.env.VITE_IOS_SIMULATOR==='1' && c.getPlatform?.()==='ios') return false
    return Boolean(c.PluginHeaders?.some(h=>h.name===name))
  }
  return {
    platform() { check(); const c=capFn();return c?.isNativePlatform?.()?c.getPlatform():'web' },
    hasPlugin(name){check();return hasPlugin(name)},
    async invoke(plugin, method, options={}) {
      check()
      if(!hasPlugin(plugin) || !permitted[plugin].has(method)) throw new Error('This feature is unavailable on this device.')
      const c=capFn()
      if(plugin==='BarcodeScanner') {
        const b=await scanner();check()
        return {barcodes:b?[{rawValue:b.value,format:({ean13:'EAN_13',ean8:'EAN_8',upca:'UPC_A',upce:'UPC_E',code128:'CODE_128',code39:'CODE_39',qr:'QR_CODE'})[b.fmt] || String(b.fmt||'UNKNOWN').toUpperCase()}]:[]}
      }
      if(plugin==='LocalNotifications') {
        if(method==='getPending') {
          const p=await c.nativePromise(plugin,'getPending',{});check()
          return {notifications:(p.notifications||[]).filter(n=>reminder(Number(n.id)))}
        }
        if(method==='schedule'||method==='cancel') {
          const entries=options.notifications
          if(!Array.isArray(entries)||!entries.every(x=>reminder(x?.id))) throw Error('Invalid nutrition reminder.')
          if(method==='schedule' && c.getPlatform()==='ios') {
            const p=await c.nativePromise(plugin,'getPending',{});check()
            const free=Math.max(0,64-(p.notifications||[]).filter(n=>!reminder(Number(n.id))).length)
            options={notifications:entries.slice(0,free)}
          }
        }
      }
      const result=await c.nativePromise(plugin,method,options);check();return result
    },
  }
}
export async function clearNutritionReminders(c=getCap()) {
  if(!c?.isNativePlatform?.() || !c.PluginHeaders?.some(h=>h.name==='LocalNotifications')) return
  const {notifications=[]}=await c.nativePromise('LocalNotifications','getPending',{})
  const items=notifications.map(x=>({id:Number(x.id)})).filter(x=>reminder(x.id))
  if(items.length) await c.nativePromise('LocalNotifications','cancel',{notifications:items})
}
