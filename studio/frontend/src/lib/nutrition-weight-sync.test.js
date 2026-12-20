// @vitest-environment happy-dom
// One body weight for Training and Nutrition (lib/integrated-nutrition.js mirrorNutritionWeights).
import { describe, expect, it } from 'vitest'
import { mirrorNutritionWeights, NUTRITION_READING } from './integrated-nutrition.js'
import { readingsOf } from './weigh-ins.js'

const row = (date, kg, extra = {}) => ({ ['body_weights/' + date]: { id: 'r1', date, weight_kg: kg, source: 'manual', user_id: 'self', ...extra } })
const day = (S, d) => (S.bodyweight || []).find(b => b.d === d)

describe('a weigh-in made in Nutrition', () => {
  it('becomes that day’s reading in Training, in the profile’s unit', () => {
    const S = { unit: 'kg', bodyweight: [] }
    expect(mirrorNutritionWeights(S, row('2026-12-17', 81.4), 1797565825619)).toBe(true)
    expect(day(S, '2026-12-17').w).toBe(81.4)
    expect(readingsOf(day(S, '2026-12-17'))).toEqual([expect.objectContaining({ id: NUTRITION_READING, w: 81.4, src: 'nutrition' })])
    const lb = { unit: 'lb', bodyweight: [] }
    mirrorNutritionWeights(lb, row('2026-12-17', 81.4))
    expect(day(lb, '2026-12-17').w).toBe(179.5)
  })
  it('corrects the same reading when edited there, beside Training’s own readings of the day', () => {
    const S = { unit: 'kg', bodyweight: [{ d: '2026-12-17', w: 80.9, t: 1 }] }
    mirrorNutritionWeights(S, row('2026-12-17', 81.4), 100)
    mirrorNutritionWeights(S, row('2026-12-17', 81.0), 200)
    const rs = readingsOf(day(S, '2026-12-17'))
    expect(rs).toHaveLength(2)
    expect(rs.find(r => r.id === NUTRITION_READING).w).toBe(81.0)
    expect(rs.some(r => r.w === 80.9)).toBe(true)
  })
  it('goes when deleted there, and leaves Training’s own readings alone', () => {
    const S = { unit: 'kg', bodyweight: [] }
    mirrorNutritionWeights(S, row('2026-12-17', 81.4), 100)
    expect(mirrorNutritionWeights(S, { 'body_weights/2026-12-17': null }, 200)).toBe(true)
    expect(day(S, '2026-12-17')).toBeUndefined()
    const mixed = { unit: 'kg', bodyweight: [{ d: '2026-12-18', w: 80.2, t: 1 }] }
    expect(mirrorNutritionWeights(mixed, { 'body_weights/2026-12-18': null }, 300)).toBe(false)
    expect(day(mixed, '2026-12-18').w).toBe(80.2)
  })
  it('never echoes Training’s own weights back, nor rewrites an unchanged weight', () => {
    const S = { unit: 'kg', bodyweight: [] }
    expect(mirrorNutritionWeights(S, row('2026-12-17', 81.4, { source: 'opengym' }))).toBe(false)
    expect(S.bodyweight).toEqual([])
    mirrorNutritionWeights(S, row('2026-12-17', 81.4), 100)
    const before = JSON.stringify(S)
    expect(mirrorNutritionWeights(S, row('2026-12-17', 81.4), 999)).toBe(false)
    expect(JSON.stringify(S)).toBe(before)
  })
  it('ignores everything that is not a body weight, and bad dates', () => {
    const S = { unit: 'kg', bodyweight: [] }
    expect(mirrorNutritionWeights(S, { 'diary_entries/1': { date: '2026-12-17' }, 'body_weights/nope': { weight_kg: 80 } })).toBe(false)
    expect(S.bodyweight).toEqual([])
  })
})
