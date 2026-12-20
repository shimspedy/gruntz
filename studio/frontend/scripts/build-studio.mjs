import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { ensureNutrition, checkNutritionBundle } from './ensure-nutrition.mjs'
import { buildMobileCatalogue } from './mobile-catalogue.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
const source = join(root,'public')
const target = resolve(root,'../native/GruntzStudio')
Object.assign(process.env, {
  VITE_MOBILE:'1', VITE_MIXIT_API_URL:'', VITE_MIXIT_QA:'0',
  VITE_MIXIT_SUPPORT_URL:'https://gruntzfit.com/support/',
  VITE_MIXIT_PRIVACY_URL:'https://gruntzfit.com/privacy-policy/'
})
ensureNutrition()
const shell = mkdtempSync(join(tmpdir(), 'gruntz-studio-'))
try {
  for (const f of readdirSync(source)) {
    if (!['exercise-media', 'sw.js', 'watch'].includes(f))
      cpSync(join(source,f), join(shell,f), {recursive:true})
  }
  await build({publicDir:shell,build:{outDir:target, emptyOutDir:true,reportCompressedSize:false}})
} finally { rmSync(shell,{recursive:true,force:true}) }
const catalogue = 'exercise-media/catalog'
const rows = JSON.parse(readFileSync('src/lib/local-exercise-data.json','utf8'))
await buildMobileCatalogue(join(source,catalogue), join(target,catalogue), rows, {android:true})
checkNutritionBundle(join(target,'nutrition-app'))
const original = resolve(root,'../../assets/exercise-media/dark')
const nativeIndex = readFileSync(resolve(root,'../../src/data/exerciseMedia.ts'), 'utf8')
const clips = new Set(Array.from(nativeIndex.matchAll(/video: '([\w-]+\.mp4)'/g), match => match[1]))
if (!clips.size) throw Error('Cannot read the native exercise video index.')
for (const name of clips) {
  const video = join(target,catalogue,'loops',name)
  if (!existsSync(video)) cpSync(join(original,name),video)
}
