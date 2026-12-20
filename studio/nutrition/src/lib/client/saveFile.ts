import { embeddedHost } from './host'
// Saving a file the app made (an export, a backup). In a browser that is a download; inside the
// Android app the file goes to the share sheet (the OnFiles plugin), because a web view has no
// downloads of its own.
import { ApiError } from './api'
import { callNative, hasPlugin } from './native'
import { apiFetch } from './transport'

function base64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** GET one of the app's own addresses and hand the answer over as a file. */
export async function saveFromApi(path: string, fallbackName: string): Promise<void> {
  const owner = embeddedHost()
  try {
    await save(path, fallbackName, owner)
  } catch (e) {
    // the profile closed meanwhile: nobody is waiting for this file
    if (owner === embeddedHost()) throw e
  }
}

async function save(path: string, fallbackName: string, owner: ReturnType<typeof embeddedHost>): Promise<void> {
  const res = await apiFetch(path, { credentials: 'same-origin' })
  if (!res.ok) throw new ApiError(res.status, 'http_' + res.status, res.statusText)
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName
  const mime = (res.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]
  const blob = await res.blob()
  // The host uses its existing OS share sheet for files on both native platforms.
  const host = window.parent as Window & { mixitShareNutritionFile?: (blob: Blob, name: string) => Promise<void> }
  if (owner !== embeddedHost()) return
  const share = owner?.shareFile ?? (host !== window ? host.mixitShareNutritionFile : undefined)
  if (typeof share === 'function') {
    await share(blob, name.replace(/[\\/]/g, '-'))
    return
  }
  if (hasPlugin('OnFiles')) {
    await callNative('OnFiles', 'save', { name, mime, data: base64(new Uint8Array(await blob.arrayBuffer())) })
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
