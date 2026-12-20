// Run with node src/qa/studio-offline-smoke.cjs after building Studio.
// Isolated Chromium context, fixture hosts and bundled files only. No client secrets.
const assert = require('node:assert/strict')
const { existsSync, statSync } = require('node:fs')
const { extname, resolve, sep } = require('node:path')
const studio = resolve(__dirname,'../../..')
const { chromium } = require(require.resolve('playwright', {paths:[resolve(studio,'nutrition')]}))
const root = resolve(studio, 'native/GruntzStudio')
const types = {
  '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm',
  '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp',
  '.woff2':'font/woff2', '.mp4':'video/mp4', '.txt':'text/plain',
}
const origin = 'http://127.0.0.1:18215'

async function run() {
  assert(existsSync(resolve(root, 'index.html')), 'Build Gruntz Studio first')
  const browser = await chromium.launch({ channel: process.env.STUDIO_BROWSER || 'chrome', headless:true })
  try {
    const ctx = await browser.newContext({ locale:'en-US', viewport:{ width:390,height:844 }, hasTouch:true, isMobile:true, serviceWorkers:'block' })
    const unexpected=[], errors=[]
    await ctx.route('**/*', route => {
      const url=new URL(route.request().url())
      const pathname=decodeURIComponent(url.pathname)
      const path=resolve(root,'.'+pathname + (pathname.endsWith('/')?'index.html':''))
      if (url.origin!==origin || !path.startsWith(root+sep)) {
        unexpected.push(url.origin)
        return route.abort()
      }
      if (!existsSync(path) || !statSync(path).isFile()) {
        errors.push('Missing ' + pathname)
        return route.fulfill({status:404,body:''})
      }
      return route.fulfill({path, contentType:types[extname(path)] || 'application/octet-stream'})
    })
    await ctx.addInitScript(() => {
      if(window.self !== window.top || location.protocol !== 'http:') return
      if(location.hash === '#erase') {
        window.ReactNativeWebView = { postMessage(raw) { window.eraseReply=raw } }
        return
      }
      const uid=localStorage.getItem('test-profile') || 'gruntz-guest'
      const profile={uid,name:'QA',signedIn:uid!=='gruntz-guest',military:true,rank:'Cadet',level:4,unread:3,entry:localStorage.getItem('test-entry')||'nutrition',pro:false}
      if (location.hash === '#/home' && !localStorage.getItem('test-entry')) {
        window.deliverNativeProfile = () => {
          window.__GRUNTZ_HOST__ = profile
          window.dispatchEvent(new Event('gruntz-host'))
        }
      } else window.__GRUNTZ_HOST__ = profile
      window.openedTools=[]
      window.ReactNativeWebView={
        postMessage(raw) {
          const msg=JSON.parse(raw)
          if (msg.action==='coach'||msg.action==='cloud') throw Error('Unexpected service request')
          if (msg.action==='tool') window.openedTools.push(msg.payload.tool)
          const result=msg.action==='history' ? {workouts:[{at:Date.now()-86400000,name:'Leg day',sets:10,kg:430}]} : null
          window.dispatchEvent(new CustomEvent('gruntz-reply',{detail:{id:msg.id,ok:true,result}}))
        }
      }
    })
    const page=await ctx.newPage()
    page.on('pageerror',err=>errors.push(err.message.slice(0,220)))
    page.setDefaultTimeout(30000)
    async function open(uid) {
      if (uid) {
        await page.evaluate(next=>localStorage.setItem('test-profile',next),uid)
        await page.reload({waitUntil:'domcontentloaded'})
      } else await page.goto(origin + '/index.html#/nutrition',{waitUntil:'domcontentloaded'})
      const diary = page.locator('.mixit-nutrition-panel .nutrition-frame')
      await diary.waitFor({state:'visible'})
      await page.waitForFunction(() => document.querySelector('.nutrition-frame')?.shadowRoot
        ?.querySelector('.nutrition-root') && typeof window.__onLocalFetch === 'function')
      assert.equal(await page.locator('.mixit-nutrition-panel iframe').count(),0)
    }
    const note=async text => page.evaluate(async text=>{
      const path=location.origin + '/api/v1/diary/2026-12-11'
      const signal=AbortSignal.timeout(60000)
      const res=await window.__onLocalFetch(text?path+'/note':path,text?{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({text}),signal
      }:{signal})
      if(!res.ok) throw Error('Diary operation failed '+res.status)
      return res.text()
    },text)
    try {
      await page.goto(origin + '/index.html#/home',{waitUntil:'domcontentloaded'})
      await page.evaluate(()=>window.deliverNativeProfile())
      await page.getByRole('switch',{name:'Nutrition mode'}).waitFor({state:'visible'})
      assert.equal(await page.evaluate(async()=>(await indexedDB.databases()).some(db=>db.name==='opengym-media')), false)
      assert.match(await page.locator('body').innerText(),/614/)
      const button=name=>page.getByRole('button',{name,exact:true}).first()
      const tab=name=>page.locator('#tabbar [data-tour=tab-'+name+']').click()
      const checkCoachExit=async prompt=>{
        await tab('plan')
        await button('Coach').click()
        await button(prompt).waitFor({state:'visible'})
        const back=button('Back')
        assert.equal(await back.getAttribute('data-back'),'/plan')
        await back.click()
        await page.waitForURL('**#/plan')
        await button('Coach').waitFor({state:'visible'})
        await page.locator('#tabbar').waitFor({state:'visible'})
      }
      const entry=detail=>page.evaluate(detail=>window.dispatchEvent(new CustomEvent('gruntz-entry',{detail})),detail)
      const checkLayout=async name=>{
        await page.waitForFunction(()=>document.querySelectorAll('#tabbar').length===1)
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflows')
        if(process.env.GRUNTZ_PREVIEW_DIR) {
          await page.waitForTimeout(350)
          await page.screenshot({path:resolve(process.env.GRUNTZ_PREVIEW_DIR,name+'.png')})
        }
      }
      await checkLayout('home')
      await button('Missions').click()
      await checkLayout('missions-expanded')
      const missions=page.locator('.gruntz-missions')
      for (const label of ['Daily challenge','Readiness','Weekly debrief']) await missions.getByText(label,{exact:true}).click()
      assert.match(page.url(),/#\/home$/)
      await button('Missions').click()
      assert.equal(await missions.count(),0)
      for (const name of ['Military tests','Run or ruck','Groups (3)']) await button(name).click()
      assert.deepEqual(await page.evaluate(()=>window.openedTools),['challenge','readiness','debrief','test','track','groups'])
      await page.evaluate(()=>{window.openedTools=[]})
      await button('Training tools').click()
      await page.getByText('Workout cards',{exact:true}).waitFor()
      await checkLayout('tools')
      await page.evaluate(()=>window.dispatchEvent(new Event('gruntz-back')))
      await page.waitForFunction(()=>location.hash==='#/home')
      await page.evaluate(()=>{
        const now=new Date()
        const date=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
        const mission={name:'Raider',title:'Legs and core',date,days:[date],planned:true,done:false}
        window.__GRUNTZ_HOST__={...window.__GRUNTZ_HOST__,mission}
        window.dispatchEvent(new Event('gruntz-host'))
      })
      await page.getByText('Legs and core',{exact:true}).waitFor()
      assert.equal(await page.getByText('Missions',{exact:true}).count(),1)
      await page.locator('[data-tour=today]').getByText('Preview',{exact:true}).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(),/Choose a training plan/)
      await checkLayout('mission')
      await page.locator('[data-tour=today]').click()
      await page.locator('#tabbar [data-tour=start]').click()
      await page.getByText('What are we training?',{exact:true}).waitFor()
      assert.deepEqual(await page.evaluate(()=>window.openedTools),['missions'])
      await button('Cancel').click()
      await page.getByText('What are we training?',{exact:true}).waitFor({state:'hidden'})
      assert.equal(await page.locator('#tabbar [data-tour=start].rec').count(),0)
      await page.locator('#tabbar [data-tour=start]').click()
      await page.locator('.start-today').getByText('Legs and core',{exact:true}).click()
      assert.deepEqual(await page.evaluate(()=>window.openedTools),['missions','missions'])
      await tab('plan')
      await page.getByText('Legs and core',{exact:true}).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(),/No routines yet/)
      await checkLayout('plan')
      await checkCoachExit('Explore Gruntz Pro')
      await tab('stats')
      await button('Explore Gruntz Pro').waitFor()
      await checkLayout('free')
      await page.evaluate(()=>{
        window.__GRUNTZ_HOST__={...window.__GRUNTZ_HOST__,pro:true}
        window.dispatchEvent(new Event('gruntz-host'))
      })
      await page.locator('[data-lifetime-totals]').waitFor()
      assert.match(await page.locator('[data-lifetime-totals]').innerText(),/1 workout.*10 sets/)
      assert.equal(await button('Explore Gruntz Pro').count(),0)
      await checkLayout('stats')
      await checkCoachExit('Sign in to Gruntz')
      console.log('Both Coach gates return to Plan without requiring payment or sign-in.')
      await tab('home')
      for(const [width,height,name] of [[320,670,'small'],[840,700,'wide'],[390,844,'normal']]) {
        await page.setViewportSize({width,height})
        await checkLayout(name)
      }
      await page.evaluate(()=>{
        const profile=window.__GRUNTZ_HOST__
        window.__GRUNTZ_HOST__={...profile,mission:{...profile.mission,done:true},military:false}
        window.dispatchEvent(new Event('gruntz-host'))
      })
      await page.locator('[data-tour=today]').getByText('Done',{exact:true}).waitFor()
      await button('Missions').waitFor({state:'visible'})
      await page.evaluate(()=>{window.openedTools=[]})
      await button('Military tests').click()
      await button('Run or ruck').click()
      assert.deepEqual(await page.evaluate(()=>window.openedTools),['test','track'])
      await button('Settings').click()
      await page.getByText('Training profile',{exact:true}).waitFor()
      await checkLayout('settings')
      await entry('/library')
      await page.waitForFunction(()=>location.hash==='#/library')
      await entry('/plan?view=routines')
      await page.getByText('New routine',{exact:true}).first().waitFor()
      await entry('plans')
      await page.getByText('614 routines',{exact:true}).waitFor()
      console.log('Unified Home, Plan, Stats, tools, warm links, resizes, Android Back and account changes passed.')
      await page.evaluate(()=>localStorage.setItem('test-entry','plans'))
      await page.goto(origin + '/index.html#/plan')
      await page.reload({waitUntil:'domcontentloaded'})
      await page.getByText('614 routines',{exact:true}).waitFor({state:'visible'})
      for(const [label, count] of [['Free starters',8],['Pro plans',606]]) {
        await page.getByText(label,{exact:true}).last().click()
        await page.getByText(count+' routines',{exact:true}).waitFor({state:'visible'})
      }
      await page.evaluate(()=>localStorage.setItem('test-entry','nutrition'))
      console.log('Library opened from native shortcut, with 8 free and 606 Pro plans.')
      // Start directly in Nutrition, independent of the previous library sheet and route.
      await page.goto('about:blank')
      await open()
      await note('guest offline note')
      // The native session, the document and the mounted diary must survive both directions.
      const switcher = page.getByRole('switch', { name:'Nutrition mode' })
      const diary = page.locator('.nutrition-frame')
      // The WebView receives the native entitlement; it never makes a purchase or
      // persists a second copy of the subscription. Exercise both guest and member updates.
      const setPro = async pro => {
        await page.evaluate(value => {
          window.__GRUNTZ_HOST__ = { ...window.__GRUNTZ_HOST__, pro:value }
          window.dispatchEvent(new Event('gruntz-host'))
        }, pro)
        await page.waitForFunction(value => document.querySelector('.nutrition-frame')
          ?.getAttribute('data-gruntz-pro') === String(value), pro)
      }
      await diary.getByRole('button', {name:/Add a note|Note /}).first().click()
      const draft = diary.getByRole('textbox', { name:'Note', exact:true })
      await draft.fill('unsaved meal fixture')
      assert.equal(await page.evaluate(() => window.__GRUNTZ_HOST__.signedIn), false)
      await setPro(true)
      const scroll = diary.locator('.nutrition-scroller')
      const y = await scroll.evaluate(el => el.scrollTop)
      const prior = await page.evaluateHandle(() => document.querySelector('.nutrition-frame')?.shadowRoot)
      await switcher.click()
      await page.waitForURL('**#/home')
      await switcher.click()
      await page.waitForURL('**#/nutrition')
      await draft.waitFor({state:'visible'})
      assert.equal(await page.evaluate(old => !!old && old === document.querySelector('.nutrition-frame')?.shadowRoot, prior), true)
      await prior.dispose()
      assert.equal(await diary.getAttribute('data-gruntz-pro'), 'true')
      assert.equal(await draft.inputValue(), 'unsaved meal fixture')
      assert(Math.abs(await scroll.evaluate(el => el.scrollTop) - y) < 2)
      await page.evaluate(() => window.dispatchEvent(new Event('gruntz-back')))
      await draft.waitFor({state:'hidden'})
      assert.equal(await page.evaluate(() => location.hash), '#/nutrition')
      assert.match(await note(), /guest offline note/)
      await open('gruntz-guest')
      assert.match(await note(), /guest offline note/)
      await setPro(true)
      await open('gruntz-account')
      assert.equal(await diary.getAttribute('data-gruntz-pro'), 'false')
      assert.doesNotMatch(await note(), /guest offline note/)
      await note('member offline note')
      // Simulate an access update from the native shell without a store transaction.
      for (const pro of [true, false]) {
        await setPro(pro)
        assert.match(await note(), /member offline note/)
      }
      await open('gruntz-guest')
      const guest=await note()
      assert.match(guest,/guest offline note/)
      assert.doesNotMatch(guest,/member offline note/)
      await open('gruntz-account')
      assert.match(await note(),/member offline note/)
      // A fresh dedicated WebView gets no normal native host. A hash alone
      // cannot wipe data. Simulate the separate native-only job injection.
      await page.goto('about:blank')
      await page.goto(origin + '/index.html#erase')
      assert.equal(await page.evaluate(()=>localStorage.getItem('gym_owner')), 'gruntz-account')
      const nonce='00000000-0000-4000-8000-000000000001'
      await page.evaluate(nonce=>{
        window.__GRUNTZ_ERASE__={nonce,owners:['gruntz-account']}
        window.dispatchEvent(new Event('gruntz-erase'))
      },nonce)
      await page.waitForFunction(()=>!!window.eraseReply)
      assert.equal(await page.evaluate(()=>window.eraseReply), 'erased:'+nonce)
      assert.equal(await page.evaluate(()=>localStorage.getItem('gym_owner')), null)
      await page.goto('about:blank')
      await open()
      assert.doesNotMatch(await note(),/member offline note|guest offline note/)
      await open('gruntz-guest')
      assert.match(await note(),/guest offline note/)
      console.log('Confirmed deletion cleared the selected account and preserved the guest diary.')
      assert.deepEqual(unexpected,[])
      assert.deepEqual([...new Set(errors)],[])
      console.log('Bundled diary note and profile isolation survived reloads without external network access.')
    } catch (error) {
      console.error('Unexpected origins',unexpected.slice(0,6),'errors',errors.slice(0,10))
      console.error('Host view', (await page.locator('body').innerText()).slice(0,260))
      throw error
    }
  } finally { await browser.close() }
}
run().catch(error=>{ console.error(error); process.exitCode=1 })
