// Build the complete nutrition feature into the same web root as Gruntz.
// Only generated output is replaced. The exercise library is elsewhere.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve, join, dirname } from 'node:path'
import { readFile, writeFile, mkdtemp, mkdir, rm, cp, rename, stat, chmod } from 'node:fs/promises'
import { existsSync } from 'node:fs'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const host = resolve(root, '../frontend')
const out = join(root, '.local-out')
const args = process.argv.slice(2)
if (args.some(x => !['app','worker','seed','publish'].includes(x))) throw new Error('Expected app, worker, seed or publish')
if (!args.includes('publish')) execFileSync(process.execPath, [join(root, 'scripts/local/build.mjs'), ...args], {cwd:root, stdio:'inherit'})
for (const file of ['index.html', 'local/w/worker.js', 'local/w/pglite.wasm', 'local/seed.bundle']) {
  if ((await stat(join(out, file))).size === 0) throw new Error('Empty nutrition build output ' + file)
}
const publicDir = join(host,'public')
await mkdir(publicDir,{recursive:true})
const stage = await mkdtemp(join(publicDir,'.staged-nutrition-'))
const dest = join(publicDir, 'nutrition-app')
const prev = stage+'-old'
try {
  await cp(out,stage,{recursive:true, filter:p=>p===out || !p.slice(out.length+1).split('/').some(x=>x.startsWith('.') || x==='app-index.html' || x==='icons')})
  // mkdtemp starts at 0700; nginx runs as an unprivileged user in the image.
  await chmod(stage,0o755)
  // Product dock styles can be refreshed without rebuilding the Next application.
  for (const f of ['mixit-dock.css','mixit-dock.js']) await cp(join(root,'public',f),join(stage,f))
  await mkdir(join(stage,'notices'),{recursive:true})
  await cp(join(root,'LICENSE'),join(stage,'notices','LICENSE.txt'))
  await cp(join(root,'NOTICE.md'),join(stage,'notices','NOTICE.txt'))
  await cp(join(root,'docs','data-sources.md'),join(stage,'notices','data-sources.txt'))
  const finalizer=join(host,'scripts/finalize-nutrition.mjs')
  if (!existsSync(finalizer)) throw new Error('Missing Nutrition CSP finalizer at '+finalizer)
  execFileSync(process.execPath,[finalizer,stage],{stdio:'inherit',cwd:host})
  const hasOld=existsSync(dest)
  if(hasOld) await rename(dest,prev)
  try { await rename(stage,dest) } catch(err) { if(hasOld) await rename(prev,dest); throw err }
  if(hasOld) await rm(prev,{force:true,recursive:true})
  if (args.length === 0 || ['app','worker','seed'].every(step => args.includes(step))) {
    const { stampNutritionBundle } = await import('../../frontend/scripts/ensure-nutrition.mjs')
    stampNutritionBundle()
  }
  console.log('Staged the Gruntz Nutrition module:',dest)
} finally { await rm(stage,{force:true,recursive:true}) }
