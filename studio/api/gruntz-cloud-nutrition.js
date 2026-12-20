// Shared by the phone and the Gruntz sync service. A diary is a map of
// independently stamped rows. The worker database, image store and credentials
// are never part of a cloud backup.
const localTables = new Set([
  'recent_searches','ai_analyses','nutrition_targets','body_weights','body_measurements',
  'check_ins','summary','user_imports',
])
const tableOf = key => key.slice(0,key.indexOf('/'))
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const stamp = row => object(row) && Number.isSafeInteger(row._ts) && row._ts >= 0
const healthSource = row => ['source','source_kind','provider'].some(field =>
  typeof row?.[field]==='string' && /health|google[ _-]?fit/i.test(row[field]))
const fileData = /^\s*(?:data:|file:|blob:|content:\/\/|\/9j\/|iVBORw0KGgo|R0lGOD[lh]|UklGR\w{6}XRUJQ)/i

// Match the public fields of the worker's schema. Newly added local columns,
// even inside a saved meal, stay private until explicitly supported here.
const scalar = v => typeof v==='string' ? fileData.test(v) ? undefined : v :
  Number.isFinite(v) || typeof v==='boolean' || v===null ? v : undefined
const list = (fn=scalar) => v => Array.isArray(v) ? v.map(fn).filter(x=>x!==undefined) : undefined
const nullable = fn => v => v===null ? null : fn(v)
const map = accept => v => object(v) ? Object.fromEntries(Object.entries(v).filter(([k,x])=>accept(k,x))) : undefined
function fields(names,children={}) {
  const allowed = new Set(names.split(' ').filter(Boolean))
  return v => {
    if(!object(v) || healthSource(v)) return
    const out = {}
    for(const [k,x] of Object.entries(v)) {
      const value = Object.hasOwn(children,k) ? children[k](x) : allowed.has(k) ? scalar(x) : undefined
      if(value!==undefined) out[k]=value
    }
    return out
  }
}
const codes = new Set((
  'energy protein carbohydrate fat fibre sugars starch saturated_fat monounsaturated_fat polyunsaturated_fat trans_fat '+
  'omega3_ala omega3_epa omega3_dha cholesterol sodium potassium calcium magnesium phosphorus iron zinc copper manganese selenium iodine '+
  'vitamin_a vitamin_b1 vitamin_b2 vitamin_b3 vitamin_b5 vitamin_b6 vitamin_b7 vitamin_b9 vitamin_b12 vitamin_c vitamin_d vitamin_e vitamin_k '+
  'water alcohol caffeine creatine'
).split(' '))
const nutrients = map((k,x)=>codes.has(k) && Number.isFinite(x))
const flags = map((k,x)=>codes.has(k) && ['trace','estimated','derived','calculated','partial'].includes(x))
const servings = list(fields('id label quantity unit'))
const snapshot = fields('foodId recipeId source sourceId name brand basisUnit density defaultServingId license attribution capturedFrom label',{
  nutrients,flags,servings,packageQuantity:nullable(fields('quantity unit')),
})
const supplementSnapshot = fields('supplementId brand name category servingQuantity servingUnit servingWeightG barcode source license',{
  ingredients:list(fields('name amount unit form amountBasis nutrientCode elementalAmount elementalSource')),
})
const sharedSettings = {
  mealSlots:list(fields('id name')),
  mealPlan:list(fields('id mealId slot',{days:list()})),
}
const tables = {
  prefs:fields('',sharedSettings),
  foods:fields('id source source_id name brand category barcode basis_unit density default_serving_id package_quantity package_unit '+
    'ingredients_text license attribution source_url language completeness status created_by review_note duplicate_of search_text '+
    'imported_at source_updated_at created_at updated_at',{
    nutrients,nutrient_flags:flags,servings,
    names:map((k,x)=>/^[a-z]{2,3}(?:[-_][a-zA-Z]{2,4})?$/.test(k) && typeof x==='string' && !fileData.test(x)),
    scores:fields('nutriscore nova',{allergens:list(),traces:list()}),quality_flags:list(),
  }),
  food_barcodes:fields('food_id barcode'),
  favourite_foods:fields('user_id food_id created_at'),
  user_servings:fields('id user_id food_id label quantity unit created_at'),
  recipes:fields('id user_id name servings cooked_weight_g notes created_at updated_at'),
  recipe_ingredients:fields('id recipe_id position food_id amount unit',{snapshot}),
  diary_entries:fields('id user_id date meal_slot position food_id recipe_id source_kind name food_name brand amount unit '+
    'equivalent_quantity equivalent_unit estimated note saved_meal_id created_at updated_at',{nutrients,nutrient_flags:flags,snapshot}),
  saved_meals:fields('id user_id name created_at',{items:list(fields('foodId recipeId name amount unit',{snapshot}))}),
  supplements:fields('id owner_id source source_id brand name category form serving_quantity serving_unit serving_weight_g '+
    'servings_per_container barcode license attribution source_url search_text created_at updated_at'),
  supplement_ingredients:fields('id supplement_id position name amount unit form amount_basis nutrient_code elemental_amount elemental_source notes'),
  user_supplements:fields('id user_id supplement_id favourite counts_toward_totals notes active created_at',{
    schedule:nullable(fields('servings',{times:list(),days:list()})),
  }),
  supplement_intakes:fields('id user_id supplement_id date taken_at scheduled_time servings counts_toward_totals notes created_at',{
    nutrients,nutrient_flags:flags,snapshot:supplementSnapshot,
  }),
  day_notes:fields('user_id date text updated_at'),
}

