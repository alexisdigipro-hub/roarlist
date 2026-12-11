// RoarSet, the studio (Alex, 12 Dec 2026: "it should become one, like a studio, with the tools of filmmaking in it").
// One island on top, like the iPhone's: closed it shows the tool you are in and how it stands (shots ticked, frames
// drawn, lights on the plans); tapped it opens with a spring into every tool, the project and Studio home; swiped left
// or right it goes to the next tool. The tools: Script (RoarWriter's web version, in a frame, ?suite), Shot list,
// Storyboard and Light plan (RoarList, this site, ?suite, its three views), Arduino (Web Serial, arduino.tsx).
// One account: RoarList's sign-in on this site is RoarSet's; RoarWriter gets that session handed over (and every
// renewal), never its own. Shots from script turns the script open in Script into a shot list, or brings it up to date.
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@fontsource/jost/300.css'
import '@fontsource/jost/700.css'
import '../styles.css'
import '../roarme.css'
import '../motion.css'
import './roarset.css'
import { apply } from '../settings'
import { sb } from '../cloud'
import { Arduino, serialOk, type Link } from './arduino'

type Tool = 'script' | 'shots' | 'board' | 'light' | 'arduino'
type Where = Tool | 'home'
const WRITER = (() => {
  // a local RoarWriter for trying things (?writer=http://localhost:5501/), only on this computer
  const w = new URLSearchParams(location.search).get('writer')
  if (w && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(w) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return w
  return 'https://alexisdigipro-hub.github.io/roarwriter/'
})()
const WRITER_ORIGIN = new URL(WRITER).origin
const WHERE = 'roarset-tool'
const VIEW: Partial<Record<Tool, 'list' | 'board' | 'plan'>> = { shots: 'list', board: 'board', light: 'plan' }

const D = {
  script: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  shots: 'M9 6h11M9 12h11M9 18h11M4.5 6h.5M4.5 12h.5M4.5 18h.5',
  board: 'M3 5h8v6H3zM13 5h8v6h-8zM3 13h8v6H3zM13 13h8v6h-8z',
  light: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
  arduino: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  home: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  more: 'M12 5v14M5 12h14',
  make: 'M5 12h11M12 6l6 6-6 6',
  set: 'M6 3h12v18H6zM10 18h4',
  close: 'M6 6l12 12M18 6L6 18',
}
const Ico = ({ d, s = 17 }: { d: string; s?: number }) => <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const TOOLS: { id: Tool; name: string; about: string }[] = [
  { id: 'script', name: 'Script', about: 'The screenplay, written the way Final Draft does it.' },
  { id: 'shots', name: 'Shot list', about: 'Scenes and shots, made from the script in one tap.' },
  { id: 'board', name: 'Storyboard', about: 'A picture for every shot, in the order you shoot.' },
  { id: 'light', name: 'Light plan', about: 'The floor plan with cameras, lights and actors per scene.' },
  { id: 'arduino', name: 'Arduino', about: 'A board on USB, talking to the studio: read it, send it lines.' },
]
type At = { id: string; title: string; writer: string | null; date: string; shots: number; done: number; frames: number; lights: number; plans: number }
const firstWhere = (): Where => {
  const v = localStorage.getItem(WHERE)
  if (v && (v === 'home' || TOOLS.some((t) => t.id === v))) return v as Where
  // RoarSet before the studio kept 'write' or 'shots'; a first visit opens on Studio home
  const old = localStorage.getItem('roarset-space')
  return old === 'write' ? 'script' : old === 'shots' ? 'shots' : 'home'
}
const day = (d: string) => { if (!d) return ''; const x = new Date(d + 'T12:00'); return isNaN(+x) ? '' : x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) }

