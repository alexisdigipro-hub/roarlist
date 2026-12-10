// Shooting order (Alex, 10 Dec 2026: "somewhere outside, put the scenes in the order you want, so they come out in that
// order"): the order On set shows the scenes in, kept in the list (Project.order, scene ids). The list itself keeps the
// script's order and the scene numbers stay as they are. Scenes not placed yet follow in the script's order.
// Scenes are dragged into place (Alex: "make it draggable, not arrows"): mouse or finger, the others slide aside.
import { useEffect, useRef, useState } from 'react'
import type { Project } from '../../shared/api'
import { caps } from '../../shared/caps'
import { Icon } from './Icon'

export const shootingOrder = (p: Project) => {
  const at = new Map((p.order || []).map((id, i) => [id, i]))
  return [...p.scenes].map((sc, i) => ({ sc, i })).sort((a, b) => (at.get(a.sc.id) ?? 1e6 + a.i) - (at.get(b.sc.id) ?? 1e6 + b.i)).map((x) => x.sc)
}

type Drag = { from: number; to: number; dy: number; step: number; y0: number; top0: number }

export function OrderSheet({ p, edit, onClose }: { p: Project; edit: (fn: (x: Project) => Project, history?: boolean) => void; onClose: () => void }) {
  const scenes = shootingOrder(p)
  const custom = !!p.order?.length && scenes.some((sc, i) => sc.id !== p.scenes[i]?.id)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const settle = useRef(false)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])

  const set = (d: Drag | null) => { dragRef.current = d; setDrag(d) }
  const start = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    const row = e.currentTarget as HTMLElement
    const next = row.nextElementSibling as HTMLElement | null
    const step = next ? next.offsetTop - row.offsetTop : row.offsetHeight + 6
    row.setPointerCapture(e.pointerId)
    e.preventDefault()
    set({ from: i, to: i, dy: 0, step, y0: e.clientY, top0: list.current?.scrollTop || 0 })
  }
  const move = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    const box = list.current
    // near the window's top or bottom edge the list scrolls along
    if (box) {
      const r = box.getBoundingClientRect()
      if (e.clientY < r.top + 40) box.scrollTop -= 8
      else if (e.clientY > r.bottom - 40) box.scrollTop += 8
    }
    const dy = e.clientY - d.y0 + ((box?.scrollTop || 0) - d.top0)
    const to = Math.max(0, Math.min(scenes.length - 1, d.from + Math.round(dy / d.step)))
    set({ ...d, dy, to })
  }
  const end = () => {
    const d = dragRef.current
    if (!d) return
    if (d.to !== d.from) {
      const ids = scenes.map((x) => x.id)
      const [id] = ids.splice(d.from, 1)
      ids.splice(d.to, 0, id)
      settle.current = true // the new order is drawn in place, with no slide back
      edit((x) => ({ ...x, order: ids }), true)
      requestAnimationFrame(() => requestAnimationFrame(() => { settle.current = false }))
    }
    set(null)
  }
  const shift = (i: number) => {
    if (!drag || i === drag.from) return 0
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.step
    if (drag.from > drag.to && i >= drag.to && i < drag.from) return drag.step
    return 0
  }

  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet order-sheet" role="dialog" aria-label="Shooting order">
        <header className="order-head">
          <div className="grow">
            <h2>Shooting order</h2>
            <p className="muted small">Drag the scenes into the order you shoot them. On set follows it; the list and the scene numbers stay as they are.</p>
          </div>
          <button className="tool" title="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        <div className={`order-list${drag ? ' dragging' : ''}`} ref={list}>
          {scenes.map((sc, i) => {
            const on = drag?.from === i
            return (
              <div key={sc.id} className={`order-row${on ? ' lifted' : ''}${settle.current ? ' still' : ''}`}
                style={{ transform: on ? `translateY(${drag!.dy}px) scale(1.02)` : `translateY(${shift(i)}px)` }}
                onPointerDown={(e) => start(e, i)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
                <span className="order-grip" aria-hidden="true"><Icon name="grip" size={18} /></span>
                <b className="order-pos">{on ? drag!.to + 1 : i + 1 + (shift(i) ? (shift(i) < 0 ? -1 : 1) : 0)}</b>
                <span className="order-no">{sc.number}</span>
                <span className="grow ellipsis">{caps(sc.heading) || <span className="muted">Scene {sc.number}</span>}</span>
                <span className="muted small">{sc.shots.length} shots</span>
              </div>
            )
          })}
          {!scenes.length && <p className="muted">No scenes yet.</p>}
        </div>
        <footer className="order-foot">
          <button className="pill" disabled={!custom} onClick={() => edit((x) => ({ ...x, order: [] }), true)}>Script order</button>
          <span className="grow" />
          <button className="pill primary" onClick={onClose}>Done</button>
        </footer>
      </div>
    </div>
  )
}
