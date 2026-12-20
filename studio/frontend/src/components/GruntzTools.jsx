import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { queueOf } from '../lib/queue.js'
import { todayISO, DAYN } from '../lib/format.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { t } from '../lib/i18n.js'
import { host, requestNative } from '../lib/gruntz-host.js'
import { subscribeGruntzAccess } from '../lib/gruntz-pro.js'
import { useUI } from '../store/useUI.js'
import { menuSheet } from '../sheets.jsx'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button, Row, Section } from './ui.jsx'
import './gruntz-tools.css'

// Render the host's current profile in place. Never save a second profile or
// put a service branch, grades, team details or GPS data into a synced diary.
function useProfile() {
  return useSyncExternalStore(subscribeGruntzAccess, host, () => null)
}

function open(tool) {
  return requestNative('tool', { tool }).catch(() => {
    useUI.getState().toast(t('Could not open this tool. Try again.'))
  })
}

// A user who adopted a weekly or Coach plan also chose its recovery days.
export function hasRoutineSchedule(S) {
  if (!S) return false
  if (queueOf(S) || S.programme?.id) return true
  return Object.values(S.week || {}).some(ids =>
    [].concat(ids || []).some(id => S.routines.some(r => r.id === id)))
}

export function useMission(S) {
  const mission = useProfile()?.mission
  if (!mission || hasRoutineSchedule(S)) return null
  return mission.date === todayISO() ? mission : null
}

// An explicit day off, a scheduled routine or a workout already underway wins.
// A mission is a link to the original session, never a copy in the routine log.
export function missionForToday(S, mission) {
  return mission && (mission.done || mission.planned) && !S.active &&
    S.dayPlan[mission.date] === undefined && !S.workouts.some(w => w.d === mission.date)
}

export const openMission = () => open('missions')
function missionActions(mission, includeWorkout = true) {
  return [
    ...(includeWorkout && mission && !mission.done
      ? [{icon: 'flag', label: mission.title || t('Preview next mission'), onClick: openMission}] : []),
    {icon: 'bolt', label: t('Daily challenge'), onClick: () => open('challenge')},
    {icon: 'heart', label: t('Readiness'), onClick: () => open('readiness')},
    {icon: 'calendar', label: t('Weekly debrief'), onClick: () => open('debrief')},
    {icon: 'clipboard', label: t('Training programs'), onClick: () => open('programs')},
  ]
}

export function openMissionPlan() {
  const mission = host()?.mission
  const days = (mission?.days || []).map(d => t(DAYN[new Date(d + 'T12:00:00').getDay()]))
  menuSheet({
    title: mission?.name || t('Missions'),
    subtitle: days.join(' · '),
    items: missionActions(mission),
  })
}

export function GruntzToday({ mission }) {
  return <div className="today-row" data-tour="today" {...tappable(mission.done ? openMissionPlan : openMission)}>
    <div className="row" style={{ gap: 9, minWidth: 0 }}>
      <span className="lrow-i" style={{ background: mission.done ? 'var(--surface-3)' : 'var(--acc)' }}>
        <Icon name={mission.done ? 'checkCircle' : 'flag'} style={mission.done ? { color: 'var(--green)' } : undefined} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="lbl2">{t('Today')} · {mission.name}</div>
        <div className="ttl">{mission.title || t('Mission')}</div>
      </div>
    </div>
    <span className="tag acc">{mission.done ? t('Done') : t('Preview')}</span>
  </div>
}

const buttons = {
  missions: ['flag', 'Missions'],
  groups: ['chat', 'Groups'],
  test: ['target', 'Military tests'],
  track: ['figureRun', 'Run or ruck'],
  stats: ['trophy', 'Records'],
  ranks: ['medal', 'Ranks'],
  activities: ['map', 'Activities'],
  debrief: ['calendar', 'Debrief'],
}

function Actions({ tools, unread, toggleMissions, expanded }) {
  return <div className="gruntz-actions">
    {tools.map(tool => {
      const [icon, title] = buttons[tool]
      const count = tool === 'groups' && unread > 0 ? ' (' + Math.min(99, unread) + (unread > 99 ? '+' : '') + ')' : ''
      return <Button key={tool} type="button" size="sm" icon={icon} variant="tinted"
        aria-expanded={tool === 'missions' ? expanded : undefined}
        onClick={tool === 'missions' ? toggleMissions : () => open(tool)}>{t(title) + count}</Button>
    })}
  </div>
}

