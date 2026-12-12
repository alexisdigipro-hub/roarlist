// Arduino in the studio (Alex, 12 Dec 2026: "put the Arduino in there too"). A board plugged in by USB talks to the
// page straight through Web Serial (Chrome or Edge on a computer): pick it, choose the speed, read what it says line by
// line, send it a line, keep the lines you send often as one-tap buttons. Nothing leaves the computer.
import { useEffect, useRef, useState } from 'react'

type Line = { id: number; dir: 'in' | 'out' | 'sys'; text: string; at: string }
export type Link = 'none' | 'open' | 'busy'
const BAUDS = [9600, 57600, 115200]
const SAVED = 'roarset-arduino-saved'
const BAUD = 'roarset-arduino-baud'
const nav = navigator as any
export const serialOk = typeof nav !== 'undefined' && 'serial' in nav
const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function Arduino({ onLink }: { onLink: (l: Link) => void }) {
  const [link, setLink] = useState<Link>('none')
  const [baud, setBaud] = useState<number>(() => Number(localStorage.getItem(BAUD)) || 9600)
  const [lines, setLines] = useState<Line[]>([])
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(SAVED) || '[]') } catch { return [] } })
  const port = useRef<any>(null)
  const reader = useRef<any>(null)
  const n = useRef(0)
  const log = useRef<HTMLDivElement>(null)

  const add = (dir: Line['dir'], t: string) => setLines((ls) => [...ls.slice(-400), { id: ++n.current, dir, text: t, at: clock() }])
  const state = (l: Link) => { setLink(l); onLink(l) }
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' }) }, [lines])
  useEffect(() => { localStorage.setItem(SAVED, JSON.stringify(saved)) }, [saved])
  useEffect(() => () => { close() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const listen = async () => {
    const dec = new TextDecoder()
    let rest = ''
    while (port.current?.readable) {
      reader.current = port.current.readable.getReader()
      try {
        for (;;) {
          const { value, done } = await reader.current.read()
          if (done) break
          rest += dec.decode(value, { stream: true })
          const parts = rest.split(/\r?\n/)
          rest = parts.pop() || ''
          for (const p of parts) if (p.trim()) add('in', p)
        }
      } catch { /* unplugged */ } finally { reader.current?.releaseLock(); reader.current = null }
      if (!port.current) break
    }
  }

  const connect = async () => {
    if (!serialOk || link !== 'none') return
    try {
      state('busy')
      const p = await nav.serial.requestPort()
      await p.open({ baudRate: baud })
      port.current = p
      state('open')
      add('sys', `Connected at ${baud} baud`)
      p.addEventListener?.('disconnect', () => { port.current = null; state('none'); add('sys', 'The board was unplugged') })
      listen()
    } catch (e) {
      state('none')
      if ((e as Error)?.name !== 'NotFoundError') add('sys', `Could not connect: ${(e as Error)?.message || e}`)
    }
  }
  const close = async () => {
    const p = port.current
    port.current = null
    try { await reader.current?.cancel() } catch { /* gone */ }
    try { await p?.close() } catch { /* gone */ }
    if (p) { add('sys', 'Disconnected'); state('none') }
  }
  const send = async (t: string) => {
    const line = t.trim()
    if (!line || !port.current?.writable) return
    const w = port.current.writable.getWriter()
    try { await w.write(new TextEncoder().encode(line + '\n')); add('out', line) } finally { w.releaseLock() }
  }
  const pickBaud = (b: number) => { setBaud(b); localStorage.setItem(BAUD, String(b)) }

  if (!serialOk) {
    return (
      <div className="ard ard-none">
        <div className="ard-chip"><Chip /></div>
        <h2>Arduino needs Chrome or Edge on a computer</h2>
        <p className="muted">The board talks to the studio over USB, and only Chrome and Edge on a Mac or a PC let a page do that. Open RoarSet there and plug the board in.</p>
      </div>
    )
  }
  return (
    <div className="ard">
      <div className="ard-top">
        <div className={`ard-state ${link}`}><i />{link === 'open' ? 'Connected' : link === 'busy' ? 'Connecting…' : 'Not connected'}</div>
        <div className="ard-bauds" role="radiogroup" aria-label="Speed">
          {BAUDS.map((b) => <button key={b} role="radio" aria-checked={baud === b} className={baud === b ? 'on' : ''} disabled={link === 'open'} onClick={() => pickBaud(b)}>{b}</button>)}
        </div>
        <span className="grow" />
        {lines.length > 0 && <button className="pill" onClick={() => setLines([])}>Clear</button>}
        {link === 'open'
          ? <button className="pill" onClick={close}>Disconnect</button>
          : <button className="pill primary" onClick={connect} disabled={link === 'busy'}><Plug />Connect a board</button>}
      </div>
      <div className="ard-log" ref={log} aria-live="polite">
        {!lines.length && (
          <div className="ard-empty">
            <div className="ard-chip"><Chip /></div>
            <b>{link === 'open' ? 'Listening' : 'Plug the board in by USB and connect it'}</b>
            <span className="muted">{link === 'open' ? 'What the board prints shows here, line by line.' : 'Pick the speed your sketch uses (Serial.begin), then Connect a board.'}</span>
          </div>
        )}
        {lines.map((l) => <div key={l.id} className={`ard-line ${l.dir}`}><time>{l.at}</time><span>{l.dir === 'out' ? '→ ' : ''}{l.text}</span></div>)}
      </div>
      {saved.length > 0 && (
        <div className="ard-saved">
          {saved.map((s) => (
            <span key={s} className="ard-cmd">
              <button disabled={link !== 'open'} onClick={() => send(s)}>{s}</button>
              <button className="x" aria-label={`Remove ${s}`} onClick={() => setSaved((v) => v.filter((x) => x !== s))}>×</button>
            </span>
          ))}
        </div>
      )}
      <form className="ard-send" onSubmit={(e) => { e.preventDefault(); send(text); setText('') }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={link === 'open' ? 'Send a line to the board' : 'Connect a board to send'} disabled={link !== 'open'} />
        <button type="button" className="pill" disabled={!text.trim() || saved.includes(text.trim())} onClick={() => setSaved((v) => [...v, text.trim()].slice(-24))} title="Keep it as a button">Keep</button>
        <button type="submit" className="pill primary" disabled={link !== 'open' || !text.trim()}>Send</button>
      </form>
    </div>
  )
}

const Chip = () => <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" /></svg>
const Plug = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" /></svg>
