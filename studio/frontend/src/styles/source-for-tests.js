import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Source-level layout and accessibility assertions need the same cascade as Vite.
export function readAppStyles() {
  const source = resolve(process.cwd(), 'src')
  return readFileSync(resolve(source, 'index.css'), 'utf8').replace(/^@import '([^']+)';\n/gm,
    (_, path) => readFileSync(resolve(source, path), 'utf8'))
}
