import rows from './local-exercise-data.json' with { type: 'json' }

// Media belongs to the recording, while the exercise ID belongs to the workout log. Reuse
// the original Gruntz ID for a reviewed match so new sets continue its existing history.
const mediaById = new Map()
const canonicalIds = new Map()

export const LOCAL_EXERCISES = rows.map(({ id: catalogId, name, file, legacyIds = [], ...exercise }) => {
  const id = catalogId
  const poster = 'poster/' + file + '.jpg'
  const video = 'loops/' + file + '.mp4'
  const media = { catalogId, poster, video }
  if (exercise.recordedWhiteOnly) media.recordedWhiteOnly = true
  for (const key of [catalogId, ...legacyIds]) {
    mediaById.set(key, media)
    canonicalIds.set(key, id)
  }
  return { ...exercise, id, catalogId, n: name, secondaries: exercise.sm, mg: exercise.sm[0] || '', img: poster, gif: video }
})

export const localMediaById = id => mediaById.get(id)
export const localLogId = catalogId => canonicalIds.get(catalogId)
export const localIdAliases = canonicalIds
