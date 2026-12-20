// The starter packs are bundled on every phone. Imported files do not set catalogue provenance.
export const FREE_CUSTOM_ROUTINES = 3
export const FREE_STARTERS = new Set(['starter/ppl','starter/upper-lower','starter/full-body','starter/5x5','starter/home-bw','starter/dumbbells','starter/bands','starter/hotel'])
export const freeCataloguePlan = id => FREE_STARTERS.has(id)
export const customRoutineCount = rs => (rs || []).reduce((count,r)=>count + (r.gruntzLibrarySource ? 0 : 1),0)
export function exceedsCustomLimit(before,after) {
  if (before===after) return false
  const end=customRoutineCount(after)
  return end>FREE_CUSTOM_ROUTINES && end>customRoutineCount(before)
}
