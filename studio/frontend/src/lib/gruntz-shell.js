import { host, requestNative } from './gruntz-host.js'
import { hasCompletedWork } from './workout-model.js'
import { completedRepsOf, workoutDuration } from './history-sets.js'

export { withNativeHost } from './gruntz-host.js'

export async function recordFinishedSession(workout) {
  if (!host() || !workout?.id) return
  const entries = workout.entries.map(entry => {
    const sets = entry.sets.filter(hasCompletedWork)
    return {
      id: String(entry.id),
      sets: sets.length,
      reps: sets.reduce((total, set) => total + (Number(completedRepsOf(set)) || 0), 0),
    }
  }).filter(entry => entry.sets > 0)
  if (entries.length) await requestNative('finished', {
    id: String(workout.id), minutes: Math.round(workoutDuration(workout) / 60000), entries,
  })
}
