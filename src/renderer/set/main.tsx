// RoarList on set (Alex, 10 Dec 2026: "a mode where you see the whole shot list with no menu on the left, the buttons do
// not press, nothing changes if you touch it, only the tick on the right, made for my tablet"; then: "it has to work
// offline somehow"; his tablet is Android).
// The shot list read only, full screen, large to touch; the one thing a tap changes is a shot's tick. Opened from
// RoarList's On set button (roarlist/set/?id=<list>) or as an app installed on the tablet (roarlist-set.webmanifest).
// Offline: the list is kept on the device (localStorage) with its pictures (Cache Storage), and the page itself by
// set-sw.js; a tick with no signal waits on the device and goes up when the signal is back, applied to the
// newest copy on the server, so nobody else's changes are overwritten.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Project, Shot } from '../../shared/api'
import { clean } from '../../shared/clean'
import { caps } from '../../shared/caps'
import { shootingOrder } from '../components/OrderSheet'
import { fmtDur, ratio, shotNo } from '../../shared/print'
import { val } from '../i18n'
import { currentSession, sb } from '../cloud'
import { PlanView, ScriptView } from './views'
import { imagesOf } from '../../shared/clean'
import './set.css'

const BUCKET = 'roarlist-images'
const IMG_CACHE = 'roarlist-set-img'
const K = { list: (id: string) => `rlset:list:${id}`, queue: (id: string) => `rlset:q:${id}`, index: 'rlset:index', edit: 'rlset:edit', uid: 'rlset:uid' }
const TABLE = 'roarlist_projects'

// the signed-in account (shared with RoarList on this address); its id is kept, the pictures live under it
async function signedIn(): Promise<boolean> {
  const s = await currentSession()
  if (s?.user.id) write(K.uid, s.user.id)
  return !!s
}
const canEdit = () => true // every list here is the account's own

type Saved = { id: string; title: string; date: string; shots: number; done: number; at: number }
type Queue = Record<string, boolean>
type Status = 'loading' | 'synced' | 'offline' | 'waiting' | 'gone' | 'nolist' | 'signedout'

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* full or private */ } }
const count = (p: Project) => { let shots = 0, done = 0; for (const sc of p.scenes) for (const s of sc.shots) { shots++; if (s.done) done++ } return { shots, done } }
// the ticks waiting on this device: a shot by its id, a script paragraph by 'p:' and its id
const withQueue = (p: Project, q: Queue): Project => (Object.keys(q).length
  ? { ...p, scenes: p.scenes.map((sc) => ({
    ...sc,
    shots: sc.shots.map((s) => (s.id in q ? { ...s, done: q[s.id] } : s)),
    ...(sc.script ? { script: sc.script.map((x) => (`p:${x.id}` in q ? { ...x, done: q[`p:${x.id}`] } : x)) } : {}),
  })) }
  : p)
const fmtDate = (d: string) => (d ? new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '')

// the list kept on this device, and the index of every list kept here (the start screen offline)
function keep(p: Project) {
  write(K.list(p.id), p)
  const c = count(p)
  const idx = read<Saved[]>(K.index, []).filter((x) => x.id !== p.id)
  write(K.index, [{ id: p.id, title: p.title, date: p.date, ...c, at: Date.now() }, ...idx].slice(0, 30))
}

// pictures: from the device's cache first, else from the account's bucket (and kept for the next time with no signal)
const imgKey = (pid: string, file: string) => `${location.origin}/roarlist-set-img/${pid}/${file}`
const urls = new Map<string, string>()
async function imageUrl(pid: string, file: string, fetchIt = true): Promise<string> {
  const k = imgKey(pid, file)
  if (urls.has(k)) return urls.get(k)!
  let blob: Blob | undefined
  try { const hit = await caches.open(IMG_CACHE).then((c) => c.match(k)); if (hit) blob = await hit.blob() } catch { /* no Cache Storage */ }
  if (!blob && fetchIt && sb) {
    const { data } = await sb.storage.from(BUCKET).download(`${read(K.uid, '')}/${pid}/${file}`).catch(() => ({ data: null }))
    if (data) { blob = data as Blob; try { await caches.open(IMG_CACHE).then((c) => c.put(k, new Response(data))) } catch { /* no room */ } }
  }
  if (!blob) return ''
  const u = URL.createObjectURL(blob)
  urls.set(k, u)
  return u
}

