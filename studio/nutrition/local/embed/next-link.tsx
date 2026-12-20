// `next/link` for Nutrition's screens inside Gruntz's page: a plain <a> whose tap moves the
// in-memory window (next-navigation.ts) instead of the browser, like Next's client navigation.
import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { exportHref, router } from './next-navigation'

type Href = string | { pathname?: string; query?: Record<string, string | number | undefined>; hash?: string }
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: Href
  replace?: boolean
  scroll?: boolean
  prefetch?: boolean | null
}

const toString = (href: Href): string => {
  if (typeof href === 'string') return href
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(href.query ?? {})) if (v !== undefined) q.set(k, String(v))
  const qs = q.toString()
  return (href.pathname ?? '') + (qs ? '?' + qs : '') + (href.hash ? '#' + href.hash.replace(/^#/, '') : '')
}

const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, replace, scroll, prefetch: _prefetch, onClick, ...rest }, ref) {
  const url = toString(href)
  const external = /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || external || rest.target || rest.download !== undefined) return
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    if (replace) router.replace(url, { scroll })
    else router.push(url, { scroll })
  }
  return <a ref={ref} href={external ? url : exportHref(url)} onClick={go} {...rest} />
})

export default Link
