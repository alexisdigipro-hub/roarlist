// Shooting order (Alex, 10 Dec 2026: "somewhere outside, put the scenes in the order you want, so they come out in that
// order"): the order On set shows the scenes in, kept in the list (Project.order, scene ids). The list itself keeps the
// script's order and the scene numbers stay as they are. Scenes not placed yet follow in the script's order.
import { useEffect } from 'react'
import type { Project } from '../../shared/api'
import { caps } from '../../shared/caps'
import { Icon } from './Icon'

export const shootingOrder = (p: Project) => {
  const at = new Map((p.order || []).map((id, i) => [id, i]))
  return [...p.scenes].map((sc, i) => ({ sc, i })).sort((a, b) => (at.get(a.sc.id) ?? 1e6 + a.i) - (at.get(b.sc.id) ?? 1e6 + b.i)).map((x) => x.sc)
}

export function OrderSheet({ p, edit, onClose }: { p: Project; edit: (fn: (x: Project) => Project, history?: boolean) => void; onClose: () => void }) {
  const scenes = shootingOrder(p)
  const custom = !!p.order?.length && scenes.some((sc, i) => sc.id !== p.scenes[i]?.id)
  const move = (i: number, by: number) => {
    const ids = scenes.map((x) => x.id)
    const j = i + by
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    edit((x) => ({ ...x, order: ids }), true)
  }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet order-sheet" role="dialog" aria-label="Shooting order">
        <header className="order-head">
          <div className="grow">
            <h2>Shooting order</h2>
            <p className="muted small">The order On set shows the scenes in. The list and the scene numbers stay as they are.</p>
          </div>
          <button className="tool" title="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        <div className="order-list">
          {scenes.map((sc, i) => (
            <div key={sc.id} className="order-row">
              <b className="order-pos">{i + 1}</b>
              <span className="order-no">{sc.number}</span>
              <span className="grow ellipsis">{caps(sc.heading) || <span className="muted">Scene {sc.number}</span>}</span>
              <span className="muted small">{sc.shots.length}</span>
              <button className="tool" title="Earlier" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={18} /></button>
              <button className="tool" title="Later" disabled={i === scenes.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={18} /></button>
            </div>
          ))}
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
