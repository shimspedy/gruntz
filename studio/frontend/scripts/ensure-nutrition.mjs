// Build the bundled diary only when its source changes. This is shared by Vite, Docker and
// Capacitor. No network is used after installing the locked build dependencies.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const front = dirname(dirname(fileURLToPath(import.meta.url)))
const nutrition = join(front, '..', 'nutrition')
const bundle = join(front, 'public', 'nutrition-app')
const inputs = ['src','local','drizzle','public','scripts','seed','mobile/package.json','package.json','package-lock.json','postcss.config.mjs','tsconfig.json','LICENSE','NOTICE.md']
const required = ['index.html','local/seed.bundle','local/w/worker.js','local/w/pglite.wasm','local/w/pglite.data','local/w/initdb.wasm','local/pg_trgm.bundle']
const stamp = join(bundle, 'mixit-build.json')
export function checkNutritionBundle(root = bundle) {
  for (const name of required) if (!existsSync(join(root, name))) throw Error('Missing Nutrition asset: ' + name)
  if (!existsSync(join(root,'_next/static'))) throw Error('Missing Nutrition screen chunks')
}
export function nutritionFingerprint() {
  const hash = createHash('sha256')
  function add(base, rel) {
    const full = join(base, rel), data = readFileSync(full)
    hash.update(JSON.stringify([rel, data.length])).update(data)
  }
  function walk(dir) {
    for (const entry of readdirSync(join(nutrition,dir), {withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name.endsWith('.gen.ts')) continue
      if (join(dir, entry.name) === join('local', 'embed', 'generated')) continue // embed-css output
      const rel = join(dir,entry.name)
      if (entry.isDirectory()) walk(rel)
      else if (entry.isFile()) add(nutrition, rel)
    }
  }
  for (const item of inputs) {
    if (['src','local','drizzle','public','scripts','seed'].includes(item)) walk(item)
    else add(nutrition,item)
  }
  add(front, 'scripts/finalize-nutrition.mjs')
  return hash.digest('hex')
}
export function stampNutritionBundle() {
  checkNutritionBundle()
  writeFileSync(stamp, JSON.stringify({version:1, source:nutritionFingerprint()})+'\n')
}
function run(cmd,args,cwd) {
  const r = spawnSync(cmd, args, {cwd, stdio:'inherit',env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}})
  if (r.error) throw r.error
  if (r.status !== 0) throw Error('Nutrition build failed ('+cmd+' '+args.join(' ')+')')
}
export function ensureNutrition() {
  // Nutrition's screens are part of Gruntz's own bundle (nutrition/local/embed), built from
  // ../nutrition with its packages, and styled by a sheet made from its Tailwind source.
  if (!existsSync(join(nutrition, 'node_modules/next/package.json'))) run('npm',['ci','--no-audit','--no-fund'], nutrition)
  run(process.execPath, ['scripts/local/embed-css.mjs'], nutrition)
  // The export still provides the database worker, its assets and the public coach-share page.
  try { checkNutritionBundle(); if (JSON.parse(readFileSync(stamp)).source === nutritionFingerprint()) return } catch { /* missing or stale build */ }
  run(process.execPath, ['scripts/build-mixit.mjs'], nutrition)
  stampNutritionBundle()
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) ensureNutrition()
