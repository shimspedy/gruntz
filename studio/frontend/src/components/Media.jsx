import { useEffect, useRef, useState } from 'react'
import { exerciseMedia, isCustomEx } from '../lib/exercises.js'
import { useExerciseMediaTheme } from '../lib/exercise-media-theme.js'
import { MOBILE } from '../lib/mobile.js'
import { useStore } from '../store/useStore.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import { exerciseNameText } from '../lib/format.js'
import Icon from './Icon.jsx'
import CustomMedia, { CustomThumb, LinkCard } from './CustomMedia.jsx'
import { youtubeId, youtubeLinks } from '../lib/youtube.js'
import { useAnimPacks } from './Animations.jsx'
import { reducedMotion } from '../lib/display-prefs.js'

// An exercise's picture, wherever one shows. A custom exercise goes to CustomMedia.jsx — its own
// photo, GIF, video or link, from the local media store — and never through imgSrc/gifSrc, which
// name files of the shipped dataset (a stray img/gif on a custom exercise, written by a fork, is
// ignored). The split is by component, not by branch, so each side keeps its own hooks in order.
export default function Media(p) {
  const size = useStore(s => s.S.gifSize)
  const custom = isCustomEx(p.ex)
  const links = youtubeLinks(p.notes).filter(url => !custom || youtubeId(url) !== youtubeId(p.ex?.url))
  return <>
    {custom ? <CustomMedia {...p} /> : <BuiltinMedia {...p} />}
    {(!p.minimizable || size !== 'off') && links.map(url => <LinkCard key={url} url={url} compact={p.compact} mini={p.minimizable && size === 'mini'} />)}
  </>
}

// Remount playback when the exercise or appearance changes, including after a media error.
function BuiltinMedia(props) {
  const theme = useExerciseMediaTheme()
  const media = exerciseMedia(props.ex, theme)
  const size = useStore(s => s.S.gifSize)
  const prefs = useAnimPacks().prefs
  if (!media || (props.minimizable && size === 'off')) return null
  return <LoopMedia key={media.poster} {...props} media={media}
    mini={props.minimizable && size === 'mini'} stillOnly={MOBILE && prefs.choice === 'still'} />
}

function LoopMedia({ ex, id, compact, minimizable, sayAs, media, mini, stillOnly }) {
  const [playback, setPlayback] = useState(() => reducedMotion() ? 'poster' : 'playing')
  const [failed, setFailed] = useState(null)
  const update = useStore(s => s.update)
  const videoRef = useRef(null)
  const playing = playback === 'playing'
  // A still-only view (including reduced motion before a tap) need not load a video.
  const clipSrc = useClipInMemory(!stillOnly && playback !== 'poster' && !failed ? media.video : null)
  const hasClip = !stillOnly && !failed && playback !== 'poster' && Boolean(clipSrc)
  useEffect(() => {
    const el = videoRef.current
    if (!hasClip || !el) return
    if (playing) {
      delete el.dataset.paused
      let active = true
      autoplayMuted(el, () => { if (active) setPlayback('poster') })
      return () => { active = false }
    } else {
      el.dataset.paused = '1'
      el.pause?.()
    }
  }, [hasClip, playing, clipSrc])
  useEffect(() => {
    if (!hasClip || !videoRef.current || typeof IntersectionObserver === 'undefined') return
    const el = videoRef.current
    const io = clipsInView()
    io.observe(el)
    return () => io.unobserve(el)
  }, [hasClip, clipSrc])

  const toggleSize = e => { e.stopPropagation(); update(s => { s.gifSize = mini ? 'full' : 'mini' }) }
  const onTap = () => {
    if (failed) { setFailed(null); setPlayback('playing'); return }
    if (!stillOnly) setPlayback(playing ? 'paused' : 'playing')
  }
  return (
    <div className={'exmedia catalog-media' + (compact ? ' compact' : '') + (mini ? ' mini' : '') + (failed === 'poster' ? ' broken' : '')} data-recorded-white={media.recordedWhiteOnly} id={id} onClick={onTap}>
      {failed === 'poster'
        ? <div className="exmedia-x"><Icon name="dumbbell" /></div>
        : hasClip
          // Android's local video player can flash a poster on every wrap. Its still already shows while the clip is read.
          ? <video ref={videoRef} className="catvid" src={clipSrc} poster={MOBILE ? undefined : media.poster}
              autoPlay={playing} muted loop playsInline disablePictureInPicture preload="metadata"
              aria-label={exerciseNameFor(ex)} onError={() => setFailed('video')} />
          : <img decoding="async" draggable={false} src={media.poster} alt={exerciseNameFor(ex)} onError={() => setFailed('poster')} />}
      {minimizable && (
        <button className="giftoggle" aria-label={nameIn(sayAs || exerciseNameText(ex), mini ? t('Expand') : t('Minimize'))} onClick={toggleSize}>
          <Icon name={mini ? 'expand' : 'minimize'} />{mini ? t('Expand') : t('Minimize')}
        </button>
      )}
      {!mini && !failed && !stillOnly && (
        <span className="gifhint" role="button" tabIndex={0} aria-label={playing ? t('Pause animation') : t('Play animation')}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap() } }}>
          <Icon name={playing ? 'pause' : 'play'} />{playing ? t('tap to pause') : t('tap to play')}
        </span>
      )}
    </div>
  )
}

