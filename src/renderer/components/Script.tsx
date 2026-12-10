// The script, scene by scene and paragraph by paragraph (Alex, 10 Dec 2026: "a tab like the storyboard but with the
// script as we wrote it, per scene, paragraph by paragraph, so I can tick whether I forgot something"). Each paragraph
// has a tick and the shots that cover it; a paragraph no shot covers, and a shot no paragraph asks for, stand out.
import { memo, useState } from 'react'
import type { Project, Scene, ScriptPara, Shot } from '../../shared/api'
import { caps } from '../../shared/caps'
import { shotNo } from '../../shared/print'
import type { Ops } from '../App'
import { t } from '../i18n'
import * as M from '../model'
import { Icon } from './Icon'

const L = t.sc
const OPEN = 'roarlist-script-open'
const para = (text = '', shots: string[] = []): ScriptPara => ({ id: M.uid(), text, shots, done: false })
const rows = (s: string) => Math.max(2, Math.min(14, s.split('\n').reduce((n, l) => n + 1 + Math.floor(l.length / 110), 0)))

export function ScriptView({ p, ops }: { p: Project; ops: Ops }) {
  const [onlyOpen, setOnlyOpen] = useState(() => localStorage.getItem(OPEN) === '1')
  const flip = () => setOnlyOpen((v) => { try { localStorage.setItem(OPEN, v ? '0' : '1') } catch { /* private */ } return !v })
  const all = p.scenes.flatMap((sc) => sc.script || [])
  const done = all.filter((x) => x.done).length
  return (
    <div className="scenes script">
      <div className="script-bar">
        <span className="script-count"><b>{done}</b> / {all.length} {L.checked}</span>
        <div className="grow" />
        <button className={`pill small${onlyOpen ? ' on' : ''}`} onClick={flip}><Icon name="check" size={14} />{onlyOpen ? L.open : L.all}</button>
      </div>
      {p.scenes.map((sc) => <SceneScript key={sc.id} sc={sc} ops={ops} onlyOpen={onlyOpen} />)}
    </div>
  )
}

const SceneScript = memo(function SceneScript({ sc, ops, onlyOpen }: { sc: Scene; ops: Ops; onlyOpen: boolean }) {
  const [paste, setPaste] = useState('')
  const list = sc.script || []
  const nos = sc.shots.map((_, i) => shotNo(sc.number, i))
  const shotOf = (no: string): Shot | undefined => sc.shots[nos.indexOf(no)]
  const used = new Set(list.flatMap((x) => x.shots))
  const loose = nos.filter((n) => !used.has(n))
  const done = list.filter((x) => x.done).length

  const setList = (fn: (l: ScriptPara[]) => ScriptPara[], record = false) =>
    ops.edit((x) => M.mapScene(x, sc.id, (s) => ({ ...s, script: fn(s.script || []) })), record)
  const setPara = (id: string, patch: Partial<ScriptPara>, record = false) =>
    setList((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)), record)
  const toggleShot = (x: ScriptPara, no: string) =>
    setPara(x.id, { shots: x.shots.includes(no) ? x.shots.filter((n) => n !== no) : nos.filter((n) => n === no || x.shots.includes(n)) }, true)
  const remove = (id: string) => { if (confirm(L.removeQ)) setList((l) => l.filter((x) => x.id !== id), true) }
  const split = () => {
    const parts = paste.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)
    if (parts.length) { setList((l) => [...l, ...parts.map((s) => para(s))], true); setPaste('') }
  }

  const shown = onlyOpen ? list.filter((x) => !x.done) : list
  if (onlyOpen && !shown.length && !loose.length && list.length) return null
  return (
    <section data-scene={sc.id} className="scene">
      <div className="scene-head static">
        <span className="scene-tag">{caps(t.scene)}</span><b className="scene-no-text">{sc.number}</b>
        <span className="grow ellipsis">{caps(sc.heading)}</span>
        {list.length > 0 && <span className={`plan-block${done === list.length ? ' all-done' : ''}`}>{done} / {list.length}</span>}
      </div>
      {list.length === 0 && (
        <div className="script-start">
          <p>{L.addHint}</p>
          <textarea rows={5} value={paste} placeholder={L.splitHint} onChange={(e) => setPaste(e.target.value)} />
          <div className="row">
            <button className="pill small" disabled={!paste.trim()} onClick={split}>{L.split}</button>
            <button className="pill small" onClick={() => setList((l) => [...l, para()], true)}><Icon name="plus" size={14} />{L.add}</button>
          </div>
        </div>
      )}
      {shown.map((x) => (
        <div key={x.id} className={`para${x.done ? ' is-done' : ''}${x.shots.length ? '' : ' no-shot'}`}>
          <label className="done" title={L.tick}><input type="checkbox" checked={x.done} onChange={(e) => setPara(x.id, { done: e.target.checked }, true)} /><span><Icon name="check" size={13} /></span></label>
          <b className="para-no">{list.indexOf(x) + 1}</b>
          <div className="para-body">
            <textarea rows={rows(x.text)} value={x.text} placeholder={L.ph} onChange={(e) => setPara(x.id, { text: e.target.value })} />
            <div className="chips">
              {nos.map((no) => {
                const s = shotOf(no)
                return (
                  <button key={no} className={`chip${x.shots.includes(no) ? ' on' : ''}${s?.done ? ' shot-done' : ''}`} title={s?.description || ''} onClick={() => toggleShot(x, no)}>{no}</button>
                )
              })}
              {x.shots.filter((n) => !nos.includes(n)).map((n) => <span key={n} className="chip gone" title={L.shots}>{n}</span>)}
              {!x.shots.length && <span className="warn">{L.noShot}</span>}
            </div>
          </div>
          <button className="tool small" title={L.remove} onClick={() => remove(x.id)}><Icon name="trash" size={15} /></button>
        </div>
      ))}
      {list.length > 0 && (
        <div className="script-foot">
          <button className="pill small" onClick={() => setList((l) => [...l, para()], true)}><Icon name="plus" size={14} />{L.add}</button>
          {loose.length > 0 && <span className="warn">{L.loose}: <b>{loose.join(' ')}</b></span>}
        </div>
      )}
    </section>
  )
})
