// Nutrition's style sheet for Gruntz's page (local/embed): the same globals.css the Next.js export
// used, through the same Tailwind, then adapted to a shadow root, so the screens look exactly as
// they did in their own frame and Training's styles never meet them.
//
//   node scripts/local/embed-css.mjs      -> local/embed/generated/{shadow,document}.css
//
// - :root, html and body become .nutrition-root, the element the screens mount in (it holds the
//   theme, accent and language that <html> held in the frame).
// - vh units become the scroller's height (--nvh): the frame was shorter than the screen.
// - rem units become --nrem: Nutrition's Text size scaled the frame's root, not Training's.
// - @property and @font-face do nothing inside a shadow root, so they go to a small sheet for the
//   document instead.
// - public/mixit-dock.css, which Gruntz added to every frame page, comes along. They only register --tw-* properties and Nutrition's fonts; Training uses
//   neither name, so nothing of Training's changes.
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const from = path.join(ROOT, 'src/app/globals.css')
const out = path.join(ROOT, 'local/embed/generated')

const ROOT_SEL = '.nutrition-root'
const swap = (sel) =>
  sel
    .replace(/:root\b/g, ROOT_SEL)
    .replace(/(^|[\s,>+~(])(html|body)(?=$|[\s,.:[>+~)#])/g, (_, pre) => pre + ROOT_SEL)

// rem meant the frame's root size: 16px times Nutrition's own Text size (lib/client/display.ts).
// Here the root is Training's, so a rem becomes --nrem, which display.ts sets on .nutrition-root.
// Media queries keep rem: there it is the browser's initial size, in the frame and here alike.
export const remToNrem = (v) => v.replace(/(^|[^\w.-])(-?\d*\.?\d+)rem\b/g, '$1calc($2 * var(--nrem, 1rem))')

export async function embedCss() {
  // Keep the same cascade as src/app/layout.tsx, including the split screen styles.
  let css = await readFile(from, 'utf8')
  for (const sheet of ['settings.css', 'diary.css', 'appearance.css']) {
    css += '\n' + await readFile(path.join(ROOT, 'src/app', sheet), 'utf8')
  }
  const res = await postcss([tailwind({ base: ROOT })]).process(css, { from })
  // what Gruntz laid over the frame (public/mixit-dock.css): Training's tab bar, the switch row
  res.root.append(postcss.parse(await readFile(path.join(ROOT, 'public/mixit-dock.css'), 'utf8')))
  const doc = postcss.root()
  res.root.walkAtRules((at) => {
    if (at.name === 'property' || at.name === 'font-face') {
      doc.append(at.clone())
      at.remove()
    }
  })
  // vh meant the frame's height; here that is the scroller's, which mount.tsx keeps in --nvh
  res.root.walkDecls((d) => {
    if (/\d(d|s|l)?vh\b/.test(d.value)) d.value = d.value.replace(/(-?\d*\.?\d+)(?:d|s|l)?vh\b/g, 'calc($1 * var(--nvh, 1vh))')
    d.value = remToNrem(d.value)
  })
  res.root.walkRules((rule) => {
    // keyframe steps (from, to, 50%) are not selectors
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
    rule.selector = swap(rule.selector)
  })
  // what <body> gave the frame: the whole screen in the app's background
  res.root.append(postcss.parse(`${ROOT_SEL}{min-height:calc(100 * var(--nvh, 1vh))}`))
  await mkdir(out, { recursive: true })
  const shadow = res.root.toString()
  await writeFile(path.join(out, 'shadow.css'), shadow)
  await writeFile(path.join(out, 'document.css'), doc.toString())
  return { shadow: shadow.length, document: doc.toString().length }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log('embed css:', await embedCss())
