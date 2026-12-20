// Match the local diary's foreign keys after two independent offline edits.
// Removing a final serving also drops its (public) catalog row from that
// device's captured subset. The other device may still be using that food.
export function resolveDiaryLinks(merged, here, there) {
  let rows = merged
  function replace(key, value, at) {
    if (rows === merged) rows = {...merged}
    rows[key] = {value, _ts:Math.min(Number.MAX_SAFE_INTEGER, Math.max(at, rows[key]._ts) + 1)}
  }
  function catalog(table, id, owner) {
    if (!id) return
    const key = table + '/' + id
    if (rows[key]?.value !== null) return
    const candidate = here[key]?.value || there[key]?.value
    if (candidate?.[owner] === null) replace(key, candidate, rows[key]._ts)
  }
  const entries = Object.entries(merged)
  for (const [key, {value:v}] of entries) {
    if (!v) continue
    if (key.startsWith('recipe_ingredients/') && merged['recipes/'+v.recipe_id]?.value === null) continue
    if (!key.startsWith('food_barcodes/')) catalog('foods', v.food_id, 'created_by')
    if (!key.startsWith('supplement_ingredients/')) catalog('supplements', v.supplement_id, 'owner_id')
    for (const item of v.items || []) catalog('foods', item.foodId, 'created_by')
  }
  // Explicitly deleted personal items stay deleted. Apply the database's
  // SET NULL / CASCADE actions; logged meals retain their nutrient snapshots.
  const links = Object.entries({food_id:'foods', supplement_id:'supplements', recipe_id:'recipes', saved_meal_id:'saved_meals'})
  for (const [key, {value:v}] of entries) {
    if (!v) continue
    const table = key.split('/')[0]
    for (const [field, parent] of links) {
      if (!v[field]) continue
      const prior = rows[parent+'/'+v[field]]
      if (prior?.value !== null) continue
      if (table === 'diary_entries' || table === 'supplement_intakes' ||
          (table === 'recipe_ingredients' && field === 'food_id')) {
        replace(key, {...rows[key].value, [field]:null}, prior._ts)
      } else {
        replace(key, null, prior._ts)
        break
      }
    }
  }
  return rows
}
