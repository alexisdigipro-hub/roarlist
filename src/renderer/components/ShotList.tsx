// The list view: scenes, and under each one its shots as rows. Rows are dragged by their handle,
// within a scene or into another one.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Project, Scene, Shot } from '../../shared/api'
import { fmtDur, ratio, shotNo } from '../../shared/print'
import { ANGLES, MOVES, t, val } from '../i18n'
import { moveShot, parseDur } from '../model'
import { useSettings } from '../useSettings'
import type { Ops } from '../App'
import { Frame } from './Frame'
import { Icon } from './Icon'
import { tidyLens, tidySize } from '../smart'
import { flip } from '../motion'

// a field tidied as it is left glows once, so the change is seen
const glow = (el: Element) => { el.classList.remove('tidied'); void (el as HTMLElement).offsetWidth; el.classList.add('tidied') }

type Drop = { scene: string; index: number } | null

// the list's columns and their widths; Settings can hide the optional ones
const WIDTH: [string, string][] = [
  ['grip', '18px'], ['no', '40px'], ['frame', '112px'], ['size', '62px'], ['angle', '112px'], ['move', '112px'], ['lens', '70px'],
  ['description', 'minmax(200px, 1.7fr)'], ['cast', 'minmax(90px, .8fr)'], ['duration', '58px'], ['notes', 'minmax(120px, 1fr)'], ['done', '26px'], ['x', '28px'],
]

export function ShotList({ p, ops }: { p: Project; ops: Ops }) {
  const dragging = useRef<string | null>(null)
  const [drop, setDrop] = useState<Drop>(null)
  const r = ratio(p.aspect)
  const st = useSettings()
  // the same function while the columns stay the same, so rows that did not change are not drawn again
  const on = useMemo(() => (c: string) => st.columns[c] !== false, [st.columns])
  const cols = WIDTH.filter(([c]) => on(c)).map(([, w]) => w).join(' ')

  const overRow = (e: React.DragEvent, scene: string, i: number) => {
    if (!dragging.current) return
    e.preventDefault()
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const index = e.clientY > box.top + box.height / 2 ? i + 1 : i
    if (drop?.scene !== scene || drop.index !== index) setDrop({ scene, index })
  }
  const finish = () => {
    const id = dragging.current
    dragging.current = null
    // the dropped shot and its neighbours glide to their places
    if (id && drop) flip(() => { ops.edit((x) => moveShot(x, id, drop.scene, drop.index), true); setDrop(null) })
    else setDrop(null)
  }
  // what the rows call, kept in one place that never changes (a row redraws only for its own shot)
  const h = useRef<Handlers>({ grab: () => {}, over: () => {}, drop: () => {} })
  h.current.grab = (id) => { dragging.current = id }
  h.current.over = overRow
  h.current.drop = (e) => { e.preventDefault(); finish() }

  return (
    <div className="scenes" style={{ '--cols': cols } as React.CSSProperties} onDragEnd={() => { dragging.current = null; setDrop(null) }}>
      {p.scenes.map((sc, si) => (
        <section key={sc.id} data-scene={sc.id} className="scene">
          <div className="scene-head"
            onDragOver={(e) => { if (dragging.current) { e.preventDefault(); setDrop({ scene: sc.id, index: 0 }) } }}
            onDrop={(e) => { e.preventDefault(); finish() }}>
            <span className="scene-tag">{t.scene}</span>
            <input className="scene-no" value={sc.number} size={Math.max(2, sc.number.length)}
              onChange={(e) => ops.edit((x) => ({ ...x, scenes: x.scenes.map((s) => (s.id === sc.id ? { ...s, number: e.target.value } : s)) }))} />
            <input className="scene-heading grow" value={sc.heading} placeholder={t.heading} list="rl-heading" autoComplete="off"
              onChange={(e) => ops.edit((x) => ({ ...x, scenes: x.scenes.map((s) => (s.id === sc.id ? { ...s, heading: e.target.value } : s)) }))} />
            <span className="muted small">{sc.shots.length} {t.shots.toLowerCase()}</span>
            <button className="tool small" title={t.moveUp} disabled={si === 0} onClick={() => ops.moveScene(sc.id, -1)}><Icon name="up" size={16} /></button>
            <button className="tool small" title={t.moveDown} disabled={si === p.scenes.length - 1} onClick={() => ops.moveScene(sc.id, 1)}><Icon name="down" size={16} /></button>
            <button className="tool small" title={t.remove} onClick={() => ops.removeScene(sc.id)}><Icon name="trash" size={16} /></button>
          </div>

          <div className="grid-head">
            <span /><span>#</span>{on('frame') && <span>{t.frame}</span>}{on('size') && <span>{t.size}</span>}{on('angle') && <span>{t.angle}</span>}
            {on('move') && <span>{t.move}</span>}{on('lens') && <span>{t.lens}</span>}<span>{t.description}</span>{on('cast') && <span>{t.cast}</span>}
            {on('duration') && <span>{t.duration}</span>}{on('notes') && <span>{t.notes}</span>}<span title={t.done}><Icon name="check" size={14} /></span><span />
          </div>

          {sc.shots.map((s, i) => (
            <Row key={s.id} pid={p.id} s={s} sc={sc.id} i={i} no={shotNo(sc.number, i)} r={r} ops={ops} on={on} h={h}
              dropBefore={drop?.scene === sc.id && drop.index === i}
              dropAfter={drop?.scene === sc.id && drop.index === sc.shots.length && i === sc.shots.length - 1} />
          ))}
          {!sc.shots.length && drop?.scene === sc.id && <div className="drop-line" />}

          <button className="add-row" onClick={() => ops.addShot(sc.id)}><Icon name="plus" size={15} />{t.addShot}</button>
        </section>
      ))}
      <button className="pill add-scene" onClick={() => ops.addScene()}><Icon name="plus" size={16} />{t.addScene}</button>
    </div>
  )
}

