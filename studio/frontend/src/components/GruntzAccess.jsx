import React from 'react'
import {GruntzProgress} from './GruntzTools.jsx'
import {useNavigate} from 'react-router-dom'
import { host } from '../lib/gruntz-host.js'
import { manageAccount } from '../lib/gruntz-auth.js'
import {useGruntzPro, openGruntzPro} from '../lib/gruntz-pro.js'
import {Button, Row, Section} from './ui.jsx'
import Icon from './Icon.jsx'
import {t} from '../lib/i18n.js'

export function PaidView({feature,children,showHistory=false}){
  const pro=useGruntzPro(), nav=useNavigate()
  const coach = feature === 'AI Coach'
  const needsSignIn = pro && coach && !host()?.signedIn
  if (pro && !needsSignIn) return children
  // The full-screen Coach route hides the tabs, including when sign-in or purchase is canceled.
  const heading = coach ? (
    <div className="hdr">
      <button className="iconbtn" data-back="/plan" onClick={() => nav('/plan', {replace:true})} aria-label={t('Back')}>
        <Icon name="chevronLeft" />
      </button>
      <h1>{feature}</h1>
    </div>
  ) : <h1>{showHistory ? 'Stats' : feature}</h1>
  if (needsSignIn) {
    return <main className="view">{heading}
      <Section title="Gruntz Pro"><div style={{padding:16}}>
        <p>Sign in to your Gruntz account to use Coach. You can keep training offline without an account.</p>
        <Button variant="primary" onClick={manageAccount}>Sign in to Gruntz</Button>
      </div></Section>
    </main>
  }
  return <main className="view">{heading}
    {showHistory && <Section title="Your training"><Row title="Workout history" accessory="chevron" onClick={()=>nav('/history')}/></Section>}
    {showHistory && <GruntzProgress />}
    <Section title="Gruntz Pro"><div style={{padding:16}}><h2>{feature}</h2>
      <p>{showHistory?'See how your strength, training volume and exercise performance change over time.':'Get personalized guidance for your training and nutrition.'}</p>
      <Button variant="primary" onClick={()=>openGruntzPro(feature)}>Explore Gruntz Pro</Button></div></Section></main>
}
