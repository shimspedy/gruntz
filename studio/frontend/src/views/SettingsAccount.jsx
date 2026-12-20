import { t } from '../lib/i18n.js'
import { host } from '../lib/gruntz-host.js'
import { manageAccount } from '../lib/gruntz-auth.js'
import { openGruntzPro, useGruntzPro } from '../lib/gruntz-pro.js'
import { Row, Section } from '../components/ui.jsx'
import { AvatarSection } from '../components/Avatar.jsx'
import GruntzCloudSync from '../components/GruntzCloudSync.jsx'
import { AccountIdRow } from './SettingsCards.jsx'

export default function SettingsAccount({ ctx }) {
  const { user } = ctx
  const pro = useGruntzPro()
  const signedIn = host()?.signedIn
  return <>
    <Section title={t('Account')}>
      <Row icon="personCircle" title={signedIn ? t('Manage account') : t('Sign in')}
        subtitle={signedIn ? user.name : 'Sign in to Gruntz for cloud sync and AI coaching.'}
        accessory="chevron" onClick={manageAccount} />
      <Row icon="crown" iconTint="var(--acc)" title="Gruntz Pro" subtitle={pro ? t('Active') : t('Explore Gruntz Pro')}
        accessory="chevron" onClick={openGruntzPro} />
      {signedIn && <AccountIdRow id={user.id} />}
    </Section>
    {ctx.gruntzCloud && <GruntzCloudSync key={user.id} uid={user.id} />}
    <AvatarSection name={user?.name || null} signedIn={false} />
  </>
}