export function isCloudNutritionKey(key) {
  return typeof key === 'string' && key.length<=600 && key.includes('/') && !key.endsWith('/') &&
    Object.hasOwn(tables,tableOf(key)) && (!key.startsWith('prefs/') || key==='prefs/settings')
}

export function isNutritionKey(key) {
  return isCloudNutritionKey(key) || key==='prefs/display' || (typeof key==='string' && key.length<=600 && key.includes('/') &&
    localTables.has(tableOf(key)))
}

export function cloudNutritionRecords(records) {
  const out={}
  if(!object(records))return out
  for(const [key,row] of Object.entries(records)) {
    if(!isCloudNutritionKey(key) || !stamp(row)) continue
    if(row.value===null) {
      out[key]={_ts:row._ts,value:null}
      continue
    }
    const value=tables[tableOf(key)](row.value)
    if(!value || !Object.keys(value).length) continue
    for(const field of ['user_id','created_by','owner_id']) if(value[field]!=null) value[field]='self'
    out[key]={_ts:row._ts,value}
  }
  return out
}

// The caller has already merged the portable rows by timestamp, including
// deletions. Only reattach private state belonging to this same signed-in phone.
export function restoreCloudNutritionRecords(merged,local) {
  const out=cloudNutritionRecords(merged)
  if(!object(local)) return out
  for(const [key,row] of Object.entries(local)) {
    if(!stamp(row)) continue
    const table=tableOf(key)
    if(localTables.has(table) || key==='prefs/display' || healthSource(row.value)) {
      out[key]=row
      continue
    }
    if(!object(row.value)) continue
    if(key==='prefs/settings') {
      const settings=Object.fromEntries(Object.entries(row.value).filter(([k])=>!Object.hasOwn(sharedSettings,k)))
      if(Object.keys(settings).length && !out[key]?.value) out[key]={_ts:row._ts,value:{}}
      if(out[key]?.value) Object.assign(out[key].value,settings)
      continue
    }
    if(!out[key]?.value) continue
    const fields=table==='diary_entries'?['ai_analysis_id','import_id']:table==='foods'?['image_url','image_license']:[]
    for(const field of fields) if(Object.hasOwn(row.value,field)) out[key].value[field]=row.value[field]
  }
  return out
}
