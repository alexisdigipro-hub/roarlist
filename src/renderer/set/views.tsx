// On set, the floor plans and the script (Alex, 10 Dec 2026: "here there will be the lighting plan and the script in
// paragraphs I asked for", on the On set switch next to List | Storyboard). Both read only, like the rest of the page:
// the plan's marks are tapped to read them (and the cards beside it light their mark), the plan and the recce photos
// open full screen with two fingers to zoom; the script reads as a screenplay, each paragraph with its tick (the one
// thing a tap changes) and its shots, a shot opening its frame with its own tick.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Plan, PlanItem, Project, Scene, ScriptPara, Shot } from '../../shared/api'
import { caps } from '../../shared/caps'
import { beamOf, cleanPlan, kelvinColor, lensAngle, planSvg } from '../../shared/plan'
import { IMG } from '../../shared/clean'
import { fmtDur, shotNo } from '../../shared/print'
import { val } from '../i18n'

export type Load = (file: string) => Promise<string>

const Ic = ({ d, size = 22, w = 1.8 }: { d: string; size?: number; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const P = {
  check: 'M5 12.5l4.5 4.5L19 7',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  close: 'M6 6l12 12M18 6L6 18',
  reset: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5',
}

const ROLE: Record<string, string> = { key: 'Key', fill: 'Fill', back: 'Back', practical: 'Practical', ambience: 'Ambience', bounce: 'Bounce', negative: 'Negative fill' }
const KIND: Record<string, string> = { camera: 'Camera', light: 'Light', actor: 'Actor', prop: 'Prop', note: 'Note' }

function useSrc(load: Load, file: string) {
  const [src, setSrc] = useState('')
  useEffect(() => { let live = true; if (file) load(file).then((u) => { if (live) setSrc(u) }); return () => { live = false } }, [load, file])
  return src
}

function Head({ sc, right }: { sc: Scene; right?: React.ReactNode }) {
  return <h2 className="set-scene-head"><span className="set-scene-no">{sc.number}</span><span className="set-scene-h">{caps(sc.heading)}</span>{right}</h2>
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="sv-empty"><b>{title}</b><span>{text}</span></div>
}

/* ---------------- the floor plans ---------------- */

export function PlanView({ p, scenes, load }: { p: Project; scenes: Scene[]; load: Load }) {
  const withPlan = scenes.filter((sc) => sc.plan)
  if (!withPlan.length) return <Empty title="No floor plans yet" text="Draw them in RoarList, in Plan & lights: the cameras, the lights in their Kelvin, the actors and the props, on a recce photo or a grid. They show here, also with no signal." />
  return <>{scenes.map((sc) => <ScenePlan key={sc.id} p={p} sc={sc} load={load} />)}</>
}

function ScenePlan({ p, sc, load }: { p: Project; sc: Scene; load: Load }) {
  const plan = useMemo(() => cleanPlan(sc.plan, (f) => IMG.test(f)), [sc.plan])
  const [sel, setSel] = useState('')
  const [full, setFull] = useState<string | null>(null) // null closed, '' the plan, else a photo
  const nos = sc.shots.map((_, i) => shotNo(sc.number, i))
  const shotDone = (no: string) => sc.shots[nos.indexOf(no)]?.done
  if (!plan) {
    return (
      <section className="set-scene sv-dim">
        <Head sc={sc} />
        <p className="sv-none">No floor plan for this scene.</p>
      </section>
    )
  }
  const pick = (id: string) => setSel((s) => (s === id ? '' : id))
  const cams = plan.items.filter((x) => x.kind === 'camera')
  const lights = plan.items.filter((x) => x.kind === 'light')
  const people = plan.items.filter((x) => x.kind === 'actor' || x.kind === 'prop')
  const notes = plan.items.filter((x) => x.kind === 'note')
  const item = plan.items.find((x) => x.id === sel)
  return (
    <section className="set-scene">
      <Head sc={sc} right={plan.block ? <span className="sv-block">{plan.block}</span> : undefined} />
      <div className="sv-plan">
        <div className="sv-left">
          <PlanFigure pid={p.id} plan={plan} sel={sel} load={load} onPick={pick} />
          <button className="sv-expand" aria-label="Open the plan full screen" onClick={() => setFull('')}><Ic d={P.expand} size={22} /></button>
          {item && <Detail it={item} done={shotDone} onClose={() => setSel('')} />}
        </div>
        <div className="sv-side">
          {plan.notes && <p className="sv-notes">{plan.notes}</p>}
          {!!cams.length && <h3 className="sv-h">Cameras</h3>}
          {cams.map((c) => (
            <button key={c.id} className={`sv-tile cam${c.id === sel ? ' on' : ''}`} onClick={() => pick(c.id)}>
              <i className="sv-sw cam" />
              <span className="grow">
                <b>{c.label || 'Camera'}</b>
                <small>{[c.lens, lensAngle(c.lens) ? `${lensAngle(c.lens)}°` : '', c.height].filter(Boolean).join(' · ')}</small>
                {!!c.shots.length && <span className="sv-chips">{c.shots.map((n) => <em key={n} className={shotDone(n) ? 'ok' : ''}>{n}</em>)}</span>}
              </span>
            </button>
          ))}
          {!!lights.length && <h3 className="sv-h">Lights</h3>}
          {lights.map((l) => (
            <button key={l.id} className={`sv-tile${l.id === sel ? ' on' : ''}`} onClick={() => pick(l.id)}>
              <i className="sv-sw" style={{ '--k': l.role === 'negative' ? '#111' : kelvinColor(l.kelvin) } as React.CSSProperties} />
              <span className="grow">
                <b>{l.label || 'Light'}{l.role ? <span className="sv-role">{ROLE[l.role] || l.role}</span> : null}</b>
                <small>{[l.kelvin ? `${l.kelvin}K` : '', l.fixture, l.power].filter(Boolean).join(' · ')}</small>
              </span>
            </button>
          ))}
          {!!people.length && <h3 className="sv-h">Actors & props</h3>}
          {!!people.length && (
            <div className="sv-pills">{people.map((x) => <button key={x.id} className={`sv-pill ${x.kind}${x.id === sel ? ' on' : ''}`} onClick={() => pick(x.id)}><i />{x.label || KIND[x.kind]}</button>)}</div>
          )}
          {!!notes.length && <h3 className="sv-h">Notes</h3>}
          {notes.map((n, i) => (
            <button key={n.id} className={`sv-tile note${n.id === sel ? ' on' : ''}`} onClick={() => pick(n.id)}>
              <i className="sv-num">{i + 1}</i><span className="grow"><b>{n.label || n.notes}</b>{n.label && n.notes ? <small>{n.notes}</small> : null}</span>
            </button>
          ))}
          {plan.photos.length > 0 && (
            <>
              <h3 className="sv-h">Recce photos</h3>
              <div className="sv-photos">{plan.photos.map((f) => <Thumb key={f} file={f} load={load} onOpen={() => setFull(f)} />)}</div>
            </>
          )}
        </div>
      </div>
      {full !== null && (
        <Zoom title={`${sc.number} ${caps(sc.heading)}`} onClose={() => setFull(null)}>
          {full === '' ? <PlanFigure pid={p.id} plan={plan} sel={sel} load={load} onPick={pick} big /> : <BigPhoto file={full} load={load} />}
        </Zoom>
      )}
    </section>
  )
}

function PlanFigure({ plan, sel, load, onPick, big }: { pid: string; plan: Plan; sel: string; load: Load; onPick: (id: string) => void; big?: boolean }) {
  const src = useSrc(load, plan.image)
  const svg = useMemo(() => planSvg(plan, { selected: sel, grid: !plan.image }), [plan, sel])
  // a tap on a mark reads it (a drag or a pinch is not a tap)
  const start = useRef<{ x: number; y: number } | null>(null)
  return (
    <div className={`sv-fig${plan.image ? '' : ' is-grid'}${big ? ' big' : ''}`} style={{ aspectRatio: String(plan.ratio), '--r': plan.ratio } as React.CSSProperties}
      onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY } }}
      onPointerUp={(e) => {
        const s = start.current
        start.current = null
        if (!s || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) return
        const g = (e.target as Element).closest('[data-item]')
        if (g) onPick(g.getAttribute('data-item')!)
      }}>
      {src && <img src={src} alt="" draggable={false} />}
      <div className="sv-marks" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  )
}