// In the phone app the clips come out of the app package through Capacitor's local server, which
// answers every seek with a fresh, slow read: each loop jumped back to 0 and sat there for one to
// five seconds, and users saw "slow and buggy" animations (the web, with its HTTP cache, never
// did). So the app reads a clip into memory once and plays it from there; the last few
// stay, so reopening an exercise is instant. The web keeps its URL and the browser's cache.
const MEMORY_CLIPS = 30
const clipCache = new Map()          // src -> object URL, oldest first
const clipLoads = new Map()          // src -> pending promise
function loadClip(src) {
  if (clipCache.has(src)) {
    const url = clipCache.get(src)
    clipCache.delete(src); clipCache.set(src, url)   // most recently used last
    return Promise.resolve(url)
  }
  if (!clipLoads.has(src)) {
    clipLoads.set(src, fetch(src)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(blob => {
        const url = URL.createObjectURL(blob)
        clipCache.set(src, url)
        while (clipCache.size > MEMORY_CLIPS) {
          const [old, oldUrl] = clipCache.entries().next().value
          clipCache.delete(old); URL.revokeObjectURL(oldUrl)
        }
        return url
      })
      .finally(() => clipLoads.delete(src)))
  }
  return clipLoads.get(src)
}

export function useClipInMemory(src, inApp = MOBILE) {
  const [url, setUrl] = useState(() => (src && inApp ? clipCache.get(src) || null : src))
  useEffect(() => {
    if (!src || !inApp) { setUrl(src); return }
    let alive = true
    setUrl(clipCache.get(src) || null)
    // A read that fails falls back to the URL itself: playing slowly beats not playing.
    loadClip(src).then(u => { if (alive) setUrl(u) }, () => { if (alive) setUrl(src) })
    return () => { alive = false }
  }, [src, inApp])
  return url
}

// React sets `muted` as a property only, never as the attribute, and Android's WebView (the phone
// app) allows autoplay only for a video that carries the attribute: the loop sat on its first frame
// there while every desktop browser played it. Set it before the first frame and start playback
// ourselves; a refusal leaves the still showing, which a tap can still start.
export function autoplayMuted(el, onBlocked) {
  if (!el) return
  el.muted = true
  el.defaultMuted = true
  el.setAttribute('muted', '')
  const p = el.play?.()
  if (p && typeof p.catch === 'function') p.catch(error => { if (error?.name === 'NotAllowedError') onBlocked?.() })
}

// An exercise's clip plays while it is on screen. Each one used to loop for as long as it was
// mounted: in the List layout every exercise of the workout has one, and five clips nobody could
// see decoded ~28 frames a second each (headless Chrome, synthetic clips). One observer for all of
// them pauses a clip that scrolls out of view and starts it again just before it comes back.
// Without IntersectionObserver (old browsers, tests) the clips simply loop as before.
let clipObserver = null
const clipsInView = () => clipObserver || (clipObserver = new IntersectionObserver(entries => {
  for (const e of entries) {
    const v = e.target
    if (e.isIntersecting) {
      if (v.dataset?.paused) continue
      const p = v.play?.(); if (p && typeof p.catch === 'function') p.catch(() => {})
    }
    else v.pause?.()
  }
}, { rootMargin: '100px 0px' }))
export function autoplayClip(el) {
  autoplayMuted(el)
  if (!el || typeof IntersectionObserver === 'undefined') return
  const io = clipsInView()
  io.observe(el)
  return () => io.unobserve(el)
}

// A still that will not load (offline and never cached, a lapsed session on a gated instance, a
// CDN hiccup) gets the same neutral tile as an exercise without media, instead of the browser's
// broken-image glyph in a list of them (#281). The failure is remembered per image, so a list
// that re-renders does not ask again; a new exercise in the same slot tries its own.
export function Thumb(p) {
  return isCustomEx(p.ex) ? <CustomThumb {...p} /> : <BuiltinThumb {...p} />
}
function BuiltinThumb({ ex }) {
  const theme = useExerciseMediaTheme()
  const media = exerciseMedia(ex, theme)
  const src = media?.poster
  const [broken, setBroken] = useState(null)
  if (!src || broken === src) return <div className="thumb thumb-x"><Icon name="dumbbell" /></div>
  return <img className="thumb catalog-thumb" data-recorded-white={media.recordedWhiteOnly} loading="lazy" decoding="async" draggable={false} src={src} alt="" onError={() => setBroken(src)} />
}
