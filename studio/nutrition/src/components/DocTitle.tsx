'use client'
// The tab and history title follows the screen's heading ("Stats · Gruntz Nutrition"), so a screen
// reader announces where you are and the browser history is not twenty times "Gruntz Nutrition".
// App screens are client components without their own metadata, hence one watcher here.
import { useEffect } from 'react'
import { inPage } from '@/lib/client/host'

export function titleFor(heading: string | null | undefined, app = 'Gruntz Nutrition') {
  const h = heading?.replace(/\s+/g, ' ').trim()
  return h && h !== app ? `${h} · ${app}` : app
}

export function DocTitle() {
  useEffect(() => {
    // inside Gruntz's page the title is Training's, as it was while Nutrition had its own frame
    if (inPage()) return
    const set = () => {
      const next = titleFor(document.querySelector('main h1')?.textContent)
      if (document.title !== next) document.title = next
    }
    set()
    const mo = new MutationObserver(set)
    mo.observe(document.body, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  }, [])
  return null
}