function Detail({ it, done, onClose }: { it: PlanItem; done: (no: string) => boolean | undefined; onClose: () => void }) {
  const lines: [string, string][] = []
  if (it.kind === 'camera') {
    if (it.lens) lines.push(['Lens', `${it.lens}${lensAngle(it.lens) ? ` · ${lensAngle(it.lens)}° across` : ''}`])
    if (it.height) lines.push(['Height', it.height])
  }
  if (it.kind === 'light') {
    if (it.fixture) lines.push(['Fixture', it.fixture])
    if (it.kelvin) lines.push(['Kelvin', `${it.kelvin}K`])
    if (it.power) lines.push(['Power', it.power])
    if (it.role) lines.push(['Role', ROLE[it.role] || it.role])
    if (it.role !== 'negative') lines.push(['Beam', `${beamOf(it)}°`])
  }
  if (it.notes) lines.push(['Notes', it.notes])
  const swatch = it.kind === 'light' ? kelvinColor(it.kelvin) : it.kind === 'camera' ? '#ff6b57' : it.kind === 'actor' ? '#2f8cff' : '#8b8273'
  return (
    <div className="sv-detail" key={it.id}>
      <div className="sv-detail-top">
        <i className="sv-sw" style={{ '--k': swatch } as React.CSSProperties} />
        <b className="grow">{KIND[it.kind]}{it.label ? ` ${it.label}` : ''}</b>
        <button className="sv-x" aria-label="Close" onClick={onClose}><Ic d={P.close} size={18} /></button>
      </div>
      {lines.map(([k, v]) => <p key={k}><em>{k}</em>{v}</p>)}
      {it.kind === 'camera' && !!it.shots.length && <p><em>Shots</em><span className="sv-chips">{it.shots.map((n) => <em key={n} className={done(n) ? 'ok' : ''}>{n}</em>)}</span></p>}
    </div>
  )
}

