import { useState } from 'react'
import { militaryTests } from '../../../../src/data/militaryTests.ts'
import { host } from '../lib/gruntz-host.js'
import { t, tn } from '../lib/i18n.js'
import { useUI } from '../store/useUI.js'
import Icon from './Icon.jsx'
import { Button, SelectRow } from './ui.jsx'

// Only static test names and event labels. The native readiness store, scores,
// service profile, group and exact assessment date never enter this helper.
const tests = Object.values(militaryTests)
const timings = [0, 1, 2, 3, 4, 6, 8, 10, 12, 16]
const duration = weeks => tn('{0} week', '{0} weeks', weeks)

export function testPrepDraft(testId, eventId, weeks, chat) {
  const test = tests.find(item => item.id === testId)
  if (!test || !timings.includes(weeks)) return ''
  const event = test.events.find(item => item.id === eventId)
  if (eventId && !event) return ''
  const lines = [
    t('I’m preparing for {0}.', test.name),
    weeks === 1 ? t('My test is this week.') : weeks ? t('I have {0} to prepare.', duration(weeks)) : '',
    event ? t('My priority is {0}.', event.name) : t('I want to improve across all events.'),
  ]
  if (weeks === 1) lines.push(t('Prioritize recovery and a light rehearsal before the test.'))
  else if (weeks > 1) lines.push(t('Include a practice check and time to recover before the test.'))
  if (chat) lines.push(t('What should I do this week, and how can I measure progress?'))
  return lines.filter(Boolean).join(' ')
}

function PrepSheet({ text, chat, limit, onDraft, close }) {
  const [testId, setTest] = useState('')
  const [eventId, setEvent] = useState('')
  const [weeks, setWeeks] = useState(0)
  const test = tests.find(item => item.id === testId)
  const draft = testPrepDraft(testId, eventId, weeks, chat)
  const combined = text ? text + '\n' + draft : draft
  const full = combined.length > limit
  return <div className="chat-menu">
    <h3>{t('Fitness test prep')}</h3>
    <div className="sect-b">
      <SelectRow title={t('Test')} icon="target" stackedValue value={testId}
        options={[{ value: '', label: t('Choose a test') }, ...tests.map(x => ({ value: x.id, label: x.name }))]}
        onChange={id => { setTest(id); setEvent('') }} />
      {test && <>
        <SelectRow title={t('Focus')} icon="flag" stackedValue value={eventId}
          options={[{ value: '', label: t('All events') }, ...test.events.map(x => ({ value: x.id, label: x.name }))]}
          onChange={setEvent} />
        <SelectRow title={t('Time to test')} icon="clock" value={weeks}
          options={timings.map(n => ({ value: n, label: !n ? t('Date undecided') : n === 1 ? t('This week') : duration(n) }))}
          onChange={setWeeks} />
      </>}
    </div>
    <p className="ob-note">{chat
      ? t('Review and edit the draft in chat before sending. No saved scores are added.')
      : t('This adds editable text to your Coach notes. No saved scores are added.')}</p>
    <div aria-live="polite">
      {draft && <p className="ob-group">{draft}</p>}
      {full && <p className="ob-note warn">{t('Shorten your existing text to make room for these details.')}</p>}
    </div>
    <Button variant="primary" disabled={!draft || full} onClick={() => { onDraft(combined); close() }}>
      {chat ? t('Review message') : t('Add to notes')}
    </Button>
  </div>
}

export default function TestPrep({ chat = false, text = '', limit = 600, onDraft }) {
  const openSheet = useUI(s => s.openSheet)
  if (host()?.military !== true) return null
  const open = () => openSheet(close =>
    <PrepSheet text={text} chat={chat} limit={limit} onDraft={onDraft} close={close} />)
  return chat
    ? <button type="button" className="qchip" onClick={open}><Icon name="target" />{t('Test prep')}</button>
    : <Button variant="tinted" size="sm" icon="target" onClick={open}>{t('Add a fitness test goal')}</Button>
}
