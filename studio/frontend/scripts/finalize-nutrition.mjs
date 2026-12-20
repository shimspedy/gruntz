// Next's static export contains inline hydration scripts. Serve the same code as immutable
// local files so the nutrition frame can run under a policy that disallows inline scripts.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function prepareNutritionHtml(root) {
  const dir = path.join(root, 'mixit-scripts')
  await mkdir(dir, { recursive: true })
  const scripts = new Map()
  let pages = 0
  async function walk(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'mixit-scripts') await walk(file); continue }
      if (!entry.name.endsWith('.html')) continue
      const source = await readFile(file, 'utf8')
      const result = source.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (match, attrs, body) => {
        if (!body.trim() || /\ssrc\s*=/i.test(attrs)) return match
        const type = attrs.match(/\stype\s*=\s*["']([^"']+)["']/i)?.[1]
        if (type && !['module','text/javascript','application/javascript'].includes(type)) return match
        const name = createHash('sha256').update(body).digest('hex') + '.js'
        scripts.set(name, body)
        // Use the module base even when this document answers a dynamic recipe URL.
        return '<script' + attrs + ' src="/nutrition-app/mixit-scripts/' + name + '"></script>'
      })
      const shell = result.includes('data-mixit-food-dock') ? result : result.replace('</head>','<link rel="stylesheet" data-mixit-food-dock href="/nutrition-app/mixit-dock.css"><script defer src="/nutrition-app/mixit-dock.js"></script></head>')
      if (shell !== source) await writeFile(file, shell)
      pages++
    }
  }
  await walk(root)
  await Promise.all([...scripts].map(([name, content]) => writeFile(path.join(dir, name), content)))
  return { pages, scripts: scripts.size }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log('Prepared Nutrition HTML', await prepareNutritionHtml(path.resolve(process.argv[2])))
