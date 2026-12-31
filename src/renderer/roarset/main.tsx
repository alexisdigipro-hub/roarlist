// RoarSet, the studio (Alex, 12 Dec 2026: "it should become one, like a studio, with the tools of filmmaking in it";
// then "a glass menu on top with all the tabs, and when you change them the pages slide right or left, and every page
// opens on a home with the projects"). One glass bar: the tabs in the middle with the sliding glass lens; a tab further
// right slides its page in from the right, one further left from the left. The tools: Script (RoarWriter's web
// version, in a frame, ?suite, its own home with every script), Shot list, Storyboard and Light plan (RoarList, this
// site, ?suite, its three views, one projects home of cards), Ordino (Roardino App, /roardino/?embed=1&suite=1, its own
// list of ordinos; Alex 12 Dec: "Roardino App I meant, where we make the ordinos", the tab that first said Arduino). Projects, on the left
// of the bar, goes back to the tab's projects home.
// One account: RoarList's sign-in on this site is RoarSet's; RoarWriter gets that session handed over (and every
// renewal), never its own. Shots from script turns the script open in Script into a shot list, or brings it up to date.
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import '@fontsource/jost/300.css'
import '@fontsource/jost/700.css'
import '../styles.css'
import '../roarme.css'
import '../motion.css'
import './roarset.css'
import { apply } from '../settings'
import { sb } from '../cloud'
import { Lens } from '../ui'

