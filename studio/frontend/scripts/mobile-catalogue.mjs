import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

// The licensed footage is already final. Both app appearances use the original
// background and pose, so copying an asset once is sufficient on every platform.
export function mobileCatalogue(source) {
  const { schema_version, exercise_count, media_appearances, filter_options, exercises } = source
  return { schema_version, exercise_count, media_appearances, filter_options, exercises }
}

// Android decodes lossless WebP on every supported API level. Compact the 95
// filter illustrations and keep every original exercise video and JPEG intact.
async function packFilters(sourceDir, destDir, options) {
  const { default: sharp } = await import('sharp')
  const remaining = [...options]
  const worker = async () => {
    while (remaining.length) {
      const option = remaining.shift()
      const path = option.poster
      if (!/^(?:[\w-]+\/)+[\w-]+\.png$/.test(path)) throw Error('Invalid filter artwork: ' + path)
      const png = await readFile(join(sourceDir, path))
      const webp = await sharp(png).webp({ lossless: true, exact: true, effort: 2 }).toBuffer()
      const pixels = input => sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const [original, packed] = await Promise.all([pixels(png), pixels(webp)])
      if (original.info.width !== packed.info.width || original.info.height !== packed.info.height ||
          !original.data.equals(packed.data)) throw Error('Filter artwork changed: ' + path)
      option.poster = path.replace(/\.png$/, '.webp')
      const destination = join(destDir, option.poster)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, webp)
    }
  }
  await Promise.all([worker(), worker(), worker()])
}

export async function buildMobileCatalogue(sourceDir, destDir, appRows, { android = false } = {}) {
  const catalogue = mobileCatalogue(JSON.parse(await readFile(join(sourceDir, 'metadata.json'), 'utf8')))
  for (const theme of ['white', 'dark']) {
    if (catalogue.media_appearances?.[theme]?.path_prefix !== '') throw new Error('Both appearances require original footage.')
  }
  const rows = new Map(appRows.map(row => [row.id, row.file]))
  if (!rows.size || catalogue.exercise_count !== rows.size || catalogue.exercises.length !== rows.size ||
      new Set(catalogue.exercises.map(ex => ex.id)).size !== rows.size ||
      !catalogue.exercises.every(ex => ex.video === 'loops/' + rows.get(ex.id) + '.mp4' && ex.poster === 'poster/' + rows.get(ex.id) + '.jpg')) {
    throw new Error('The mobile picker and exercise catalogue have different exercise IDs or filenames.')
  }
  const assets = new Set(catalogue.exercises.flatMap(ex => [ex.video, ex.poster]))
  const filters = Object.values(catalogue.filter_options).flat()
  if (android) await packFilters(sourceDir, destDir, filters)
  else for (const option of filters) assets.add(option.poster)
  for (const asset of assets) {
    if (!/^(?:[\w-]+\/)+[\w-]+\.(?:mp4|png|jpg)$/.test(asset)) throw new Error('Invalid catalogue path: ' + asset)
    const destination = join(destDir, asset)
    await mkdir(dirname(destination), { recursive: true })
    await copyFile(join(sourceDir, asset), destination, constants.COPYFILE_FICLONE)
  }
  await writeFile(join(destDir, 'metadata.json'), JSON.stringify(catalogue))
  console.log('Packaged ' + catalogue.exercise_count + ' exercises and ' + filters.length + ' filter illustrations.')
}
