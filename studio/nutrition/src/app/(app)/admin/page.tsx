'use client'

import { Header } from '@/components/ui'
import { useApp } from '@/components/AppProvider'

export default function AdminPage() {
  const { t } = useApp()
  return <>
    <Header title="Gruntz administration" back={{ label: t('common.back'), to: '/settings' }} />
    <a className="btn tinted" href="https://gruntzfit.com/admin/" target="_blank" rel="noopener noreferrer">
      Sign in to the admin portal
    </a>
  </>
}
