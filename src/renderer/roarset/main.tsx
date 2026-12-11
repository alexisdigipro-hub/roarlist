// RoarSet (Alex, 11 Dec 2026: "RoarWriter and RoarList together, one app, one umbrella"): one bar on top, two
// spaces under it. Write is RoarWriter (its web version, in a frame, ?suite), Shots is RoarList (this site, ?suite).
// One account: RoarList's sign-in on this site is RoarSet's; RoarWriter gets that session handed over (and every
// renewal), never its own. Shots from script turns the script open in Write into a shot list, or brings it up to date.
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import '@fontsource/jost/300.css'
import '@fontsource/jost/700.css'
import '../styles.css'
import '../roarme.css'
import '../motion.css'
import './roarset.css'
import { apply } from '../settings'
import { Lens } from '../ui'
import { sb } from '../cloud'

type Space = 'write' | 'shots'
const WRITER = (() => {
  // a local RoarWriter for trying things (?writer=http://localhost:5501/), only on this computer
  const w = new URLSearchParams(location.search).get('writer')
  if (w && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(w) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return w
  return 'https://alexisdigipro-hub.github.io/roarwriter/'
})()
const WRITER_ORIGIN = new URL(WRITER).origin
const SPACE = 'roarset-space'

const ICON = {
  write: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  shots: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M8 5v5M13 5v5M18 5v5"/>',
  make: '<path d="M5 12h11"/><path d="M12 6l6 6-6 6"/>',
  script: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  set: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M10 18h4"/>',
}
const Ico = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: d }} />

function RoarSet() {
  const [space, setSpace] = useState<Space>(() => (localStorage.getItem(SPACE) as Space) || 'write')
  const [signed, setSigned] = useState<boolean | null>(null)
  const [script, setScript] = useState<{ id: string; title: string } | null>(null) // open in Write
  const [list, setList] = useState<{ id: string; title: string; writer: string | null } | null>(null) // open in Shots
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const writer = useRef<HTMLIFrameElement>(null)
  const shots = useRef<HTMLIFrameElement>(null)
  const pending = useRef<((s: any) => void) | null>(null)

  const say = useCallback((t: string) => { setNote(t); setTimeout(() => setNote((n) => (n === t ? '' : n)), 4200) }, [])
  const go = useCallback((s: Space) => { setSpace(s); localStorage.setItem(SPACE, s) }, [])
  const toWriter = (msg: object) => writer.current?.contentWindow?.postMessage({ rs: 1, ...msg }, WRITER_ORIGIN)
  const toShots = (msg: object) => shots.current?.contentWindow?.postMessage({ rs: 1, ...msg }, location.origin)

  // the session RoarWriter works with: the one this site is signed in with, renewed here when it runs out
  const handSession = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    const s = data.session
    toWriter({ type: 'session', session: s ? { access_token: s.access_token, expires_at: s.expires_at, user: s.user } : null })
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
        if (d.type === 'at') setList(d.id ? { id: d.id, title: d.title || '', writer: d.writer || null } : null)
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
    if (!s) { setBusy(false); return say('Open a script in Write first.') }
    if (!s.els.some((e: any) => e.t === 'scene' || e.t === 'page')) { setBusy(false); return say('The script has no scene headings yet.') }
    toShots({ type: 'from-script', script: s })
  }
  const openScript = () => { if (!list?.writer) return; toWriter({ type: 'open', id: list.writer }); go('write') }

  const writeOn = signed !== false
  const shown: Space = writeOn ? space : 'shots'
  return (
    <div className={`rs rs-${shown}`}>
      <header className="rs-bar">
        <div className="brand rs-brand"><b>ROAR</b><i>SET</i></div>
        <Lens className="seg rs-spaces" dep={shown}>
          <button className={shown === 'write' ? 'on' : ''} disabled={!writeOn} onClick={() => go('write')} aria-label="Write"><Ico d={ICON.write} /><span>Write</span></button>
          <button className={shown === 'shots' ? 'on' : ''} onClick={() => go('shots')} aria-label="Shots"><Ico d={ICON.shots} /><span>Shots</span></button>
        </Lens>
        <div className="rs-acts">
          {shown === 'write' && script && (
            <button className={`pill primary rs-act${busy ? ' busy' : ''}`} onClick={fromScript} title="Make the shot list of this script, or bring it up to date">
              <Ico d={ICON.make} /><span>Shots from script</span>
            </button>
          )}
          {shown === 'shots' && list?.writer && (
            <button className="pill rs-act" onClick={openScript} title="Open the script this list was made from"><Ico d={ICON.script} /><span>Open script</span></button>
          )}
          {signed && (
            <a className="pill rs-act rs-round" href={'../set/' + (list ? `?id=${list.id}` : '')} target="_blank" rel="noopener" title="On set: the list full screen on a tablet, offline"><Ico d={ICON.set} /><span>On set</span></a>
          )}
        </div>
      </header>
      <main className="rs-stage">
        {writeOn && <iframe ref={writer} className={`rs-frame${shown === 'write' ? ' on' : ''}`} src={WRITER + '?suite=1'} title="Write" allow="clipboard-read; clipboard-write; microphone" />}
        <iframe ref={shots} className={`rs-frame${shown === 'shots' ? ' on' : ''}`} src={'../index.html?suite=1'} title="Shots" allow="clipboard-read; clipboard-write" />
      </main>
      <div className={`rs-note${note ? ' on' : ''}`} role="status">{note}</div>
    </div>
  )
}

apply()
createRoot(document.getElementById('root')!).render(<RoarSet />)
