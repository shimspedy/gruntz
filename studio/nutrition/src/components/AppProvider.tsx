'use client'
import { appRoot, hostElement } from '@/lib/client/host'
// Session, preferences, translations and formatting for every signed-in screen.
import { IS_LOCAL } from '@/lib/client/local'
import { LocalBoot } from './LocalBoot'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { translator, type T } from '@/i18n'
import { api, ApiError, invalidate } from '@/lib/client/api'
import { onOutbox, setOutboxUser } from '@/lib/client/outbox'
import { toast } from './ui'
import { makeFormat, setDayStart, type Fmt } from '@/lib/client/format'
import type { User } from '@/lib/client/types'
import { browserLocale } from '@/i18n/locales'
import { applyAccent } from '@/lib/accent'
import { followHostAppearance } from '@/lib/client/mixitAppearance'
import { hideBoot } from '@/lib/client/boot'

interface AppCtx {
  user: User
  setUser: (u: User) => void
  t: T
  fmt: Fmt
}

const Ctx = createContext<AppCtx | null>(null)

export function applyTheme(theme: string | undefined) {
  const el = appRoot()
  if (!theme || theme === 'system') el.removeAttribute('data-theme')
  else el.setAttribute('data-theme', theme)
  try {
    localStorage.setItem('on-theme', theme ?? 'system')
  } catch {
    // private mode: the theme still applies once the account has loaded
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null)
  // "today" has to know the person's day start before any screen asks for it
  const setUser = useCallback((u: User) => {
    setDayStart(u.settings.dayStartHour)
    setUserState(u)
  }, [])
  const [failed, setFailed] = useState<ApiError | null>(null)
  const router = useRouter()
  const pathname = usePathname()

  const load = useCallback(
    () =>
      api<{ user: User }>('/api/v1/me').then(
        (r) => {
          setUser(r.user)
          setFailed(null)
        },
        (e) => {
          setFailed(e instanceof ApiError ? e : new ApiError(0, 'offline', 'offline'))
        },
      ),
    [setUser],
  )

  useEffect(() => {
    void load()
  }, [load])

  // The next local read hydrates the worker from the host's merged records.
  // Reload the mounted diary in place so a sync never discards a draft.
  useEffect(() => {
    const frame = IS_LOCAL && hostElement()
    if (!frame) return
    let live = true
    const refresh = () => void load().then(() => { if (live) invalidate('/api/v1/') })
    frame.addEventListener('gruntz-diary-update', refresh)
    return () => { live = false; frame.removeEventListener('gruntz-diary-update', refresh) }
  }, [load])

  // offline writes belong to one account; sent once it is known, refreshed when they are in
  const userId = user?.id ?? null
  const locale = user?.locale ?? 'en'
  useEffect(() => {
    setOutboxUser(userId)
    const t = translator(locale)
    onOutbox(
      () => invalidate('/api/v1/diary/', '/api/v1/analytics/', '/api/v1/stack', '/api/v1/intakes', '/api/v1/body-weights', '/api/v1/foods/recent', '/api/v1/foods/frequent'),
      (label, message) => toast(t('sync.failed', { name: label || t('sync.change'), message }), true),
    )
  }, [userId, locale])

  useEffect(() => {
    if (!user) return
    applyTheme(user.theme)
    applyAccent(user.settings.accent)
    appRoot().lang = user.locale
    return followHostAppearance()
  }, [user])

  const value = useMemo(() => {
    if (!user) return null
    return { user, setUser, t: translator(user.locale), fmt: makeFormat({ locale: user.locale, energyUnit: user.energyUnit, unitSystem: user.unitSystem }) }
  }, [user, setUser])

  // the boot screen goes once there is something to show: the app, or why it could not load
  useEffect(() => {
    if (value || failed) hideBoot()
  }, [value, failed])

  if (!value) {
    if (failed) {
      const t = translator(browserLocale())
      return (
        <div className="app">
          <div className="empty" style={{ marginTop: '30vh' }}>
            <b>{failed.offline ? t('common.offlineShort') : t('common.error')}</b>
            <button className="btn tinted sm" style={{ marginTop: 12 }} onClick={() => void load()}>
              {t('common.retry')}
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="app" aria-busy="true" data-boot-wait>
        <div className="skeleton" style={{ height: 40, width: '50%', margin: '24px 0' }} />
        <div className="skeleton" style={{ height: 180, marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 120 }} />
        {IS_LOCAL && <LocalBoot />}
      </div>
    )
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp outside AppProvider')
  return c
}
