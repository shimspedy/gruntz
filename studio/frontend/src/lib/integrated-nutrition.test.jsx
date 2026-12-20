// @vitest-environment happy-dom
import {describe,expect,it} from 'vitest'
import {makeNutritionBridge,nutritionProfileKey,nutritionScope,NUTRITION_READING} from './integrated-nutrition.js'
import { readingsOf } from './weigh-ins.js'
const date='2026-12-11'
const meal=(name,energy,protein)=>({date,name,nutrients:{energy,protein}})
const mine={user:{id:'same'},sync:{server:'https://one.test'},S:{workouts:[],unit:'lb',_ts:1}}
function account() {
  const session=structuredClone(mine)
  session.update=fn=>{const s={...session.S};fn(s);session.S=s}
  return session
}
describe('built-in Nutrition',()=>{
  it('uses separate worker storage for each server/account and blocks stale diary writes',()=>{
    const st=account(), id=nutritionProfileKey(st), a=makeNutritionBridge(id,()=>st)
    expect(a.scope).toMatch(/^[a-f0-9]{64}$/)
    expect(a.read(0).state.unit).toBe('lb')
    expect(a.read(1)).toBeNull()
    st.sync.server='https://two.test'
    expect(a.scope).not.toBe(nutritionScope(nutritionProfileKey(st)))
    expect(()=>a.commit({'diary_entries/1':meal('A',100,3)})).toThrow()
    expect(st.S.nutritionRecords).toBeUndefined()
    st.sync.server='https://one.test';a.close()
    expect(()=>a.read(0)).toThrow()
  })
  it('awaits durable diary saves and adds a Nutrition weigh-in beside the one from Training', async () => {
    const st = account()
    st.S.bodyweight = [{ d:date, w:170 }]
    let release
    st.flushNutrition = () => new Promise(resolve => { release = resolve })
    const bridge = makeNutritionBridge(nutritionProfileKey(st), () => st)
    const key = 'body_weights/' + date
    const pending = bridge.commit({ [key]:{ date, weight_kg:81, source:'manual' } })
    expect(st.S.nutritionRecords[key].value.weight_kg).toBe(81)
    const day = st.S.bodyweight.find(b => b.d === date)
    expect(readingsOf(day).map(r => [r.id === NUTRITION_READING, r.w])).toEqual(expect.arrayContaining([[false, 170], [true, st.S.unit === 'lb' ? 178.6 : 81]]))
    expect(readingsOf(day)).toHaveLength(2)
    release('saved')
    await expect(pending).resolves.toBe('saved')
    bridge.close()
    expect(() => bridge.commit({ [key]:null })).toThrow()
  })
})
