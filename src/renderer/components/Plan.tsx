// Floor plan & lights (Alex, 10 Dec 2026: "a plan for each scene and for the lights… like the moodboard, a floor plan
// and the lights, on the photos I give you"). Each scene gets a picture underneath (a recce photo or a sketch of the
// space, or a plain grid) with marks on it: cameras with what they see and which shots they take, lights with their
// beam in the colour of their Kelvin, actors, props and numbered notes. Under it the scene's recce photos and the
// tables the gaffer and the camera team read. The drawing itself is shared with the PDF (shared/plan.ts).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Plan, PlanItem, PlanKind, Project, Scene } from '../../shared/api'
import { caps } from '../../shared/caps'
import { shotNo } from '../../shared/print'
import { FIXTURES, KELVINS, KINDS, ROLES, beamOf, cleanPlan, emptyPlan, fixtureOf, kelvinColor, lensAngle, newItem, planSvg, symbolSvg } from '../../shared/plan'
import type { Ops } from '../App'
import { t } from '../i18n'
import * as M from '../model'
import { IMG } from '../../shared/clean'
import { Icon } from './Icon'
import { Img } from './Img'

const L = t.pl
const LAYERS = 'roarlist-plan-layers'
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')

export function PlanView({ p, ops }: { p: Project; ops: Ops }) {
  // which marks are drawn, the same for every scene (cameras and lights can be hidden; the rest always show)
  const [hide, setHide] = useState<PlanKind[]>(() => { try { return JSON.parse(localStorage.getItem(LAYERS) || '[]') } catch { return [] } })
  useEffect(() => { try { localStorage.setItem(LAYERS, JSON.stringify(hide)) } catch { /* private */ } }, [hide])
  const toggle = useCallback((k: PlanKind) => setHide((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k])), [])
  return (
    <div className="scenes plans">
      {p.scenes.map((sc) => <ScenePlan key={sc.id} pid={p.id} sc={sc} ops={ops} hide={hide} toggle={toggle} />)}
    </div>
  )
}