const Ic = ({ d, size = 22, w = 1.8 }: { d: string; size?: number; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const I = {
  check: 'M5 12.5l4.5 4.5L19 7',
  exit: 'M15 5l-7 7 7 7',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  unfull: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.1 3.9M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.8 0 3.3-.5 4.6-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  board: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  plan: 'M3 8.5h8v7H3zM11 9.5l9-4v13l-9-4M5.5 15.5l-1 4M8.5 15.5l1 4',
  script: 'M7 3h7l5 5v13H7zM14 3v5h5M10 12h6M10 15.5h6M10 19h3',
}

type View = 'list' | 'board' | 'plan' | 'script'
const VIEWS: { v: View; d: string; label: string }[] = [
  { v: 'list', d: I.list, label: 'List' }, { v: 'board', d: I.board, label: 'Storyboard' },
  { v: 'plan', d: I.plan, label: 'Plan' }, { v: 'script', d: I.script, label: 'Script' },
]
// which view was open last (it used to be only List or Storyboard, kept as 'rlset:board')
const firstView = (): View => { const v = read<string>('rlset:view', ''); return (VIEWS.some((x) => x.v === v) ? v : read('rlset:board', false) ? 'board' : 'list') as View }

// the views' switch: the chosen one under a glass lens that slides to it, sized to the button it sits on
function Seg({ view, onPick }: { view: View; onPick: (v: View) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const place = () => {
      const b = el.querySelector<HTMLElement>('button.on')
      if (b) { el.style.setProperty('--lx', `${b.offsetLeft}px`); el.style.setProperty('--lw', `${b.offsetWidth}px`) }
    }
    place()
    const ro = 'ResizeObserver' in window ? new ResizeObserver(place) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [view])
  return (
    <div ref={box} className="set-seg" role="group" aria-label="View">
      <i className="set-lens" aria-hidden="true" />
      {VIEWS.map((x) => (
        <button key={x.v} className={view === x.v ? 'on' : ''} aria-pressed={view === x.v} aria-label={x.label} onClick={() => onPick(x.v)}>
          <Ic d={x.d} size={20} /><span>{x.label}</span>
        </button>
      ))}
    </div>
  )
}

// a button that acts only when held (an accidental touch does nothing): leaving the list, changing list
function Hold({ onDone, label, d, ms = 650 }: { onDone: () => void; label: string; d: string; ms?: number }) {
  const [on, setOn] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => { clearTimeout(timer.current); setOn(false) }
  return (
    <button className={`set-btn hold${on ? ' holding' : ''}`} style={{ '--hold': `${ms}ms` } as React.CSSProperties} aria-label={`${label} (hold)`}
      onPointerDown={(e) => { e.preventDefault(); setOn(true); timer.current = setTimeout(() => { setOn(false); onDone() }, ms) }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>
      <Ic d={d} /><span>{label}</span><i className="hold-fill" />
    </button>
  )
}

function Pic({ pid, file, r }: { pid: string; file: string; r: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => { let live = true; imageUrl(pid, file).then((u) => { if (live) setSrc(u) }); return () => { live = false } }, [pid, file])
  return <div className="set-frame" style={{ aspectRatio: String(r) }}>{src ? <img src={src} alt="" draggable={false} /> : null}</div>
}

function ShotRow({ p, s, no, r, onTick, canTick }: { p: Project; s: Shot; no: string; r: number; onTick: () => void; canTick: boolean }) {
  const tags = [s.size, val(s.angle), val(s.move), s.lens, fmtDur(s.duration)].filter(Boolean)
  return (
    <div className={`set-shot${s.done ? ' done' : ''}`}>
      <b className="set-no">{no}</b>
      {s.image && <Pic pid={p.id} file={s.image} r={r} />}
      <div className="set-body">
        {s.description ? <p className="set-desc">{s.description}</p> : <p className="set-desc muted">No description</p>}
        {!!tags.length && <div className="set-tags">{tags.map((x, i) => <span key={i}>{x}</span>)}</div>}
        {s.cast && <p className="set-line"><em>Cast</em>{s.cast}</p>}
        {s.notes && <p className="set-line"><em>Notes</em>{s.notes}</p>}
      </div>
      <button className="set-tick" aria-pressed={s.done} aria-label={`Shot ${no} ${s.done ? 'done' : 'not done'}`} disabled={!canTick} onClick={onTick}>
        <span><Ic d={I.check} size={30} w={2.4} /></span>
      </button>
    </div>
  )
}

// the storyboard (Alex, 10 Dec 2026: "on set it should have the storyboard too"): the frames large, read only; the
// tick in the card's corner is the only target that changes anything
function ShotCard({ p, s, no, r, onTick, canTick }: { p: Project; s: Shot; no: string; r: number; onTick: () => void; canTick: boolean }) {
  const tags = [s.size, val(s.angle), val(s.move), s.lens, fmtDur(s.duration)].filter(Boolean)
  return (
    <div className={`set-card${s.done ? ' done' : ''}`}>
      <div className="set-card-pic">
        {s.image ? <Pic pid={p.id} file={s.image} r={r} /> : <div className="set-frame empty" style={{ aspectRatio: String(r) }} />}
        <b className="set-card-no">{no}</b>
        <button className="set-tick" aria-pressed={s.done} aria-label={`Shot ${no} ${s.done ? 'done' : 'not done'}`} disabled={!canTick} onClick={onTick}>
          <span><Ic d={I.check} size={30} w={2.4} /></span>
        </button>
      </div>
      <div className="set-card-body">
        {!!tags.length && <div className="set-tags">{tags.map((x, i) => <span key={i}>{x}</span>)}</div>}
        {s.description && <p className="set-desc">{s.description}</p>}
        {s.cast && <p className="set-line"><em>Cast</em>{s.cast}</p>}
      </div>
    </div>
  )
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return undefined
    let lock: any = null
    const get = () => { (navigator as any).wakeLock.request('screen').then((l: any) => { lock = l }).catch(() => {}) }
    const vis = () => { if (document.visibilityState === 'visible') get() }
    get()
    document.addEventListener('visibilitychange', vis)
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release?.().catch?.(() => {}) }
  }, [on])
}