type Handlers = { grab: (id: string) => void; over: (e: React.DragEvent, sc: string, i: number) => void; drop: (e: React.DragEvent) => void }
type RowProps = {
  pid: string; s: Shot; sc: string; i: number; no: string; r: number; ops: Ops; on: (col: string) => boolean
  dropBefore: boolean; dropAfter: boolean; h: React.MutableRefObject<Handlers>
}

// a row is drawn again only when its own shot, number or drop mark changes (typing in one row leaves the rest alone)
const Row = memo(function Row({ pid, s, sc, i, no, r, ops, on, dropBefore, dropAfter, h }: RowProps) {
  const [draggable, setDraggable] = useState(false)
  const set = (patch: Partial<Shot>, history = false) => ops.edit((x) => ({
    ...x, scenes: x.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((y) => (y.id === s.id ? { ...y, ...patch } : y)) })),
  }), history)

  return (
    <div data-shot={s.id} className={`shot${s.done ? ' is-done' : ''}${dropBefore ? ' drop-before' : ''}${dropAfter ? ' drop-after' : ''}`}
      draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', no); h.current.grab(s.id) }}
      onDragEnd={() => setDraggable(false)}
      onDragOver={(e) => h.current.over(e, sc, i)} onDrop={(e) => h.current.drop(e)}
      onFocus={() => ops.setActive(s.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ops.addShotAfter(s.id) } }}>
      <span className="grip" title={t.drag} onMouseDown={() => setDraggable(true)} onMouseUp={() => setDraggable(false)}><Icon name="grip" size={16} /></span>
      <b className="no">{no}</b>
      {on('frame') && <Frame projectId={pid} image={s.image} ratio={r} onImage={(f) => ops.setImage(s.id, f)} onClear={() => set({ image: '' }, true)} />}
      {on('size') && <input list="sizes" autoComplete="off" value={s.size} onChange={(e) => set({ size: e.target.value.toUpperCase() })}
        onBlur={(e) => { const v = tidySize(e.target.value); if (v !== s.size) { glow(e.target); set({ size: v }) } }} />}
      {on('angle') && (
        <select value={s.angle} onChange={(e) => set({ angle: e.target.value })}>
          <option value="" />
          {ANGLES.map((a) => <option key={a} value={a}>{val(a)}</option>)}
        </select>
      )}
      {on('move') && (
        <select value={s.move} onChange={(e) => set({ move: e.target.value })}>
          <option value="" />
          {MOVES.map((a) => <option key={a} value={a}>{val(a)}</option>)}
        </select>
      )}
      {on('lens') && <input list="lenses" autoComplete="off" value={s.lens} onChange={(e) => set({ lens: e.target.value })}
        onBlur={(e) => { const v = tidyLens(e.target.value); if (v !== s.lens) { glow(e.target); set({ lens: v }) } }} />}
      <textarea rows={1} value={s.description} placeholder={t.descPh} onChange={(e) => set({ description: e.target.value })} />
      {on('cast') && <textarea rows={1} value={s.cast} onChange={(e) => set({ cast: e.target.value })} />}
      {on('duration') && <Duration value={s.duration} onChange={(duration) => set({ duration })} />}
      {on('notes') && <textarea rows={1} value={s.notes} onChange={(e) => set({ notes: e.target.value })} />}
      <label className="done" title={t.done}><input type="checkbox" checked={s.done} onChange={(e) => set({ done: e.target.checked })} /><span><Icon name="check" size={13} /></span></label>
      <button className="tool small row-x" title={t.remove} onClick={() => ops.removeShot(s.id)}><Icon name="close" size={15} /></button>
    </div>
  )
})

function Duration({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(fmtDur(value))
  useEffect(() => setText(fmtDur(value)), [value])
  return (
    <input value={text} placeholder="0:00" title={t.durHint}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { const n = parseDur(text); setText(fmtDur(n)); if (n !== value) onChange(n) }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) (e.target as HTMLInputElement).blur() }} />
  )
}
