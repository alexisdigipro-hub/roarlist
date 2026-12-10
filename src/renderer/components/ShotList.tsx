// The list view: scenes, and under each one its shots as rows. Rows are dragged by their handle,
// within a scene or into another one.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Project, Scene, Shot } from '../../shared/api'
import { fmtDur, ratio, shotNo } from '../../shared/print'
import { caps } from '../../shared/caps'
import { ANGLES, MOVES, t, val } from '../i18n'
import { moveShot, parseDur } from '../model'
import { get, set as setSetting } from '../settings'
import { useSettings } from '../useSettings'
import type { Ops } from '../App'
import { Frame, FrameList } from './Frame'
import { Icon } from './Icon'
import { tidyLens, tidySize } from '../smart'
import { flip } from '../motion'
import { CapsInput } from '../ui'

// a field tidied as it is left glows once, so the change is seen
const glow = (el: Element) => { el.classList.remove('tidied'); void (el as HTMLElement).offsetWidth; el.classList.add('tidied') }

type Drop = { scene: string; index: number } | null

// the list's columns and their widths; Settings can hide the optional ones
// the narrowest a dragged column may get
const MIN: Record<string, number> = { frame: 60, size: 40, angle: 60, move: 60, lens: 50, description: 120, cast: 60, duration: 44, notes: 80 }
const setWidths = (widths: Record<string, number>) => setSetting({ widths })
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
  // widths dragged in the header (Alex, 10 Dec 2026: "drag left and right, things get cut"); while dragging they live
  // here, on letting go they go to the settings (this browser and the account)
  const [live, setLive] = useState<Record<string, number>>({})
  const widths = { ...st.widths, ...live }
  const shownCols = WIDTH.filter(([c]) => on(c))
  const cols = shownCols.map(([c, w]) => (widths[c] ? (c === 'description' ? `minmax(${widths[c]}px, 1fr)` : `${widths[c]}px`) : w)).join(' ')
  const minW = shownCols.reduce((sum, [c, w]) => sum + (widths[c] || Number(/(\d+)px/.exec(w)?.[1] || 0)), 0) + 8 * (shownCols.length - 1) + 16
  const grip = (c: string) => (
    <i className="col-grip" title={t.dragWidth}
      onDoubleClick={() => { const { [c]: _, ...rest } = st.widths; setWidths(rest) }}
      onPointerDown={(e) => {
        e.preventDefault()
        const cell = (e.currentTarget.parentElement as HTMLElement)
        const x0 = e.clientX, w0 = cell.getBoundingClientRect().width
        const min = MIN[c] ?? 40
        let w = w0
        const move = (ev: PointerEvent) => { w = Math.round(Math.max(min, Math.min(900, w0 + ev.clientX - x0))); setLive({ [c]: w }) }
        const up = () => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
          document.documentElement.classList.remove('col-resizing')
          setLive({})
          if (w !== w0) setWidths({ ...get().widths, [c]: w })
        }
        document.documentElement.classList.add('col-resizing')
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
      }} />
  )
  const head = (c: string, label: string) => <span className="col-head">{caps(label)}{grip(c)}</span>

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
  const h = useRef({ grab: (_id: string) => {}, over: (_e: React.DragEvent, _sc: string, _i: number) => {}, drop: (_e: React.DragEvent) => {} })
  h.current.grab = (id) => { dragging.current = id }
  h.current.over = overRow
  h.current.drop = (e) => { e.preventDefault(); finish() }

  return (
    <FrameList.Provider value={{ p, ops }}>
    <div className="scenes" style={{ '--cols': cols, '--min-w': `${minW}px` } as React.CSSProperties} onDragEnd={() => { dragging.current = null; setDrop(null) }}>
      {p.scenes.map((sc, si) => (
        <section key={sc.id} data-scene={sc.id} className="scene">
          <div className="scene-head"
            onDragOver={(e) => { if (dragging.current) { e.preventDefault(); setDrop({ scene: sc.id, index: 0 }) } }}
            onDrop={(e) => { e.preventDefault(); finish() }}>
            <span className="scene-tag">{caps(t.scene)}</span>
            <input className="scene-no" value={sc.number} size={Math.max(2, sc.number.length)}
              onChange={(e) => ops.edit((x) => ({ ...x, scenes: x.scenes.map((s) => (s.id === sc.id ? { ...s, number: e.target.value } : s)) }))} />
            <CapsInput className="scene-heading grow" value={sc.heading} placeholder={t.heading} list="rl-heading" autoComplete="off"
              onValue={(heading) => ops.edit((x) => ({ ...x, scenes: x.scenes.map((s) => (s.id === sc.id ? { ...s, heading } : s)) }))} />
            <span className="muted small">{sc.shots.length} {t.shots.toLowerCase()}</span>
            <button className="tool small" title={t.moveUp} disabled={si === 0} onClick={() => ops.moveScene(sc.id, -1)}><Icon name="up" size={16} /></button>
            <button className="tool small" title={t.moveDown} disabled={si === p.scenes.length - 1} onClick={() => ops.moveScene(sc.id, 1)}><Icon name="down" size={16} /></button>
            <button className="tool small" title={t.remove} onClick={() => ops.removeScene(sc.id)}><Icon name="trash" size={16} /></button>
          </div>

          <div className="grid-head">
            <span /><span>#</span>{on('frame') && head('frame', t.frame)}{on('size') && head('size', t.size)}{on('angle') && head('angle', t.angle)}
            {on('move') && head('move', t.move)}{on('lens') && head('lens', t.lens)}{head('description', t.description)}{on('cast') && head('cast', t.cast)}
            {on('duration') && head('duration', t.duration)}{on('notes') && head('notes', t.notes)}<span title={t.done}><Icon name="check" size={14} /></span><span />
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
    </FrameList.Provider>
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
      {on('frame') && <Frame projectId={pid} image={s.image} shot={s.id} ratio={r} onImage={(f) => ops.setImage(s.id, f)} onClear={() => set({ image: '' }, true)} />}
      {on('size') && <input list="sizes" autoComplete="off" value={caps(s.size)} onChange={(e) => set({ size: caps(e.target.value) })}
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
