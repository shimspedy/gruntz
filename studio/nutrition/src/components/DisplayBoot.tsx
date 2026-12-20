'use client'
// Text size and Motion (Settings, Look) for every screen, the sign-in ones too. The script in
// <head> already set the size before the first paint; this installs the rest (the matchMedia
// answer for Motion "Less") once the bundle runs.
import { useEffect } from 'react'
import { followHostAppearance } from '@/lib/client/mixitAppearance'
import { applyDisplay, readDisplay, stopIosFocusZoom } from '@/lib/client/display'
import { inPage } from '@/lib/client/host'

// Inside Gruntz's page the document is Training's: mount() applies Text size and Motion to
// Nutrition's own root, and the viewport (pinch zoom) stays Training's, as it was for the frame.
if (typeof window !== 'undefined' && !inPage()) {
  applyDisplay(readDisplay())
  stopIosFocusZoom()
}

export function DisplayBoot() {
  useEffect(() => {
    // the phone's text size may have changed while the app was in the background
    const again = () => {
      if (document.visibilityState === 'visible') applyDisplay(readDisplay())
    }
    const stopAppearance = followHostAppearance()
    document.addEventListener('visibilitychange', again)
    return () => { stopAppearance?.(); document.removeEventListener('visibilitychange', again) }
  }, [])
  return null
}
