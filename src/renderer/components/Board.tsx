// The storyboard view: every shot as a big frame with its number, framing and what we see.
import { memo } from 'react'
import type { Project, Shot } from '../../shared/api'
import { fmtDur, ratio, shotNo } from '../../shared/print'
import { caps } from '../../shared/caps'
import { t, val } from '../i18n'
import type { Ops } from '../App'
import { shown } from '../settings'
import { useSettings } from '../useSettings'
import { Frame, FrameList } from './Frame'
import { Icon } from './Icon'

export function Board({ p, ops }: { p: Project; ops: Ops }) {
  const r = ratio(p.aspect)
  const st = useSettings() // redraw when the columns change

  return (
    <FrameList.Provider value={{ p, ops }}>
    <div className="scenes">
      {p.scenes.map((sc) => (
        <section key={sc.id} data-scene={sc.id} className="scene">
          <div className="scene-head static">
            <span className="scene-tag">{caps(t.scene)}</span><b className="scene-no-text">{sc.number}</b>
            <span className="grow ellipsis">{caps(sc.heading)}</span>
          </div>
          <div className={`board${r < 1 ? ' tall' : ''}`}>
            {sc.shots.map((s, i) => <Card key={s.id} pid={p.id} s={s} no={shotNo(sc.number, i)} r={r} ops={ops} st={st} />)}
            <button className="card add-card" style={{ aspectRatio: r }} onClick={() => ops.addShot(sc.id)}><Icon name="plus" size={22} />{t.addShot}</button>
          </div>
        </section>
      ))}
    </div>
    </FrameList.Provider>
  )
}

// a card is drawn again only when its own shot changes (or the columns shown)
const Card = memo(function Card({ pid, s, no, r, ops }: { pid: string; s: Shot; no: string; r: number; ops: Ops; st: unknown }) {
  const set = (patch: Partial<Shot>, history = false) => ops.edit((x) => ({
    ...x, scenes: x.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((y) => (y.id === s.id ? { ...y, ...patch } : y)) })),
  }), history)
  return (
    <figure data-shot={s.id} className={`card${s.done ? ' is-done' : ''}`} onFocus={() => ops.setActive(s.id)}>
      <Frame projectId={pid} image={s.image} shot={s.id} ratio={r} big onImage={(f) => ops.setImage(s.id, f)} onClear={() => set({ image: '' }, true)} />
      <figcaption>
        <div className="row">
          <b className="no">{no}</b>
          <span className="tech grow ellipsis">{[shown('size') && s.size, shown('angle') && val(s.angle), shown('move') && val(s.move), shown('lens') && s.lens, shown('duration') && fmtDur(s.duration)].filter(Boolean).join(' · ')}</span>
          <label className="done" title={t.done}><input type="checkbox" checked={s.done} onChange={(e) => set({ done: e.target.checked })} /><span><Icon name="check" size={13} /></span></label>
        </div>
        <textarea rows={2} value={s.description} placeholder={t.descPh} onChange={(e) => set({ description: e.target.value })} />
      </figcaption>
    </figure>
  )
})