function Thumb({ file, load, onOpen }: { file: string; load: Load; onOpen: () => void }) {
  const src = useSrc(load, file)
  return <button className="sv-thumb" aria-label="See the photo big" onClick={onOpen}>{src && <img src={src} alt="" draggable={false} />}</button>
}
function BigPhoto({ file, load }: { file: string; load: Load }) {
  const src = useSrc(load, file)
  return src ? <img className="sv-bigphoto" src={src} alt="" draggable={false} /> : <div className="set-spin" />
}

// full screen, two fingers zoom and move it (a wheel or a trackpad too); one finger moves it once it is zoomed in
function Zoom({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const [v, setV] = useState({ s: 1, x: 0, y: 0 })
  const [out, setOut] = useState(false)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const last = useRef<{ d: number; cx: number; cy: number } | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const close = () => { setOut(true); setTimeout(onClose, 200) }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k)
    const html = document.documentElement
    const was = html.style.overflow
    html.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); html.style.overflow = was }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const clampS = (s: number) => Math.min(6, Math.max(1, s))
  const around = (st: typeof v, s: number, cx: number, cy: number) => {
    // zoom about a point (cx, cy measured from the stage's centre), so what is under the fingers stays there
    const k = s / st.s
    return s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: cx - (cx - st.x) * k, y: cy - (cy - st.y) * k }
  }
  const centre = () => { const r = stage.current!.getBoundingClientRect(); return { ox: r.left + r.width / 2, oy: r.top + r.height / 2 } }
  const gesture = () => {
    const a = [...pts.current.values()]
    if (a.length < 2) return null
    const { ox, oy } = centre()
    return { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), cx: (a[0].x + a[1].x) / 2 - ox, cy: (a[0].y + a[1].y) / 2 - oy }
  }
  return createPortal(
    <div className={`sv-zoom${out ? ' out' : ''}`} role="dialog" aria-label={title}>
      <div className="sv-zoom-top">
        <b className="grow">{title}</b>
        {v.s > 1 && <button className="set-btn icon" aria-label="Fit to screen" onClick={() => setV({ s: 1, x: 0, y: 0 })}><Ic d={P.reset} /></button>}
        <button className="set-btn icon" aria-label="Close" onClick={close}><Ic d={P.close} /></button>
      </div>
      <div ref={stage} className="sv-stage"
        onWheel={(e) => { const { ox, oy } = centre(); setV((st) => around(st, clampS(st.s * Math.exp(-e.deltaY / 300)), e.clientX - ox, e.clientY - oy)) }}
        onPointerDown={(e) => { pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); last.current = gesture() }}
        onPointerMove={(e) => {
          const was = pts.current.get(e.pointerId)
          if (!was) return
          pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          const g = gesture()
          if (g && last.current) {
            const l = last.current
            setV((st) => { const z = around(st, clampS(st.s * (g.d / (l.d || 1))), l.cx, l.cy); return z.s === 1 ? z : { ...z, x: z.x + g.cx - l.cx, y: z.y + g.cy - l.cy } })
            last.current = g
          } else if (pts.current.size === 1) {
            setV((st) => (st.s > 1 ? { ...st, x: st.x + e.clientX - was.x, y: st.y + e.clientY - was.y } : st))
          }
        }}
        onPointerUp={(e) => { pts.current.delete(e.pointerId); last.current = gesture() }}
        onPointerCancel={(e) => { pts.current.delete(e.pointerId); last.current = gesture() }}>
        <div className="sv-zoom-in" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }}>{children}</div>
      </div>
      <p className="sv-zoom-hint">{v.s > 1 ? `${Math.round(v.s * 100)}%` : 'Two fingers to zoom · tap a mark to read it'}</p>
    </div>,
    document.body,
  )
}