export function GruntzShortcut() {
  const profile = useProfile()
  const nav = useNavigate()
  if (!profile) return null
  return <button type="button" aria-label={t('Training tools')} className="iconbtn"
    onClick={() => nav('/tools', { state: { from: '/home' } })}>
    <Icon name="shield" />
    {profile.unread > 0 && <span className="tab-dot" aria-hidden="true" />}
  </button>
}

export function GruntzHome({ missionInToday = false }) {
  const profile = useProfile()
  const [expanded, setExpanded] = useState(false)
  const card = useRef(null)
  useEffect(() => {
    if (!expanded || !card.current) return
    const bottom = document.getElementById('tabbar')?.getBoundingClientRect().top ?? window.innerHeight
    if (card.current.getBoundingClientRect().bottom > bottom) {
      card.current.scrollIntoView({block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
    }
  }, [expanded])
  if (!profile) return null
  const mission = profile.mission
  return <div className="card" ref={card}>
    <CardHead icon="shield" title={t('Gruntz')} sub={profile.rank && profile.level
      ? t('{0} · Mission level {1}', profile.rank, String(profile.level)) : t('Training tools')}
      action={<Button size="sm" variant="ghost" icon="person" onClick={() => open('profile')}>{t('Profile')}</Button>} />
    <Actions tools={['test','track','missions','groups']} unread={profile.unread}
      expanded={expanded} toggleMissions={() => setExpanded(value => !value)} />
    {expanded && <div className="list gruntz-missions">
      {missionActions(mission,!missionInToday).map(item =>
        <Row key={item.icon} icon={item.icon} title={item.label} accessory="chevron" onClick={item.onClick} />)}
    </div>}
  </div>
}

export function GruntzProgress() {
  const profile = useProfile()
  if (!profile) return null
  return <div className="card">
    <CardHead icon="shield" title={t('Mission progress')} sub={profile.rank} />
    <Actions tools={['stats', 'activities', 'debrief', 'ranks']} />
  </div>
}

function ToolRow({ tool, icon, title, subtitle }) {
  return <Row title={t(title)} icon={icon} subtitle={subtitle ? t(subtitle) : undefined}
    accessory="chevron" onClick={() => open(tool)} />
}

export function GruntzPlan({ showPlan = true }) {
  const profile = useProfile()
  if (!profile) return null
  return <Section title={t('Gruntz training')}>
    {showPlan && <Row icon="flag" title={t('Mission plan')} subtitle={profile.mission?.name}
      accessory="chevron" onClick={openMissionPlan} />}
    <ToolRow tool="groups" icon="chat" title="Group training" />
    <ToolRow tool="test" icon="target" title="Military tests" />
  </Section>
}

export function GruntzSettings() {
  if (!useProfile()) return null
  return <Section title={t('Gruntz')}>
    <ToolRow tool="profile" icon="person" title="Training profile" />
    <ToolRow tool="service" icon="flag" title="Service and test profile" />
    <ToolRow tool="health" icon="heart" title="Health and devices" />
    <ToolRow tool="settings" icon="slider" title="Mission settings" subtitle="Training preferences, reminders and permissions" />
  </Section>
}

export function GruntzTools() {
  const profile = useProfile()
  if (!profile) return null
  return <>
    <Section title={t('Training')}>
      <Row icon="flag" title={t('Missions')} subtitle={profile.mission?.name} accessory="chevron" onClick={openMissionPlan} />
      <ToolRow tool="groups" icon="chat" title="Group training" subtitle="Shared workouts and private team chat" />
      <ToolRow tool="programs" icon="clipboard" title="Training programs" />
      <ToolRow tool="cards" icon="bolt" title="Workout cards" />
    </Section>
    <Section title={t('Military prep')}>
      <ToolRow tool="test" icon="target" title="Military tests" subtitle="Choose a service, practice a test and track your scores" />
      <ToolRow tool="track" icon="figureRun" title="Run, ruck or hike" />
      <ToolRow tool="service" icon="shield" title="Service and test profile"
        subtitle={profile.military ? 'Branch, scoring and test date' : 'Set up military prep and fitness testing'} />
    </Section>
  </>
}
