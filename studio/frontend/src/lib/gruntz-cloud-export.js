// A manual download is available independently of the Pro sync switch. Nothing in
// the device's training store is read, replaced, or sent as part of this request.
import { useStore } from '../store/useStore.js'
import { api } from './api.js'
import { MOBILE, shareExport } from './mobile.js'
import { cloudRequest } from './gruntz-cloud.js'

export async function exportGruntzCloudCopy(uid, signal) {
  const owner = () => {
    const user = useStore.getState().user
    if (!uid || signal?.aborted || user?.id !== uid) throw Error('Your account changed.')
    return user
  }
  const path = '/api/billing/export'
  const member = owner()
  const { data } = member.deviceLocal
    ? await cloudRequest(uid, path, { method: 'GET', signal })
    : await api(path)
  owner()
  if (!data) return false
  const name = 'Gruntz-cloud-copy-' + new Date().toISOString().slice(0, 10) + '.json'
  const json = JSON.stringify(data, null, 2)
  if (MOBILE) await shareExport(json, name)
  else {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return true
}
