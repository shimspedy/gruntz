// The iframe has its own CSS tree. Read preferences from the live Gruntz shell so
// an accent, text scale or native safe-area change updates both modes together.
(() => {
  if (parent === window) {
    // Coach-share links are intentionally public and read-only. Diary screens require the main account shell.
    if (!/^\/nutrition-app\/share(?:\/index\.html|\/)?$/.test(location.pathname)) location.replace('/#/nutrition')
    return
  }
  let host, body
  try { host=parent.document.documentElement;body=parent.document.body } catch{return}
  // Inside Gruntz the Training/Nutrition switch shows only on the day page, in its first row
  // (mixit-dock.css). Tell the shell whenever this frame is on that page, including client-side
  // navigations, which change the address without a new load.
  document.documentElement.classList.add('mixit-embedded')
  const atHome = () => /^\/nutrition-app\/?(index\.html)?$/.test(location.pathname)
  const report = () => { try { body.classList.toggle('nutrition-home', body.classList.contains('nutrition-open') && atHome()) } catch {} }
  for (const name of ['pushState','replaceState']) {
    const original = history[name]
    history[name] = function (...args) { const r = original.apply(this, args); report(); return r }
  }
  addEventListener('popstate', report)
  addEventListener('pageshow', report)
  report()
  const watch = new MutationObserver(report)
  watch.observe(body, { attributes: true, attributeFilter: ['class'] })
  addEventListener('pagehide', e => { if (!e.persisted) { watch.disconnect(); try { body.classList.remove('nutrition-home') } catch {} } })
  if(!host || !body)return
  const root=document.documentElement
  const measure=parent.document.createElement('span')
  measure.setAttribute('aria-hidden','true')
  measure.style.cssText='position:fixed;pointer-events:none;visibility:hidden;display:block;width:var(--sab,0px);height:0;overflow:hidden'
  body.appendChild(measure)
  const sync=()=>{
    const c=parent.getComputedStyle(host), b=parent.getComputedStyle(body)
    const set=(name,v)=>{if(v)root.style.setProperty('--mixit-dock-'+name,v)}
    for (const [name,token] of Object.entries({accent:'--acc',ink:'--acc-ink',on:'--on-acc',bg:'--bg-el',label:'--label',secondary:'--label-2',sep:'--sep-op',radius:'--r-xl',hair:'--hair',leading:'--lh-body'})) set(name,c.getPropertyValue(token).trim())
    const rem=parseFloat(c.fontSize)||16
    set('family',b.fontFamily);set('caption',rem*0.6875+'px');set('icon',rem*1.5625+'px');set('plus',rem*1.625+'px')
    set('safe',measure.getBoundingClientRect().width+'px')
  }
  sync()
  const m=new MutationObserver(sync)
  m.observe(host,{attributes:true});m.observe(body,{attributes:true})
  const r=new ResizeObserver(sync);r.observe(measure)
  parent.addEventListener('resize',sync)
  window.addEventListener('pagehide',e=>{if(!e.persisted){m.disconnect();r.disconnect();parent.removeEventListener('resize',sync);measure.remove()}},{once:true})
})()