/* ---------------- the script ---------------- */

// a paragraph as a screenplay sets it: a name in capitals on its own line starts dialogue, (a note in brackets)
// under it is the parenthetical, anything else is action
type Block = { kind: 'action' | 'name' | 'paren' | 'line'; text: string }
const isName = (l: string) => l.length <= 38 && /\p{Lu}/u.test(l) && !/\p{Ll}/u.test(l.replace(/\(.*?\)/g, '')) && !/[.!?;:]$/.test(l.replace(/\(.*?\)/g, '').trim())
function blocks(text: string): Block[] {
  const out: Block[] = []
  let talking = false
  for (const raw of text.split('\n')) {
    const l = raw.trim()
    if (!l) { talking = false; continue }
    if (isName(l)) { out.push({ kind: 'name', text: l }); talking = true; continue }
    if (talking && /^\(.*\)$/.test(l)) { out.push({ kind: 'paren', text: l }); continue }
    out.push({ kind: talking ? 'line' : 'action', text: l })
  }
  return out
}

export function ScriptView({ p, scenes, r, hideDone, edit, load, onPara, onShot }: {
  p: Project; scenes: Scene[]; r: number; hideDone: boolean; edit: boolean; load: Load
  onPara: (id: string) => void; onShot: (id: string) => void
}) {
  const [open, setOpen] = useState<{ s: Shot; no: string } | null>(null)
  const any = scenes.some((sc) => sc.script?.length)
  if (!any) return <Empty title="No script yet" text="Write it in RoarList, in Script: the scene paragraph by paragraph, each tied to its shots. It reads here as a screenplay, and every paragraph gets a tick." />
  const live = open && scenes.flatMap((sc) => sc.shots).find((s) => s.id === open.s.id)
  return (
    <>
      {scenes.map((sc) => {
        const list = sc.script || []
        const nos = sc.shots.map((_, i) => shotNo(sc.number, i))
        const used = new Set(list.flatMap((x) => x.shots))
        const loose = nos.filter((n) => !used.has(n))
        const d = list.filter((x) => x.done).length
        const shown = hideDone ? list.filter((x) => !x.done) : list
        if (hideDone && list.length && !shown.length) return null
        return (
          <section key={sc.id} className={`set-scene${list.length ? '' : ' sv-dim'}`}>
            <Head sc={sc} right={list.length ? <span className="set-scene-c">{d}/{list.length}</span> : undefined} />
            {!list.length && <p className="sv-none">No script for this scene.</p>}
            <div className="sv-page">
              {shown.map((x) => (
                <Para key={x.id} x={x} n={list.indexOf(x) + 1} sc={sc} nos={nos} edit={edit}
                  onTick={() => onPara(x.id)} onShot={(no) => { const s = sc.shots[nos.indexOf(no)]; if (s) setOpen({ s, no }) }} />
              ))}
            </div>
            {!!list.length && loose.length > 0 && <p className="sv-loose">Shots with no paragraph: <b>{loose.join(' ')}</b></p>}
          </section>
        )
      })}
      {open && live && <ShotSheet p={p} s={live} no={open.no} r={r} edit={edit} load={load} onTick={() => onShot(live.id)} onClose={() => setOpen(null)} />}
    </>
  )
}

