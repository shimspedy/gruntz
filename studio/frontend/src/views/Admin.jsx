import { t } from '../lib/i18n.js'

export default function Admin() {
  return <main className="narrow">
    <h1>{t('Gruntz administration')}</h1>
    <a className="btn tinted" href="https://gruntzfit.com/admin/" target="_blank" rel="noopener noreferrer">
      {t('Sign in to the admin portal')}
    </a>
  </main>
}