function useFullscreen() {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  const can = !!document.documentElement.requestFullscreen && !matchMedia('(display-mode: fullscreen)').matches
  const toggle = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}) }
  return { full, can, toggle }
}

const backToApp = () => { location.href = new URL('../', location.href).href }

// the scene headings stick right under the top row, whatever its height (it wraps on an upright tablet)
function useTopHeight() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !('ResizeObserver' in window)) return undefined
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  })
  return ref
}

function OnSet({ id, onLists }: { id: string; onLists: () => void }) {
  const topRef = useTopHeight()
  const [p, setP] = useState<Project | null>(() => { const c = read<Project | null>(K.list(id), null); return c ? withQueue(c, read<Queue>(K.queue(id), {})) : null })
  const [status, setStatus] = useState<Status>('loading')
  const [hideDone, setHideDone] = useState(() => read('rlset:hide', false))
  const [view, setView] = useState<View>(firstView)
  const board = view === 'board'
  const [edit, setEdit] = useState(() => read(K.edit, true))
  const busy = useRef(false)
  const again = useRef(false)
  const known = useRef(false)
  const fs = useFullscreen()
  useWakeLock(true)

  // the newest copy from the server, with this device's waiting ticks put on it and sent up
  const sync = useCallback(async () => {
    if (busy.current) { again.current = true; return }
    busy.current = true
    try {
      if (navigator.onLine === false) throw new Error('no signal')
      // who this is and what they may do: asked again until one round has reached the server (with no signal the
      // member's row does not come back, which must not read as "view only")
      const first = !known.current
      if (first && !(await signedIn())) throw new Error('signed out')
      const { data: row, error } = await sb.from(TABLE).select('data').eq('id', id).maybeSingle()
      if (error) throw error
      if (first) { known.current = true; write(K.edit, canEdit()); setEdit(canEdit()) }
      if (!row) { setStatus('gone'); return }
      let fresh = clean(row.data, id)
      const q = read<Queue>(K.queue(id), {})
      const sent = { ...q }
      if (Object.keys(sent).length && canEdit()) {
        fresh = withQueue(fresh, sent)
        const data = { ...clean(fresh, id), updatedAt: Date.now() }
        const { error: e2 } = await sb.from(TABLE).update({ data }).eq('id', id)
        if (e2) throw e2
        fresh = { ...fresh, updatedAt: data.updatedAt }
        // only what went up leaves the queue: a tick made while this was on its way stays for the next round
        const now = read<Queue>(K.queue(id), {})
        for (const k of Object.keys(sent)) if (now[k] === sent[k]) delete now[k]
        write(K.queue(id), now)
      }
      keep(fresh)
      const left = read<Queue>(K.queue(id), {})
      setP(withQueue(fresh, left))
      setStatus(Object.keys(left).length ? 'waiting' : 'synced')
      // every picture of the list onto the device, for the moment there is no signal
      const files = imagesOf(fresh) // the frames, the floor plans and the recce photos
      files.forEach((f) => { imageUrl(id, f).catch(() => {}) })
    } catch (e) {
      known.current = false
      setStatus((e as Error)?.message === 'signed out' ? 'signedout' : Object.keys(read<Queue>(K.queue(id), {})).length ? 'waiting' : 'offline')
    } finally {
      busy.current = false
      if (again.current) { again.current = false; setTimeout(sync, 50) }
    }
  }, [id])

  useEffect(() => {
    sync()
    const online = () => sync()
    const vis = () => { if (document.visibilityState === 'visible') sync() }
    // others may tick or change the list too: a fresh look every 20 seconds while the screen is on
    const t = setInterval(() => { if (document.visibilityState === 'visible') sync() }, 20000)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(t); window.removeEventListener('online', online); document.removeEventListener('visibilitychange', vis) }
  }, [sync])
  useEffect(() => { write('rlset:hide', hideDone) }, [hideDone])
  useEffect(() => { write('rlset:view', view) }, [view])
  const load = useCallback((file: string) => imageUrl(id, file), [id])

  const tick = (shotId: string) => {
    if (!p || !edit) return
    const s = p.scenes.flatMap((sc) => sc.shots).find((x) => x.id === shotId)
    if (!s) return
    const done = !s.done
    const q = read<Queue>(K.queue(id), {})
    q[shotId] = done
    write(K.queue(id), q)
    const next = withQueue(p, { [shotId]: done })
    setP(next)
    keep(next)
    setStatus('waiting')
    try { navigator.vibrate?.(done ? 18 : [8, 40, 8]) } catch { /* no vibration */ }
    sync()
  }

  // a script paragraph's tick, the same way as a shot's: kept on the device, sent up with the next signal
  const tickPara = (paraId: string) => {
    if (!p || !edit) return
    const x = p.scenes.flatMap((sc) => sc.script || []).find((y) => y.id === paraId)
    if (!x) return
    const done = !x.done
    const q = read<Queue>(K.queue(id), {})
    q[`p:${paraId}`] = done
    write(K.queue(id), q)
    const next = withQueue(p, { [`p:${paraId}`]: done })
    setP(next)
    keep(next)
    setStatus('waiting')
    try { navigator.vibrate?.(done ? 18 : [8, 40, 8]) } catch { /* no vibration */ }
    sync()
  }

  const c = useMemo(() => (p ? count(p) : { shots: 0, done: 0 }), [p])
  if (!p) {
    return (
      <div className="set-empty">
        {status === 'loading' ? <div className="set-spin" /> : <>
          <h2>{status === 'gone' ? 'This shot list is no longer there' : 'This shot list is not on this tablet yet'}</h2>
          <p className="muted">{status === 'gone' ? 'It was deleted in RoarList.' : 'Open it once with a signal and it stays here for the set.'}</p>
          <button className="set-btn" onClick={onLists}><Ic d={I.list} /><span>Shot lists</span></button>
        </>}
      </div>
    )
  }
  const r = ratio(p.aspect)
  const order = shootingOrder(p)
  const label: Record<Status, string> = { loading: 'Checking…', synced: 'Up to date', offline: 'Offline · saved on this tablet', waiting: 'Offline · ticks wait for signal', gone: 'Deleted in RoarList', nolist: '', signedout: 'Signed out · sign in to RoarList' }
  const pct = c.shots ? Math.round((c.done / c.shots) * 100) : 0
  return (
    <div className="set-app">
      <header className="set-top" ref={topRef}>
        <Hold label="Exit" d={I.exit} onDone={backToApp} />
        <div className="set-title">
          <h1>{p.title || 'Untitled'}</h1>
          <div className="set-sub">{[fmtDate(p.date), p.client, p.director].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="set-progress" aria-label={`${c.done} of ${c.shots} shots done`}>
          <b>{c.done}<small>/{c.shots}</small></b>
          <span className="set-bar"><i style={{ width: `${pct}%` }} /></span>
        </div>
        <span className={`set-chip ${status}`}><i />{label[status]}</span>
        <Seg view={view} onPick={(v) => { if (view !== v) { setView(v); window.scrollTo({ top: 0 }) } }} />
        {view !== 'plan' && <button className={`set-btn icon${hideDone ? ' on' : ''}`} aria-label={hideDone ? 'Show done shots' : 'Hide done shots'} onClick={() => setHideDone((v) => !v)}>
          <Ic d={hideDone ? I.eyeOff : I.eye} /><span>{hideDone ? 'Show done' : 'Hide done'}</span>
        </button>}
        {fs.can && <button className="set-btn icon" aria-label={fs.full ? 'Leave full screen' : 'Full screen'} onClick={fs.toggle}><Ic d={fs.full ? I.unfull : I.full} /></button>}
      </header>
      {!edit && <div className="set-note">Signed out: open RoarList and sign in to tick.</div>}
      {p.notes && <div className="set-note">{p.notes}</div>}
      <main key={view} className={`set-list set-in is-${view}`}>
        {view === 'plan' && <PlanView p={p} scenes={order} load={load} />}
        {view === 'script' && <ScriptView p={p} scenes={order} r={r} hideDone={hideDone} edit={edit} load={load} onPara={tickPara} onShot={tick} />}
        {(view === 'list' || view === 'board') && order.map((sc) => {
          const shots = sc.shots.map((s, i) => ({ s, no: shotNo(sc.number, i) })).filter((x) => !hideDone || !x.s.done)
          const d = sc.shots.filter((s) => s.done).length
          if (hideDone && !shots.length) return null
          return (
            <section key={sc.id} className="set-scene">
              <h2 className="set-scene-head"><span className="set-scene-no">{sc.number}</span><span className="set-scene-h">{caps(sc.heading)}</span><span className="set-scene-c">{d}/{sc.shots.length}</span></h2>
              {board
                ? <div className="set-grid">{shots.map(({ s, no }) => <ShotCard key={s.id} p={p} s={s} no={no} r={r} canTick={edit} onTick={() => tick(s.id)} />)}</div>
                : shots.map(({ s, no }) => <ShotRow key={s.id} p={p} s={s} no={no} r={r} canTick={edit} onTick={() => tick(s.id)} />)}
            </section>
          )
        })}
        {(view === 'list' || view === 'board') && hideDone && c.shots > 0 && c.done === c.shots && <div className="set-wrap">Every shot is done. That's a wrap.</div>}
        <div className="set-foot">
          <Hold label="Other shot list" d={I.list} onDone={onLists} />
        </div>
      </main>
    </div>
  )
}

// no list chosen (the installed app opens here): the lists kept on this tablet, and with a signal every list
function Lists({ onOpen }: { onOpen: (id: string) => void }) {
  const [saved] = useState(() => read<Saved[]>(K.index, []))
  const [all, setAll] = useState<Saved[] | null>(null)
  const [off, setOff] = useState(false)
  useEffect(() => {
    (async () => {
      try {
        if (!(await signedIn())) throw new Error('signed out')
        const { data, error } = await sb.from(TABLE).select('id, data').order('updated_at', { ascending: false })
        if (error) throw error
        write(K.edit, canEdit())
        setAll((data || []).map((row: any) => { const p = clean(row.data, row.id); return { id: p.id, title: p.title, date: p.date, ...count(p), at: p.updatedAt } }))
      } catch { setOff(true) }
    })()
  }, [])
  const here = new Set(saved.map((x) => x.id))
  const rest = (all || []).filter((x) => !here.has(x.id))
  const row = (x: Saved, kept: boolean) => (
    <button key={x.id} className="set-pick" onClick={() => onOpen(x.id)}>
      <span className="grow"><b>{x.title || 'Untitled'}</b><small>{[fmtDate(x.date), `${x.done}/${x.shots} shots`].filter(Boolean).join(' · ')}</small></span>
      {kept && <span className="set-kept">On this tablet</span>}
    </button>
  )
  return (
    <div className="set-app">
      <header className="set-top">
        <Hold label="Exit" d={I.exit} onDone={backToApp} />
        <div className="set-title"><h1>On set</h1><div className="set-sub">Pick the shot list for today</div></div>
      </header>
      <main className="set-list set-picks">
        {!!saved.length && <h2 className="set-group">On this tablet</h2>}
        {saved.map((x) => row(x, true))}
        {all === null && !off && <div className="set-spin small" />}
        {!!rest.length && <h2 className="set-group">All shot lists</h2>}
        {rest.map((x) => row(x, false))}
        {off && !saved.length && <p className="muted set-msg">No signal, and no shot list kept on this tablet yet. Open one once with a signal.</p>}
        {off && !!saved.length && <p className="muted set-msg">Offline: only the lists kept on this tablet.</p>}
      </main>
    </div>
  )
}

function Root() {
  const [id, setId] = useState(() => new URLSearchParams(location.search).get('id') || '')
  const go = (next: string) => {
    const u = new URL(location.href)
    if (next) u.searchParams.set('id', next); else u.searchParams.delete('id')
    history.replaceState(null, '', u.href)
    setId(next)
    window.scrollTo(0, 0)
  }
  return id ? <OnSet key={id} id={id} onLists={() => go('')} /> : <Lists onOpen={go} />
}

// nothing on this page is meant to be held or selected; two fingers zoom (Alex, 10 Dec 2026), a double tap does not
document.addEventListener('contextmenu', (e) => { if (!(e.target as HTMLElement)?.closest?.('input,textarea')) e.preventDefault() })
document.addEventListener('dblclick', (e) => e.preventDefault())

// works with no signal after one visit: the worker keeps the page and its files, this visit's included
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('../set-sw.js', { scope: './' })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const files = performance.getEntriesByType('resource').map((x) => x.name).filter((u) => u.startsWith(location.origin))
      reg.active?.postMessage({ cache: [location.href.split('?')[0], ...files] })
    })
    .catch(() => {})
}

createRoot(document.getElementById('root')!).render(<Root />)