function Para({ x, n, sc, nos, edit, onTick, onShot }: { x: ScriptPara; n: number; sc: Scene; nos: string[]; edit: boolean; onTick: () => void; onShot: (no: string) => void }) {
  const b = useMemo(() => blocks(x.text), [x.text])
  return (
    <div className={`sv-para${x.done ? ' done' : ''}${x.shots.length ? '' : ' no-shot'}`}>
      <b className="sv-pno">{n}</b>
      <div className="sv-text">
        {b.length ? b.map((k, i) => <p key={i} className={`sv-${k.kind}`}>{k.kind === 'name' ? caps(k.text) : k.text}</p>) : <p className="sv-action muted">Empty paragraph</p>}
        <div className="sv-chips big">
          {x.shots.map((no) => {
            const s = sc.shots[nos.indexOf(no)]
            return s
              ? <button key={no} className={s.done ? 'ok' : ''} onClick={onShot.bind(null, no)}>{s.done && <Ic d={P.check} size={14} w={2.6} />}{no}</button>
              : <span key={no} className="gone">{no}</span>
          })}
          {!x.shots.length && <span className="warn">No shot covers it</span>}
        </div>
      </div>
      <button className="set-tick" aria-pressed={x.done} aria-label={`Paragraph ${n} ${x.done ? 'checked' : 'not checked'}`} disabled={!edit} onClick={onTick}>
        <span><Ic d={P.check} size={30} w={2.4} /></span>
      </button>
    </div>
  )
}

function ShotSheet({ p, s, no, r, edit, load, onTick, onClose }: { p: Project; s: Shot; no: string; r: number; edit: boolean; load: Load; onTick: () => void; onClose: () => void }) {
  const src = useSrc(load, s.image)
  const [out, setOut] = useState(false)
  const close = () => { setOut(true); setTimeout(onClose, 200) }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const tags = [s.size, val(s.angle), val(s.move), s.lens, fmtDur(s.duration)].filter(Boolean)
  return createPortal(
    <div className={`sv-sheet-wrap${out ? ' out' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className={`sv-sheet${s.done ? ' done' : ''}`} role="dialog" aria-label={`Shot ${no}`} data-pid={p.id}>
        <div className="sv-sheet-pic">
          {s.image ? <div className="set-frame" style={{ aspectRatio: String(r) }}>{src && <img src={src} alt="" draggable={false} />}</div> : <div className="set-frame empty" style={{ aspectRatio: String(r) }} />}
          <b className="set-card-no">{no}</b>
          <button className="sv-x on-pic" aria-label="Close" onClick={close}><Ic d={P.close} size={20} /></button>
        </div>
        <div className="sv-sheet-body">
          {!!tags.length && <div className="set-tags">{tags.map((t, i) => <span key={i}>{t}</span>)}</div>}
          {s.description ? <p className="set-desc">{s.description}</p> : <p className="set-desc muted">No description</p>}
          {s.cast && <p className="set-line"><em>Cast</em>{s.cast}</p>}
          {s.notes && <p className="set-line"><em>Notes</em>{s.notes}</p>}
        </div>
        <button className="sv-sheet-tick" aria-pressed={s.done} disabled={!edit} onClick={onTick}>
          <span><Ic d={P.check} size={26} w={2.4} /></span>{s.done ? 'Shot done' : 'Mark shot done'}
        </button>
      </div>
    </div>,
    document.body,
  )
}