function RoarSet() {
  const [where, setWhere] = useState<Where>(firstWhere)
  const [open, setOpen] = useState(false)
  const [signed, setSigned] = useState<boolean | null>(null)
  const [script, setScript] = useState<{ id: string; title: string } | null>(null) // open in Script
  const [list, setList] = useState<At | null>(null) // open in the shot list
  const [ard, setArd] = useState<Link>('none')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [nudge, setNudge] = useState(0)
  const writer = useRef<HTMLIFrameElement>(null)
  const shots = useRef<HTMLIFrameElement>(null)
  const pending = useRef<((s: any) => void) | null>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(46)
  // the frames' addresses are set once: a new address would reload them
  const [shotsSrc] = useState(() => '../index.html?suite=1&view=' + (VIEW[firstWhere() as Tool] || 'list'))

  const writeOn = signed !== false
  const tool: Where = where === 'script' && !writeOn ? 'shots' : where
  const usesList = !!VIEW[tool as Tool]

  const say = useCallback((t: string) => { setNote(t); setTimeout(() => setNote((n) => (n === t ? '' : n)), 4200) }, [])
  const toWriter = (msg: object) => writer.current?.contentWindow?.postMessage({ rs: 1, ...msg }, WRITER_ORIGIN)
  const toShots = (msg: object) => shots.current?.contentWindow?.postMessage({ rs: 1, ...msg }, location.origin)
  const go = useCallback((w: Where) => {
    setOpen(false)
    setWhere(w)
    localStorage.setItem(WHERE, w)
    const v = VIEW[w as Tool]
    if (v) shots.current?.contentWindow?.postMessage({ rs: 1, type: 'view', view: v }, location.origin)
  }, [])

  // the island's height follows what is in it, so it grows and shrinks with a spring, never a jump
  // (watched while it opens too: the tiles wrap differently as it widens)
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const fit = () => setH(Math.ceil(el.scrollHeight) || 46)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [open])

  const handSession = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    const s = data.session
    writer.current?.contentWindow?.postMessage({ rs: 1, type: 'session', session: s ? { access_token: s.access_token, expires_at: s.expires_at, user: s.user } : null }, WRITER_ORIGIN)
  }, [])

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSigned(!!data.session))
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      setSigned(!!s)
      if (['SIGNED_IN', 'SIGNED_OUT', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) setTimeout(handSession, 0)
    })
    return () => data.subscription.unsubscribe()
  }, [handSession])

  useEffect(() => {
    const on = (e: MessageEvent) => {
      const d = e.data
      if (!d || d.rs !== 1) return
      if (e.origin === WRITER_ORIGIN && e.source === writer.current?.contentWindow) {
        if (d.type === 'hello' || d.type === 'need-session') handSession()
        if (d.type === 'signout') sb.auth.signOut()
        if (d.type === 'at') setScript(d.id ? { id: d.id, title: d.title || '' } : null)
        if (d.type === 'script') { pending.current?.(d.script); pending.current = null }
      }
      if (e.origin === location.origin && e.source === shots.current?.contentWindow) {
        if (d.type === 'ready') { const v = VIEW[(localStorage.getItem(WHERE) || '') as Tool]; if (v) toShots({ type: 'view', view: v }) }
        if (d.type === 'at') setList(d.id ? { id: d.id, title: d.title || '', writer: d.writer || null, date: d.date || '', shots: d.shots | 0, done: d.done | 0, frames: d.frames | 0, lights: d.lights | 0, plans: d.plans | 0 } : null)
        if (d.type === 'built') {
          setBusy(false)
          if (d.error) return say('The shot list could not be made now. Try again in a moment.')
          go('shots')
          const n = `${d.scenes} ${d.scenes === 1 ? 'scene' : 'scenes'}`
          say(d.fresh ? `Shot list made · ${n}` : `Shot list brought up to date · ${n}`)
        }
      }
    }
    addEventListener('message', on)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('keydown', key)
    return () => { removeEventListener('message', on); removeEventListener('keydown', key) }
  }, [handSession, go, say])

  // Shots from script: the script as it is on the screen now (what was just typed too)
  const fromScript = async () => {
    if (busy) return
    setBusy(true)
    const s = await new Promise<any>((done) => { pending.current = done; toWriter({ type: 'get-script' }); setTimeout(() => { if (pending.current === done) { pending.current = null; done(null) } }, 5000) })
    if (!s) { setBusy(false); return say('Open a script in Script first.') }
    if (!s.els.some((e: any) => e.t === 'scene' || e.t === 'page')) { setBusy(false); return say('The script has no scene headings yet.') }
    toShots({ type: 'from-script', script: s })
  }
  const openScript = () => { if (!list?.writer) return; toWriter({ type: 'open', id: list.writer }); go('script') }

  // what each tool says on the island and on its card, live
  const live = (t: Tool): { text: string; part?: number } => {
    if (t === 'script') return { text: !writeOn ? 'Sign in first' : script?.title || 'No script open' }
    if (t === 'arduino') return { text: !serialOk ? 'Chrome on a computer' : ard === 'open' ? 'Connected' : 'Not connected', part: ard === 'open' ? 1 : undefined }
    if (!list) return { text: 'No list open' }
    if (t === 'shots') return { text: `${list.done}/${list.shots} shots`, part: list.shots ? list.done / list.shots : 0 }
    if (t === 'board') return { text: `${list.frames}/${list.shots} frames`, part: list.shots ? list.frames / list.shots : 0 }
    return { text: `${list.lights} ${list.lights === 1 ? 'light' : 'lights'} · ${list.plans} ${list.plans === 1 ? 'plan' : 'plans'}` }
  }
  const cur = tool === 'home' ? null : TOOLS.find((t) => t.id === tool)!
  const curLive = cur ? live(cur.id) : { text: `${TOOLS.length} tools` }
  const project = tool === 'script' ? script?.title || '' : list?.title || script?.title || ''

  // a swipe on the closed island: to the next tool or the one before; a tap opens it
  const swipe = useRef<{ x: number; id: number; moved: boolean } | null>(null)
  const down = (e: React.PointerEvent) => { if (!open) swipe.current = { x: e.clientX, id: e.pointerId, moved: false } }
  const move = (e: React.PointerEvent) => {
    const s = swipe.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    if (Math.abs(dx) > 6) s.moved = true
    setNudge(Math.max(-28, Math.min(28, dx * 0.35)))
  }
  const up = (e: React.PointerEvent) => {
    const s = swipe.current
    swipe.current = null
    setNudge(0)
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    if (Math.abs(dx) > 44) {
      const ids = TOOLS.map((t) => t.id).filter((t) => t !== 'script' || writeOn)
      const i = ids.indexOf(tool as Tool)
      go(ids[(i + (dx < 0 ? 1 : -1) + ids.length) % ids.length])
    } else if (!s.moved) setOpen(true)
  }

  const ring = (part?: number) => part === undefined ? null : (
    <svg className="rs-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="14" />
      <circle className="on" cx="18" cy="18" r="14" style={{ strokeDasharray: `${Math.max(0, Math.min(1, part)) * 88} 88` }} />
    </svg>
  )

  return (
    <div className={`rs rs-${tool}${open ? ' rs-open' : ''}`}>
      <header className="rs-bar">
        <button className="brand rs-brand" onClick={() => go('home')} title="Studio home" aria-label="Studio home"><b>ROAR</b><i>SET</i><span className="rs-brand-ico"><Ico d={D.home} s={17} /></span></button>
        <div className="rs-acts">
          {tool === 'script' && script && (
            <button className={`pill primary rs-act${busy ? ' busy' : ''}`} onClick={fromScript} title="Make the shot list of this script, or bring it up to date">
              <Ico d={D.make} /><span>Shots from script</span>
            </button>
          )}
          {usesList && list?.writer && (
            <button className="pill rs-act" onClick={openScript} title="Open the script this list was made from"><Ico d={D.script} /><span>Open script</span></button>
          )}
          {signed && (
            <a className="pill rs-act" href={'../set/' + (list ? `?id=${list.id}` : '')} target="_blank" rel="noopener" title="On set: the list full screen on a tablet, offline"><Ico d={D.set} /><span>On set</span></a>
          )}
        </div>
      </header>

      {/* the island */}
      <div className="rs-shade" onClick={() => setOpen(false)} />
      <div className="rs-island" style={{ height: h, translate: nudge ? `${nudge}px 0` : undefined }} role={open ? 'dialog' : undefined} aria-label={open ? 'Studio' : undefined}>
        <div ref={inner}>
          {!open ? (
            <button key="closed" className="rs-isl-closed" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { swipe.current = null; setNudge(0) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true) } }} aria-label="Open the studio: every tool" aria-expanded="false">
              <span className="rs-isl-dot" key={tool}><Ico d={cur ? D[cur.id] : D.home} s={16} /></span>
              <b>{cur ? cur.name : 'Studio'}</b>
              {project && <span className="rs-isl-proj">{project}</span>}
              <span className="rs-isl-live" key={curLive.text}>{curLive.text}</span>
              {ring(curLive.part)}
            </button>
          ) : (
            <div key="open" className="rs-isl-open">
              <div className="rs-isl-head">
                <div className="rs-isl-title">
                  <b>{project || 'No project open'}</b>
                  <span className="muted">{[list?.date && `Shoot day ${day(list.date)}`, list && `${list.done}/${list.shots} shots`].filter(Boolean).join(' · ') || 'Open a script or a shot list to start'}</span>
                </div>
                <button className="rs-round" onClick={() => go('home')} title="Studio home" aria-label="Studio home"><Ico d={D.home} s={16} /></button>
                <button className="rs-round" onClick={() => setOpen(false)} aria-label="Close"><Ico d={D.close} s={15} /></button>
              </div>
              <div className="rs-tiles">
                {TOOLS.map((t, i) => {
                  const l = live(t.id)
                  const off = t.id === 'script' && !writeOn
                  return (
                    <button key={t.id} className={`rs-tile${tool === t.id ? ' on' : ''}`} style={{ animationDelay: `${40 + i * 28}ms` }} disabled={off} onClick={() => go(t.id)}>
                      <Ico d={D[t.id]} s={24} /><b>{t.name}</b><small>{l.text}</small>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <main className="rs-stage">
        <section className={`rs-pane rs-home${tool === 'home' ? ' on' : ''}`} aria-hidden={tool !== 'home'}>
          <div className="rs-home-in">
            <p className="rs-kicker">STUDIO</p>
            <h1>What are we making today?</h1>
            <p className="muted">Every tool of the shoot in one place. Tap the island on top any time to jump between them, or swipe it.</p>
            <div className="rs-cards">
              {TOOLS.map((t, i) => (
                <button key={t.id} className="rs-card" style={{ animationDelay: `${80 + i * 50}ms` }} disabled={t.id === 'script' && !writeOn} onClick={() => go(t.id)}>
                  <span className="rs-card-ico"><Ico d={D[t.id]} s={26} /></span>
                  <b>{t.name}</b>
                  <span className="muted">{t.about}</span>
                  <small>{live(t.id).text}</small>
                </button>
              ))}
              <div className="rs-card rs-card-soon" style={{ animationDelay: `${80 + TOOLS.length * 50}ms` }}>
                <span className="rs-card-ico"><Ico d={D.more} s={26} /></span>
                <b>More soon</b>
                <span className="muted">Room for the next tools of the shoot.</span>
              </div>
            </div>
          </div>
        </section>
        {writeOn && <iframe ref={writer} className={`rs-pane${tool === 'script' ? ' on' : ''}`} src={WRITER + '?suite=1'} title="Script" allow="clipboard-read; clipboard-write; microphone" />}
        <iframe ref={shots} className={`rs-pane${usesList ? ' on' : ''}`} src={shotsSrc} title="Shot list" allow="clipboard-read; clipboard-write" />
        <section className={`rs-pane rs-ard-pane${tool === 'arduino' ? ' on' : ''}`} aria-hidden={tool !== 'arduino'}>
          <Arduino onLink={setArd} />
        </section>
      </main>
      <div className={`rs-note${note ? ' on' : ''}`} role="status">{note}</div>
    </div>
  )
}

apply()
createRoot(document.getElementById('root')!).render(<RoarSet />)