type Tool = 'script' | 'shots' | 'board' | 'light' | 'ordino'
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
  ordino: 'M6 3h9l3 3v15H6zM9 10h6M9 13.5h6M9 17h4M15 3v3h3',
  projects: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  make: 'M5 12h11M12 6l6 6-6 6',
  set: 'M6 3h12v18H6zM10 18h4',
}
const Ico = ({ d, s = 17 }: { d: string; s?: number }) => <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const TOOLS: { id: Tool; name: string }[] = [
  { id: 'script', name: 'Script' }, { id: 'shots', name: 'Shot list' }, { id: 'board', name: 'Storyboard' },
  { id: 'light', name: 'Light plan' }, { id: 'ordino', name: 'Ordino' },
]
const idx = (t: Tool) => TOOLS.findIndex((x) => x.id === t)
const firstTool = (): Tool => {
  const v = localStorage.getItem(WHERE)
  if (v && TOOLS.some((t) => t.id === v)) return v as Tool
  // RoarSet before the studio kept 'write' or 'shots'
  return localStorage.getItem('roarset-space') === 'shots' ? 'shots' : 'script'
}
function RoarSet() {
  const [tool, setTool] = useState<Tool>(firstTool)
  const [signed, setSigned] = useState<boolean | null>(null)
  const [script, setScript] = useState<{ id: string; title: string } | null>(null) // open in Script
  const [list, setList] = useState<{ id: string | null; writer: string | null; home: boolean } | null>(null) // in the shot list's frame
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const writer = useRef<HTMLIFrameElement>(null)
  const shots = useRef<HTMLIFrameElement>(null)
  const ordino = useRef<HTMLIFrameElement>(null)
  const [ordinoAt, setOrdinoAt] = useState<string | null>(null) // the ordino open in Ordino
  const pending = useRef<((s: any) => void) | null>(null)
  // the frames' addresses are set once: a new address would reload them
  const [shotsSrc] = useState(() => '../index.html?suite=1&view=' + (VIEW[firstTool()] || 'list'))

  const writeOn = signed !== false
  const shown: Tool = (tool === 'script' && !writeOn) || (tool === 'ordino' && !signed) ? 'shots' : tool
  const usesList = !!VIEW[shown]

  const say = useCallback((t: string) => { setNote(t); setTimeout(() => setNote((n) => (n === t ? '' : n)), 4200) }, [])
  const toWriter = (msg: object) => writer.current?.contentWindow?.postMessage({ rs: 1, ...msg }, WRITER_ORIGIN)
  const toShots = (msg: object) => shots.current?.contentWindow?.postMessage({ rs: 1, ...msg }, location.origin)
  const go = useCallback((t: Tool) => {
    setTool((was) => {
      const v = VIEW[t]
      if (v && t !== was) shots.current?.contentWindow?.postMessage({ rs: 1, type: 'view', view: v, dir: idx(t) > idx(was) ? 1 : -1 }, location.origin)
      return t
    })
    localStorage.setItem(WHERE, t)
  }, [])

  const handSession = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    const s = data.session
    writer.current?.contentWindow?.postMessage({ rs: 1, type: 'session', session: s ? { access_token: s.access_token, expires_at: s.expires_at, user: s.user } : null }, WRITER_ORIGIN)
    // Roardino App takes the same account's short-lived token (its embed mode), renewed here
    if (s) ordino.current?.contentWindow?.postMessage({ type: 'roardino:session', access_token: s.access_token }, location.origin)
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
      if (!d) return
      if (d.rs === 1 && e.origin === WRITER_ORIGIN && e.source === writer.current?.contentWindow) {
        if (d.type === 'hello' || d.type === 'need-session') handSession()
        if (d.type === 'signout') sb.auth.signOut()
        if (d.type === 'at') setScript(d.id ? { id: d.id, title: d.title || '' } : null)
        if (d.type === 'script') { pending.current?.(d.script); pending.current = null }
      }
      if (e.origin === location.origin && e.source === ordino.current?.contentWindow) {
        if (d.type === 'roardino:ready') handSession()
        if (d.type === 'roardino:at') setOrdinoAt(d.id || null)
        return
      }
      if (d.rs !== 1) return
      if (e.origin === location.origin && e.source === shots.current?.contentWindow) {
        if (d.type === 'at') setList({ id: d.id || null, writer: d.writer || null, home: !!d.home })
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
    return () => removeEventListener('message', on)
  }, [handSession, go, say])

  // Shots from script: the script as it is on the screen now (what was just typed too)
  const fromScript = async () => {
    if (busy) return
    setBusy(true)
    const s = await new Promise<any>((done) => { pending.current = done; toWriter({ type: 'get-script' }); setTimeout(() => { if (pending.current === done) { pending.current = null; done(null) } }, 5000) })
    if (!s) { setBusy(false); return say('Open a script first.') }
    if (!s.els.some((e: any) => e.t === 'scene' || e.t === 'page')) { setBusy(false); return say('The script has no scene headings yet.') }
    toShots({ type: 'from-script', script: s })
  }
  const openScript = () => { if (!list?.writer) return; toWriter({ type: 'open', id: list.writer }); go('script') }
  const inProject = shown === 'script' ? !!script : usesList ? !!list && !list.home && !!list.id : !!ordinoAt
  const toProjects = () => (shown === 'script' ? toWriter({ type: 'home' }) : usesList ? toShots({ type: 'home' }) : ordino.current?.contentWindow?.postMessage({ type: 'roardino:home' }, location.origin))

  // where each page stands: the one shown, the ones left of it out to the left, the rest out to the right
  const pos = (i: number) => (i === idx(shown) ? 'on' : i < idx(shown) ? 'left' : 'right')
  const listPos = usesList ? 'on' : idx(shown) < idx('shots') ? 'right' : 'left'

  return (
    <div className="rs">
      <header className="rs-bar">
        <div className="rs-left">
          <div className="brand rs-brand"><b>ROAR</b><i>SET</i></div>
          {inProject && (
            <button className="pill rs-act rs-projects" onClick={toProjects} title="Back to every project"><Ico d={D.projects} /><span>Projects</span></button>
          )}
        </div>
        <Lens className="seg rs-tabs" dep={shown}>
          {TOOLS.map((t) => (
            <button key={t.id} className={shown === t.id ? 'on' : ''} disabled={(t.id === 'script' && !writeOn) || (t.id === 'ordino' && !signed)} onClick={() => shown !== t.id && go(t.id)} aria-label={t.name} title={t.name}>
              <Ico d={D[t.id]} /><span>{t.name}</span>
            </button>
          ))}
        </Lens>
        <div className="rs-acts">
          {shown === 'script' && script && (
            <button className={`pill primary rs-act${busy ? ' busy' : ''}`} onClick={fromScript} title="Make the shot list of this script, or bring it up to date">
              <Ico d={D.make} /><span>Shots from script</span>
            </button>
          )}
          {usesList && inProject && list?.writer && (
            <button className="pill rs-act" onClick={openScript} title="Open the script this list was made from"><Ico d={D.script} /><span>Open script</span></button>
          )}
          {signed && (
            <a className="pill rs-act" href={'../set/' + (list?.id ? `?id=${list.id}` : '')} target="_blank" rel="noopener" title="On set: the list full screen on a tablet, offline"><Ico d={D.set} /><span>On set</span></a>
          )}
        </div>
      </header>

      <main className="rs-stage">
        {writeOn && <iframe ref={writer} className="rs-pane" data-pos={pos(0)} src={WRITER + '?suite=1'} title="Script" allow="clipboard-read; clipboard-write; microphone" />}
        <iframe ref={shots} className="rs-pane" data-pos={listPos} src={shotsSrc} title="Shot list" allow="clipboard-read; clipboard-write" />
        {signed && <iframe ref={ordino} className="rs-pane" data-pos={pos(4)} src="../../roarsheet/?embed=1&suite=1" title="Ordino" allow="clipboard-read; clipboard-write" />}
      </main>
      <div className={`rs-note${note ? ' on' : ''}`} role="status">{note}</div>
    </div>
  )
}

apply()
createRoot(document.getElementById('root')!).render(<RoarSet />)
