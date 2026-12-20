import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { useUI } from '../store/useUI.js'

const files = [
  ['Training software license', 'training-license.txt'],
  ['Training notices', 'training-notices.txt'],
  ['Food diary license', 'nutrition-license.txt'],
  ['Food data and notices', 'nutrition-notices.txt'],
  ['MoveKit', 'movekit-license.txt'],
]
function License({ file }) {
  const [content,setContent] = useState('')
  useEffect(() => {
    let live = true
    fetch('./legal/' + file).then(response => {
      if (!response.ok) throw Error()
      return response.text()
    }).then(text => { if (live) setContent(text) })
      .catch(() => { if (live) setContent(t('Could not load notices.')) })
    return () => { live = false }
  },[file])
  return <div className="small" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{content || t('Loading…')}</div>
}
export function showNotices(movekit = false) {
  const open = useUI.getState().openSheet
  if (movekit) return open(() => <License file="movekit-license.txt"/>)
  open(() => <><h3>{t('Licenses and notices')}</h3>
    <div className="list">{files.map(([name, file]) =>
      <button key={file} className="item" onClick={() => open(() => <License file={file}/>)}>{name}</button>)}</div>
  </>)
}
