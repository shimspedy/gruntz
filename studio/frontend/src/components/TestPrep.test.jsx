// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useUI } from '../store/useUI.js'
import { bindUI } from './ui.jsx'
import { militaryTests } from '../../../../src/data/militaryTests.ts'
import TestPrep, { testPrepDraft } from './TestPrep.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, container, inserted, sent
beforeEach(() => {
  bindUI(useUI)
  inserted = vi.fn()
  sent = vi.fn()
  window.ReactNativeWebView = { postMessage: sent }
  window.__GRUNTZ_HOST__ = { uid:'private-account', name:'private-name', military:true, signedIn:true, pro:true }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount(); useUI.getState().closeAll() })
  container.remove()
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
})

function Harness(props) {
  const sheets = useUI(s => s.sheets)
  return <>
    <TestPrep onDraft={inserted} {...props} />
    {sheets.map(({id,render}) => <div key={id} className="sheet">{render(() => useUI.getState().closeSheet(id))}</div>)}
  </>
}
const mount = props => act(() => root.render(<Harness {...props} />))
function choose(label) {
  const scope = [...container.querySelectorAll('.sheet')].at(-1) || container
  const el = [...scope.querySelectorAll('button')].find(button => button.textContent.includes(label))
  expect(el, label).toBeTruthy()
  act(() => el.click())
}

it('shows no shortcuts outside a military native profile', () => {
  window.__GRUNTZ_HOST__.military = false
  mount({chat:true})
  expect(container.textContent).toBe('')
  window.__GRUNTZ_HOST__.military = true
  delete window.ReactNativeWebView
  mount({})
  expect(container.textContent).toBe('')
})

it('previews a selected event and time range without automatically sharing data or losing the draft', () => {
  mount({chat:true,text:'Existing question'})
  choose('Test prep')
  choose('Choose a test')
  choose('Army Fitness Test')
  choose('All events')
  choose('Two-Mile Run')
  choose('Date undecided')
  choose('6 weeks')
  expect(container.textContent).toContain('My priority is Two-Mile Run')
  expect(inserted).not.toHaveBeenCalled()
  choose('Review message')
  expect(inserted).toHaveBeenCalledWith('Existing question\n' + testPrepDraft('army_aft','two_mile',6,true))
  expect(inserted.mock.calls[0][0]).toContain('6 weeks')
  expect(inserted.mock.calls[0][0]).not.toContain('private-')
  expect(sent).not.toHaveBeenCalled()
})

it('keeps notes editable, resets the focus on test changes and never silently trims existing text', () => {
  mount({text:'Other details',limit:20})
  choose('Add a fitness test goal')
  choose('Choose a test')
  choose('Army Fitness Test')
  choose('All events')
  choose('Two-Mile Run')
  choose('Army Fitness Test')
  choose('Navy PRT')
  expect(container.textContent).not.toContain('Two-Mile Run')
  expect(container.textContent).toContain('All events')
  choose('Date undecided')
  choose('This week')
  expect(container.textContent).toContain('light rehearsal')
  choose('Add to notes')
  expect(inserted).not.toHaveBeenCalled()
  expect(sent).not.toHaveBeenCalled()
})

it('uses the native catalogue and never includes another test’s event, a score or a profile by default', () => {
  expect(testPrepDraft('fake','',1,true)).toBe('')
  expect(testPrepDraft('army_aft','three_mile',2,true)).toBe('')
  for (const test of Object.values(militaryTests)) {
    for (const event of test.events) {
      const draft = testPrepDraft(test.id,event.id,0,false)
      expect(draft).toContain(test.name)
      expect(draft).toContain(event.name)
      expect(draft).not.toMatch(/private-|weeks|score|https:/)
      expect(draft.length).toBeLessThan(600)
    }
  }
})