const ScenePlan = memo(function ScenePlan({ pid, sc, ops, hide, toggle }: { pid: string; sc: Scene; ops: Ops; hide: PlanKind[]; toggle: (k: PlanKind) => void }) {
  // a plan as it should be, whatever wrote it
  const plan = useMemo(() => cleanPlan(sc.plan, (f) => IMG.test(f)), [sc.plan])
  const [sel, setSel] = useState('')
  const [busy, setBusy] = useState(false)
  const [big, setBig] = useState('')
  const [over, setOver] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // the plan's width on screen, so that symbols and tags keep their size; and how far it is zoomed in
  const [w, setW] = useState(0)
  const [zoom, setZoom] = useState(1)
  // a light drawing underneath (paper, a sketch) is turned dark so the marks read on it; a dark one stays as it is
  const [lightBase, setLightBase] = useState(true)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.getBoundingClientRect().width))
    ro.observe(el)
    return () => ro.disconnect()
  })
  const baseInput = useRef<HTMLInputElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)

  const setPlan = (fn: (pl: Plan) => Plan, record = false) =>
    ops.edit((x) => M.mapScene(x, sc.id, (s) => ({ ...s, plan: fn(cleanPlan(s.plan, (f) => IMG.test(f)) || emptyPlan()) })), record)
  const setItem = (id: string, patch: Partial<PlanItem>, record = false) =>
    setPlan((pl) => ({ ...pl, items: pl.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }), record)
  const removeItem = (id: string) => { setPlan((pl) => ({ ...pl, items: pl.items.filter((it) => it.id !== id) }), true); setSel('') }

  // pictures: made a sensible size and saved with the project, like the frames
  const ingest = async (files: Blob[]) => {
    setBusy(true)
    try { return (await Promise.all(files.map((f) => M.ingestImage(pid, f).catch(() => '')))).filter(Boolean) } finally { setBusy(false) }
  }
  const setBase = async (f: Blob) => { const [name] = await ingest([f]); if (name) setPlan((pl) => ({ ...pl, image: name, photos: pl.photos.includes(name) ? pl.photos : [...pl.photos, name] }), true) }
  const addPhotos = async (fs: Blob[]) => {
    const names = await ingest(fs)
    if (names.length) setPlan((pl) => ({ ...pl, photos: [...pl.photos, ...names], image: pl.image || names[0] }), true)
  }

  const add = (kind: PlanKind) => {
    const pl = plan || emptyPlan()
    const n = pl.items.filter((x) => x.kind === kind).length
    const label = kind === 'camera' ? String.fromCharCode(65 + (n % 26)) : kind === 'light' ? `L${n + 1}` : ''
    // a new mark lands near the middle, a little apart from the last one
    const it = newItem(kind, 0.5 + ((n % 5) - 2) * 0.04, 0.5 + ((n % 3) - 1) * 0.05, { label })
    setPlan((x) => ({ ...x, items: [...x.items, it] }), true)
    setSel(it.id)
    if (hide.includes(kind)) toggle(kind)
  }

  // dragging a mark moves it; dragging the handle turns it
  const drag = useRef<{ id: string; mode: 'move' | 'turn'; moved: boolean; dx: number; dy: number } | null>(null)
  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), r }
  }
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const g = (e.target as Element).closest('[data-item]')
    const turn = (e.target as Element).closest('.plan-turn')
    if (!g && !turn) { setSel(''); return }
    e.preventDefault()
    const id = turn ? sel : g!.getAttribute('data-item')!
    const it = plan?.items.find((x) => x.id === id)
    if (!it) return
    setSel(id)
    const q = at(e)
    drag.current = { id, mode: turn ? 'turn' : 'move', moved: false, dx: it.x - q.x, dy: it.y - q.y }
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !plan) return
    const q = at(e)
    const first = !d.moved
    d.moved = true
    if (d.mode === 'move') setItem(d.id, { x: Math.min(1, Math.max(0, q.x + d.dx)), y: Math.min(1, Math.max(0, q.y + d.dy)) }, first)
    else {
      const it = plan.items.find((x) => x.id === d.id)
      if (!it) return
      const px = (q.x - it.x) * q.r.width, py = (q.y - it.y) * q.r.height
      let deg = (Math.atan2(px, -py) * 180) / Math.PI
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      setItem(d.id, { rot: Math.round(((deg % 360) + 360) % 360) }, first)
    }
  }
  const up = () => { drag.current = null }

  // keys for the picked mark, when nothing is being typed
  useEffect(() => {
    if (!sel) return
    const key = (e: KeyboardEvent) => {
      if (typing() || !plan) return
      const it = plan.items.find((x) => x.id === sel)
      if (!it) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeItem(sel) }
      else if (e.key === '[' || e.key === ']') { e.preventDefault(); setItem(sel, { rot: (it.rot + (e.key === ']' ? 15 : 345)) % 360 }, true) }
      else if (e.key === 'Escape') setSel('')
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const s = e.shiftKey ? 0.02 : 0.005
        const dx = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, dy = e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0
        setItem(sel, { x: Math.min(1, Math.max(0, it.x + dx)), y: Math.min(1, Math.max(0, it.y + dy)) }, true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const files = (e: React.DragEvent) => Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
  const dropProps = (onFiles: (f: File[]) => void) => ({
    onDragOver: (e: React.DragEvent) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setOver(true) } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { const f = files(e); setOver(false); if (f.length) { e.preventDefault(); onFiles(f) } },
  })

  const head = (
    <div className="scene-head static">
      <span className="scene-tag">{caps(t.scene)}</span><b className="scene-no-text">{sc.number}</b>
      <span className="grow ellipsis">{caps(sc.heading)}</span>
      {plan?.block && <span className="plan-block">{plan.block}</span>}
    </div>
  )

  const inputs = (
    <>
      <input ref={baseInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setBase(f); e.target.value = '' }} />
      <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { const f = Array.from(e.target.files || []); if (f.length) addPhotos(f); e.target.value = '' }} />
    </>
  )

  if (!plan) {
    return (
      <section data-scene={sc.id} className="scene">
        {head}
        <div className={`plan-start${over ? ' over' : ''}`} {...dropProps((f) => addPhotos(f))}>
          <Icon name="image" size={26} />
          <p className="muted">{L.makeHint}</p>
          <div className="row">
            <button className="pill primary small" onClick={() => photoInput.current?.click()}><Icon name="plus" size={15} />{L.addPhotos}</button>
            <button className="pill small" onClick={() => setPlan((x) => x, true)}>{L.grid}</button>
          </div>
          {busy && <div className="spinner" />}
        </div>
        {inputs}
      </section>
    )
  }

  const item = plan.items.find((x) => x.id === sel)
  const show = KINDS.filter((k) => !hide.includes(k))
  const lights = plan.items.filter((x) => x.kind === 'light')
  const cams = plan.items.filter((x) => x.kind === 'camera')
  const notes = plan.items.filter((x) => x.kind === 'note')
  const shotNos = sc.shots.map((_, i) => shotNo(sc.number, i))

  return (
    <section data-scene={sc.id} className="scene">
      {head}
      <div className="plan-tools">
        {KINDS.map((k) => <button key={k} className={`pill small add-${k}`} onClick={() => add(k)}><Icon name="plus" size={14} />{L.kinds[k]}</button>)}
        <span className="grow" />
        <span className="plan-zoom">
          <button className="tool small" title={L.zoomOut} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.5))}>−</button>
          <button className="tool small fit" title={L.fit} onClick={() => setZoom(1)}>{zoom === 1 ? L.fit : `${Math.round(zoom * 100)}%`}</button>
          <button className="tool small" title={L.zoomIn} disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z * 1.5))}>+</button>
        </span>
        <span className="muted small">{L.layers}</span>
        {(['camera', 'light'] as PlanKind[]).map((k) => (
          <label key={k} className="plan-layer"><input type="checkbox" checked={!hide.includes(k)} onChange={() => toggle(k)} />{k === 'camera' ? L.cameras : L.lights}</label>
        ))}
      </div>
      <div className="plan-grid">
        <div className="plan-left">
          <div className="plan-stage">
          <div ref={box} className={`plan-canvas${plan.image ? '' : ' is-grid'}${over ? ' over' : ''}`} style={{ aspectRatio: plan.ratio, width: `${zoom * 100}%` }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} {...dropProps((f) => setBase(f[0]))}>
            {plan.image && (
              <Img projectId={pid} file={plan.image} draggable={false} className={`plan-img${lightBase ? ' inv' : ''}`} onLoad={(e) => {
                const im = e.currentTarget as HTMLImageElement
                try {
                  const c = document.createElement('canvas'); c.width = c.height = 16
                  const g = c.getContext('2d')!; g.drawImage(im, 0, 0, 16, 16)
                  const d = g.getImageData(0, 0, 16, 16).data
                  let l = 0; for (let i = 0; i < d.length; i += 4) l += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
                  setLightBase(l / 256 > 0.5)
                } catch { /* a picture from elsewhere: leave it */ }
                const r = im.naturalWidth / im.naturalHeight
                if (r > 0.2 && r < 5 && Math.abs(r - plan.ratio) > 0.01) setPlan((x) => ({ ...x, ratio: Math.round(r * 1000) / 1000 }))
              }} />
            )}
            <div className="plan-marks" dangerouslySetInnerHTML={{ __html: planSvg(plan, { selected: sel, show, grid: !plan.image, scale: w ? 1000 / w : 1.25 }) }} />
            {item && show.includes(item.kind) && (
              <span className="plan-turn" title={L.rot} style={{
                left: `calc(${item.x * 100}% + ${Math.sin((item.rot * Math.PI) / 180) * 46}px)`,
                top: `calc(${item.y * 100}% - ${Math.cos((item.rot * Math.PI) / 180) * 46}px)`,
              }} />
            )}
            {busy && <div className="plan-busy"><div className="spinner" /></div>}
          </div>
          </div>
          <Legend plan={plan} />
          <div className="plan-photos">
            <span className="muted small">{caps(L.photos)}</span>
            {plan.photos.map((f) => (
              <figure key={f} className={`plan-photo${f === plan.image ? ' on' : ''}`}>
                <button className="plan-thumb" title={t.viewImage} onClick={() => setBig(f)}><Img projectId={pid} file={f} draggable={false} /></button>
                <div className="plan-photo-tools">
                  {f !== plan.image && <button className="link small" onClick={() => setPlan((x) => ({ ...x, image: f, ratio: 4 / 3 }), true)}>{L.asBase}</button>}
                  <button className="tool small" title={t.removeImage} onClick={() => setPlan((x) => ({ ...x, photos: x.photos.filter((y) => y !== f), image: x.image === f ? '' : x.image }), true)}><Icon name="close" size={13} /></button>
                </div>
              </figure>
            ))}
            <button className="plan-photo add" title={L.addPhotos} onClick={() => photoInput.current?.click()}><Icon name="plus" size={18} /></button>
            <span className="grow" />
            <button className="link small" onClick={() => baseInput.current?.click()}>{L.baseSet}</button>
            {plan.image && <button className="link small" onClick={() => setPlan((x) => ({ ...x, image: '', ratio: 4 / 3 }), true)}>{L.baseClear}</button>}
          </div>
        </div>

        <aside className="plan-side">
          {item ? (
            <Inspector it={item} shotNos={shotNos} set={(patch, rec) => setItem(item.id, patch, rec)} remove={() => removeItem(item.id)} close={() => setSel('')} />
          ) : (
            <div className="plan-scene">
              <label className="plan-field"><span>{caps(L.block)}</span><input value={plan.block} placeholder={L.blockPh} onChange={(e) => setPlan((x) => ({ ...x, block: e.target.value }))} /></label>
              <label className="plan-field"><span>{caps(L.notes)}</span><textarea rows={4} value={plan.notes} placeholder={L.notesPh} onChange={(e) => setPlan((x) => ({ ...x, notes: e.target.value }))} /></label>
              <p className="muted small">{L.pick}</p>
              <button className="link small danger" onClick={() => { if (confirm(L.removePlanQ)) ops.edit((x) => M.mapScene(x, sc.id, (s) => { const { plan: _gone, ...rest } = s; return rest }), true) }}><Icon name="trash" size={14} />{L.removePlan}</button>
            </div>
          )}
        </aside>
      </div>

      {(lights.length > 0 || cams.length > 0 || notes.length > 0) && (
        <div className="plan-tables">
          {cams.length > 0 && (
            <table className="plan-table">
              <thead><tr><th>{caps(L.cameras)}</th><th>{caps(L.lens)}</th><th>{caps(L.height)}</th><th>{caps(L.shots)}</th><th>{caps(L.itemNotes)}</th></tr></thead>
              <tbody>{cams.map((c) => (
                <tr key={c.id} className={c.id === sel ? 'on' : ''} onClick={() => setSel(c.id)}>
                  <td><span className="plan-id cam">{c.label || '·'}</span></td><td>{c.lens}{lensAngle(c.lens) ? <small className="muted"> {lensAngle(c.lens)}°</small> : null}</td><td>{c.height}</td><td>{c.shots.join(' ')}</td><td className="muted">{c.notes}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {lights.length > 0 && (
            <table className="plan-table">
              <thead><tr><th>{caps(L.lights)}</th><th>{caps(L.type)}</th><th>{caps(L.fixture)}</th><th>{caps(L.kelvin)}</th><th>{caps(L.power)}</th><th>{caps(L.role)}</th><th>{caps(L.itemNotes)}</th></tr></thead>
              <tbody>{lights.map((l) => (
                <tr key={l.id} className={l.id === sel ? 'on' : ''} onClick={() => setSel(l.id)}>
                  <td><span className="plan-id" style={{ borderColor: kelvinColor(l.kelvin) }}>{l.label || '·'}</span></td>
                  <td><span className="plan-sym" dangerouslySetInnerHTML={{ __html: symbolSvg(fixtureOf(l), l.kelvin || 3200) }} /><small className="muted">{L.fx[fixtureOf(l)]}</small></td>
                  <td>{l.fixture}</td><td className="nowrap"><i className="dot" style={{ background: kelvinColor(l.kelvin) }} />{l.kelvin ? `${l.kelvin}K` : ''}</td><td>{l.power}</td><td>{l.role && <span className={`plan-role r-${l.role}`}>{L.roles[l.role] || l.role}</span>}</td><td className="muted">{l.notes}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {notes.length > 0 && (
            <ol className="plan-notes">{notes.map((n) => <li key={n.id} className={n.id === sel ? 'on' : ''} onClick={() => setSel(n.id)}>{[n.label, n.notes].filter(Boolean).join(': ')}</li>)}</ol>
          )}
        </div>
      )}
      {inputs}
      {big && <Viewer pid={pid} file={big} onClose={() => setBig('')} />}
    </section>
  )
})

function Inspector({ it, shotNos, set, remove, close }: { it: PlanItem; shotNos: string[]; set: (p: Partial<PlanItem>, record?: boolean) => void; remove: () => void; close: () => void }) {
  const text = (k: 'label' | 'lens' | 'height' | 'fixture' | 'power' | 'notes', label: string, ph = '', list?: string) => (
    <label className="plan-field"><span>{caps(label)}</span>
      {k === 'notes'
        ? <textarea rows={3} value={it.notes} onChange={(e) => set({ notes: e.target.value })} />
        : <input value={it[k]} placeholder={ph} list={list} onChange={(e) => set({ [k]: e.target.value })} />}
    </label>
  )
  const auto = it.kind === 'camera' ? lensAngle(it.lens) || 50 : 40
  return (
    <div className="plan-inspector">
      <div className="row">
        <b className="grow">{L.kinds[it.kind]}{it.label ? ` ${it.label}` : ''}</b>
        <button className="tool small" title={t.close} onClick={close}><Icon name="close" size={15} /></button>
      </div>
      {text('label', L.label, it.kind === 'camera' ? 'A' : it.kind === 'light' ? 'L1' : '')}
      <label className="plan-field"><span>{caps(L.rot)} · {it.rot}°</span>
        <input type="range" min={0} max={359} value={it.rot} onChange={(e) => set({ rot: Number(e.target.value) })} />
      </label>
      {it.kind === 'camera' && (
        <>
          {text('lens', L.lens, '35mm', 'lenses')}
          {text('height', L.height, '160cm')}
          <div className="plan-field"><span>{caps(L.shots)}</span>
            <div className="plan-chips">
              {shotNos.map((n) => {
                const on = it.shots.includes(n)
                return <button key={n} className={`chip${on ? ' on' : ''}`} onClick={() => set({ shots: on ? it.shots.filter((x) => x !== n) : [...it.shots, n].sort((a, b) => shotNos.indexOf(a) - shotNos.indexOf(b)) }, true)}>{n}</button>
              })}
            </div>
          </div>
        </>
      )}
      {it.kind === 'light' && (
        <>
          {text('fixture', L.fixture, 'Aputure 600d + softbox')}
          <label className="plan-field"><span>{caps(L.kelvin)}</span>
            <div className="row">
              <input type="number" min={1000} max={20000} step={100} value={it.kelvin || ''} onChange={(e) => set({ kelvin: Math.max(0, Number(e.target.value) || 0) })} />
              <i className="dot big" style={{ background: kelvinColor(it.kelvin) }} />
            </div>
            <div className="plan-chips">{KELVINS.map((k) => <button key={k} className={`chip${it.kelvin === k ? ' on' : ''}`} onClick={() => set({ kelvin: k }, true)}>{k}</button>)}</div>
          </label>
          {text('power', L.power, '50%, 1/4 CTO')}
          <label className="plan-field"><span>{caps(L.role)}</span>
            <select value={it.role} onChange={(e) => set({ role: e.target.value }, true)}>
              <option value="" />
              {ROLES.map((r) => <option key={r} value={r}>{L.roles[r]}</option>)}
            </select>
          </label>
        </>
      )}
      {(it.kind === 'camera' || it.kind === 'light') && (
        <label className="plan-field"><span>{caps(L.beam)} · {it.beam ? `${it.beam}°` : `${L.beamAuto} ${auto}°`}</span>
          <input type="range" min={0} max={170} value={it.beam || beamOf(it)} onChange={(e) => set({ beam: Number(e.target.value) })} onDoubleClick={() => set({ beam: 0 }, true)} />
        </label>
      )}
      {text('notes', L.itemNotes)}
      <button className="link small danger" onClick={remove}><Icon name="trash" size={14} />{L.remove}</button>
    </div>
  )
}

// what each symbol means, only for what this plan has, and the Kelvin scale its beams are coloured by
function Legend({ plan }: { plan: Plan }) {
  const kinds = new Set(plan.items.map((x) => x.kind))
  const types = FIXTURES.filter((f) => plan.items.some((x) => x.kind === 'light' && fixtureOf(x) === f))
  const entry = (svg: string, label: string) => <span key={label} className="plan-leg"><span className="plan-sym" dangerouslySetInnerHTML={{ __html: svg }} />{label}</span>
  if (!plan.items.length) return null
  return (
    <div className="plan-legend">
      <span className="plan-legend-title">{caps(L.legend)}</span>
      {kinds.has('camera') && entry(symbolSvg('camera'), L.fov)}
      {types.map((f) => entry(symbolSvg(f), L.fx[f]))}
      {kinds.has('actor') && entry(symbolSvg('actor'), L.actor)}
      {kinds.has('prop') && entry(symbolSvg('prop'), L.prop)}
      {kinds.has('note') && entry(symbolSvg('note'), L.note)}
      {kinds.has('light') && (
        <span className="plan-kelvin">
          <i style={{ background: `linear-gradient(90deg, ${[1900, 2700, 3200, 4300, 5600, 6500, 8000].map((k) => kelvinColor(k)).join(', ')})` }} />
          <small><span>1900K</span><span>3200K</span><span>5600K</span><span>8000K</span></small>
        </span>
      )}
    </div>
  )
}

function Viewer({ pid, file, onClose }: { pid: string; file: string; onClose: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return createPortal(
    <div className="plan-viewer" onClick={onClose}><Img projectId={pid} file={file} draggable={false} /></div>,
    document.body,
  )
}
