// RoarList's window: shot lists on the left, the open one on the right as a list or a storyboard.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MenuCommand, PrintMode, Project, ProjectSummary } from '../shared/api'
import { fmtDur, totals } from '../shared/print'
import { caps } from '../shared/caps'
import { ASPECTS, printLabels, t } from './i18n'
import * as M from './model'
import { api, isDemo, isWeb } from './api'
import { Board } from './components/Board'
import { PlanView } from './components/Plan'
import { Icon } from './components/Icon'
import { Img } from './components/Img'
import { Auth, Mfa, NewPassword } from './components/Auth'
import { SettingsSheet } from './components/SettingsSheet'
import { OrderSheet } from './components/OrderSheet'
import { currentSession, needsMfa, onAuth, uid } from './cloud'
import * as S from './settings'
import { Lens } from './ui'
import { importLegacy, loadAccountSettings, saveAccountSettings } from './web-api'
import { local } from './cache'
import { flip, leave, slide, swap } from './motion'
import { learn, useVocab } from './smart'
import { ShotList } from './components/ShotList'


export type Ops = {
  edit: (fn: (p: Project) => Project, history?: boolean) => void
  setImage: (shotId: string, file: Blob) => void
  setActive: (shotId: string) => void
  addShot: (sceneId: string) => void
  addShotAfter: (shotId: string) => void
  addScene: () => void
  removeShot: (shotId: string) => void
  removeScene: (sceneId: string) => void
  moveScene: (sceneId: string, by: number) => void
}

type Toast = { text: string; undo?: boolean } | null

const byId = (sel: string, id: string) => document.querySelector(`[${sel}="${id}"]`)
function summarize(p: Project): ProjectSummary {
  let shots = 0, done = 0, cover = ''
  for (const sc of p.scenes) for (const s of sc.shots) { shots++; if (s.done) done++; if (!cover && s.image) cover = s.image }
  return { id: p.id, title: p.title, date: p.date, updatedAt: p.updatedAt, shots, done, cover } as ProjectSummary
}
// a list's summary put in place (or added) without asking the cloud again
const upsert = (ls: ProjectSummary[] | null, p: Project) => {
  if (!ls) return ls
  const s = summarize(p)
  return ls.some((x) => x.id === p.id) ? ls.map((x) => (x.id === p.id ? s : x)) : [s, ...ls]
}
const SCROLL = 'roarlist-scroll'
// RoarSet (Alex, 11 Dec 2026): RoarList as the Shots space of RoarSet, in its frame on the same site
const SUITE = (() => { try { return window.parent !== window && new URLSearchParams(location.search).has('suite') && parent.location.origin === location.origin } catch { return false } })()
if (SUITE) document.documentElement.classList.add('rs-embed')
const toSuite = (msg: object) => { if (SUITE) parent.postMessage({ rs: 1, ...msg }, location.origin) }
// the team's words for the suggestions: on the web the whole lists are in memory; elsewhere only the open one
const learnFrom = (open: Project | null) => learn(api.all ? api.all() : open ? [open] : [])

// after React has drawn the new row: its description field
const later = (fn: () => void) => setTimeout(fn, 0)
const focusShot = (id: string) => later(() => {
  document.querySelector(`[data-shot="${id}"]`)?.classList.add('fresh')
  const row = document.querySelector(`[data-shot="${id}"]`)
  ;(row?.querySelector<HTMLElement>('textarea') || row?.querySelector<HTMLElement>('input:not([type=checkbox])'))?.focus()
})

export default function App() {
  const [lists, setLists] = useState<ProjectSummary[] | null>(null)
  const [p, setP] = useState<Project | null>(null)
  const [view, setView] = useState<PrintMode>(() => {
    // the Script tab is gone (Alex, 12 Dec 2026: "take it out completely"); a page left on it opens on the list
    const v = (SUITE && new URLSearchParams(location.search).get('view')) || localStorage.getItem('view')
    return v === 'board' || v === 'plan' ? v : 'list'
  })
  const [menu, setMenu] = useState(false)
  // inside RoarSet every tab opens on its projects home (Alex, 12 Dec 2026), a card per shot list
  const [home, setHome] = useState(SUITE)
  const [orderOpen, setOrderOpen] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  const [settings, setSettings] = useState<false | 'appearance' | 'keys'>(false)
  const [intro, setIntro] = useState(true)
  const [query, setQuery] = useState('')
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null)
  const [sideW, setSideW] = useState(() => { try { return Number(localStorage.getItem('roarlist-side')) || 270 } catch { return 270 } })
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [recovery, setRecovery] = useState(false)
  const [mfa, setMfa] = useState(false)
  const [toast, setToast] = useState<Toast>(null)
  const [toastOut, setToastOut] = useState(false)
  const [freshList, setFreshList] = useState('')
  const [update, setUpdate] = useState<{ status: string; version: string } | null>(null)
  const cur = useRef<Project | null>(null)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const history = useRef<Project[]>([])
  const active = useRef<string>('')
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const say = (text: string, undo = false) => {
    setToast({ text, undo }); setToastOut(false)
    clearTimeout(toastTimer.current)
    // it slides away before it goes
    toastTimer.current = setTimeout(() => { setToastOut(true); toastTimer.current = setTimeout(() => setToast(null), 280) }, undo ? 6000 : 2200)
  }

  const refresh = useCallback(async () => { setLists(await api.list()); learnFrom(cur.current) }, [])

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!dirty.current || !cur.current) return
    dirty.current = false
    const saving = cur.current
    // the side shows the change at once; nothing is read back from the cloud for it
    setLists((ls) => upsert(ls, saving))
    try {
      const merged = (await api.save(saving)) as unknown as Project | null | undefined
      // shots ticked elsewhere meanwhile (On set, on a tablet) show here too, on top of whatever was typed since
      if (merged && cur.current?.id === merged.id) {
        const done = new Map(merged.scenes.flatMap((sc) => [...sc.shots.map((s) => [s.id, s.done] as const), ...(sc.script || []).map((x) => [`p:${x.id}`, x.done] as const)]))
        const take = <T extends { done: boolean }>(k: string, x: T): T => (done.has(k) && done.get(k) !== x.done ? { ...x, done: done.get(k)! } : x)
        const next = { ...cur.current, scenes: cur.current.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((s) => take(s.id, s)), ...(sc.script ? { script: sc.script.map((x) => take(`p:${x.id}`, x)) } : {}) })) }
        cur.current = next
        setP(next)
        setLists((ls) => upsert(ls, next))
      }
    } catch {
      dirty.current = true // kept on this device, tried again with the next change, on focus or the next visit
      say(t.offlineErr)
      return
    }
    learnFrom(saving)
  }, [])

  const put = useCallback((next: Project, record: boolean) => {
    if (record && cur.current) history.current = [...history.current.slice(-49), cur.current]
    cur.current = next
    setP(next)
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 400)
  }, [flush])

  // the list this device already has is drawn at once; the cloud's copy replaces it if nothing was typed meanwhile
  const openSeq = useRef(0)
  const open = useCallback(async (id: string) => {
    await flush()
    const seq = ++openSeq.current
    history.current = []
    const quick = api.peek?.(id) || null
    if (quick) { cur.current = quick; setP(quick); localStorage.setItem('last', id) }
    const next = await api.get(id).catch(() => null)
    if (seq !== openSeq.current) return // another list was opened meanwhile
    if (quick && (!next || dirty.current || history.current.length || next.updatedAt <= quick.updatedAt)) return
    history.current = []
    cur.current = next
    setP(next)
    if (next) localStorage.setItem('last', id)
    learnFrom(next)
  }, [flush])

  const create = useCallback(async () => {
    await flush()
    let next = await api.create('')
    // the defaults from Settings
    const d = S.get()
    if (d.aspect !== next.aspect || d.lens) {
      next = { ...next, aspect: d.aspect, scenes: next.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((x) => ({ ...x, lens: d.lens })) })) }
      await api.save(next)
    }
    history.current = []
    cur.current = next
    setFreshList(next.id)
    flip(() => { setP(next); setLists((ls) => upsert(ls, next)) })
    localStorage.setItem('last', next.id)
    later(() => document.querySelector<HTMLInputElement>('.title')?.focus())
  }, [flush])

  const undo = useCallback(() => {
    const prev = history.current.pop()
    if (!prev || !cur.current || prev.id !== cur.current.id) return
    cur.current = prev
    setP(prev)
    dirty.current = true
    flush()
    setToast(null)
  }, [flush])

  const edit = (fn: (x: Project) => Project, record = false) => { if (cur.current) put(fn(cur.current), record) }

  const ops: Ops = {
    edit,
    setActive: (id) => { active.current = id },
    setImage: async (shotId, file) => {
      const pid = cur.current?.id
      if (!pid) return
      try {
        const name = await M.ingestImage(pid, file)
        if (cur.current?.id === pid) edit((x) => M.mapShot(x, shotId, (s) => ({ ...s, image: name })), true)
      } catch {
        say(t.imgError)
      }
    },
    addShot: (sceneId) => { if (!cur.current) return; const [n, id] = M.addShot(cur.current, sceneId); put(n, true); focusShot(id) },
    addShotAfter: (shotId) => {
      const sc = cur.current?.scenes.find((x) => x.shots.some((s) => s.id === shotId))
      if (!sc || !cur.current) return
      const [n, id] = M.addShot(cur.current, sc.id, shotId); put(n, true); focusShot(id)
    },
    addScene: () => {
      if (!cur.current) return
      const sc = M.newScene(M.nextSceneNumber(cur.current))
      put({ ...cur.current, scenes: [...cur.current.scenes, sc] }, true)
      later(() => {
        const el = byId('data-scene', sc.id)
        el?.classList.add('fresh')
        el?.querySelector<HTMLInputElement>('.scene-heading')?.focus()
      })
    },
    removeShot: (id) => {
      if (S.get().confirmDelete && !confirm(t.removeShotQ)) return
      // it folds away, then the ones under it slide up
      leave(byId('data-shot', id), () => { edit((x) => M.removeShot(x, id), true); say(t.deleted, true) })
    },
    removeScene: (id) => {
      const sc = cur.current?.scenes.find((x) => x.id === id)
      if (!sc) return
      if (sc.shots.some((s) => s.description || s.image) && !confirm(t.removeSceneQ)) return
      leave(byId('data-scene', id), () => {
        edit((x) => ({ ...x, scenes: x.scenes.filter((s) => s.id !== id) }), true)
        say(`${t.scene} ${sc.number}: ${t.deleted.toLowerCase()}`, true)
      })
    },
    moveScene: (id, by) => flip(() => edit((x) => M.moveScene(x, id, by), true)),
  }
  const opsRef = useRef(ops)
  opsRef.current = ops
  // the same functions for the whole life of the page, so a row redraws only when its own shot changes
  const stable = useRef<Ops>(null as unknown as Ops)
  if (!stable.current) {
    const fwd = {} as Record<string, unknown>
    for (const k of Object.keys(ops)) fwd[k] = (...a: unknown[]) => (opsRef.current as any)[k](...a)
    stable.current = fwd as Ops
  }

  const exportAs = async (kind: 'pdf' | 'board' | 'plan' | 'script' | 'html' | 'file') => {
    setMenu(false)
    if (!cur.current) return
    await flush()
    const id = cur.current.id
    const ok = kind === 'file' ? await api.exportFile(id)
      : kind === 'html' ? await api.exportHtml(id, view, printLabels())
      : await api.exportPdf(id, kind === 'board' ? 'board' : kind === 'plan' ? 'plan' : kind === 'script' ? 'script' : 'list', printLabels())
    if (ok) say(t.exported)
  }

  const exportRef = useRef(exportAs)
  exportRef.current = exportAs

  const importFile = async () => {
    await flush()
    const n = await api.importFile()
    if (n) { await refresh(); open(n.id) }
  }

  // the shot lists, and the one open last time
  // first what this device remembers (drawn at once), then the cloud's answer quietly replaces it
  const start = useCallback(async () => {
    const pick = (all: ProjectSummary[]) => {
      if (cur.current) return
      const last = localStorage.getItem('last')
      const x = all.find((y) => y.id === last) || all[0]
      if (x) open(x.id)
    }
    const kept = await api.remembered?.().catch(() => null)
    if (kept) { setLists(kept); learnFrom(null); pick(kept) }
    const all = await api.list().catch(() => null)
    if (!all) { if (!kept) setLists([]); return }
    setLists(all); learnFrom(cur.current)
    // the open list, if the cloud has a newer one and nothing was typed meanwhile
    const id = cur.current?.id
    const fresh = id ? api.peek?.(id) : null
    if (fresh && !dirty.current && !history.current.length && fresh.updatedAt > (cur.current?.updatedAt || 0)) { cur.current = fresh; setP(fresh) }
    pick(all)
  }, [open])

  // on the web: an account first (RoarMe's), then the account's settings and shot lists; on the desktop: straight in
  useEffect(() => {
    if (!isWeb || isDemo) { start(); return }
    let who = ''
    const signedIn = async () => {
      if (who === uid()) return
      who = uid()
      // two-step verification first, if the account has it; the verified session comes back here through onAuth
      let mfaNeeded = false
      try { mfaNeeded = await needsMfa() } catch { /* RLS will say if it is missing */ }
      if (mfaNeeded) { who = ''; setMfa(true); return }
      setMfa(false)
      setAuthed(true)
      // the lists (from this device's memory, then the cloud) and the account's settings at the same time
      const going = start()
      try {
        const remote = await loadAccountSettings()
        if (remote) S.set(remote as Partial<S.Settings>, true)
        else saveAccountSettings(S.get()).catch(() => {})
      } catch { /* the local settings stay */ }
      let saveTimer: ReturnType<typeof setTimeout>
      S.onChange((x) => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveAccountSettings(x).catch(() => {}), 600) })
      try { const n = await importLegacy(); if (n) { say(t.imported); await going; await refresh() } } catch { /* left in the browser */ }
      await going
    }
    currentSession().then((s) => { if (s) signedIn(); else setAuthed(false) })
    return onAuth((s, event) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (s) signedIn()
      else if (!who) { setMfa(false); setAuthed(false) }
      else {
        who = ''
        S.onChange(null)
        clearTimeout(timer.current); dirty.current = false; cur.current = null
        setP(null); setLists(null); setAuthed(false); setSettings(false); setMfa(false)
      }
    })
  }, [start])

  useEffect(() => {
    api.update.state().then(setUpdate)
    const offU = api.update.on(setUpdate)
    const offO = api.onOpened((n) => { refresh(); open(n.id) })
    const save = () => { if (dirty.current && cur.current) { dirty.current = false; api.saveNow(cur.current) } }
    // leaving the window (or quitting) writes what is pending at once
    window.addEventListener('beforeunload', save)
    window.addEventListener('blur', flush)
    // the connection is back: what waited goes up
    const back = () => { if (cur.current) { dirty.current = true; flush() } }
    window.addEventListener('online', back)
    return () => { window.removeEventListener('online', back); offU(); offO(); window.removeEventListener('beforeunload', save); window.removeEventListener('blur', flush) }
  }, [open, refresh, flush])

  useEffect(() => api.onMenu((c: MenuCommand) => {
    const o = opsRef.current
    const sc = cur.current?.scenes
    if (c === 'new') create()
    else if (c === 'import') importFile()
    else if (c === 'export-pdf') exportAs('pdf')
    else if (c === 'export-board') exportAs('board')
    else if (c === 'export-plan') exportAs('plan')
    else if (c === 'export-html') exportAs('html')
    else if (c === 'export-file') exportAs('file')
    else if (c === 'add-scene') o.addScene()
    else if (c === 'settings') setSettings('appearance')
    else if (c === 'add-shot') {
      if (active.current && sc?.some((x) => x.shots.some((s) => s.id === active.current))) o.addShotAfter(active.current)
      else if (sc?.length) o.addShot(sc[sc.length - 1].id)
    }
  }))

  // undo for the big changes (a removed shot or scene, a reorder, an image) when no text field is being edited;
  // a pasted picture goes to the shot being edited
  useEffect(() => {
    const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && (document.activeElement as HTMLInputElement).type !== 'checkbox'
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing()) { e.preventDefault(); undo() }
      if (e.key === 'Escape') { setMenu(false); setCtx(null) }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSideOpen(true); later(() => document.querySelector<HTMLInputElement>('.side-search input')?.focus()) }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); setSettings('appearance') }
      if ((e.metaKey || e.ctrlKey) && e.key === '/') { e.preventDefault(); setSettings('keys') }
      if (isWeb && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); exportRef.current(e.shiftKey ? 'board' : 'pdf') }
    }
    const paste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files || []).find((x) => x.type.startsWith('image/'))
      if (f && active.current) { e.preventDefault(); opsRef.current.setImage(active.current, f) }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('paste', paste) }
  }, [undo])

  useEffect(() => { localStorage.setItem('view', view) }, [view])

  // RoarSet: open a list it names, or make the shot list of the script open in Write (or bring it up to date)
  useEffect(() => {
    if (!SUITE) return
    const on = async (e: MessageEvent) => {
      const d = e.data
      if (e.source !== parent || e.origin !== location.origin || !d || d.rs !== 1) return
      if (d.type === 'open' && d.id) { setHome(false); open(d.id) }
      // RoarSet's tabs pick the view (Shot list, Storyboard, Light plan), sliding the page in from the tab's side
      if (d.type === 'view' && (d.view === 'list' || d.view === 'board' || d.view === 'plan')) slide(d.dir < 0 ? -1 : 1, () => setView(d.view))
      if (d.type === 'home') slide(-1, () => setHome(true))
      if (d.type === 'from-script' && d.script) {
        try {
          await flush()
          if (!api.all) await api.list()
          let base = (api.all?.() || []).find((x) => x.writer === d.script.id) || null
          const fresh = !base
          if (!base) {
            base = await api.create('')
            const s = S.get()
            base = { ...base, aspect: s.aspect, scenes: [] }
          }
          const next = M.fromScript(d.script, base)
          await api.save(next)
          history.current = []
          cur.current = next
          localStorage.setItem('last', next.id)
          flip(() => { setP(next); setHome(false); setLists((ls) => upsert(ls, next)) })
          toSuite({ type: 'built', id: next.id, fresh, scenes: next.scenes.length })
        } catch (err) {
          toSuite({ type: 'built', error: String((err as Error)?.message || err) })
        }
      }
    }
    addEventListener('message', on)
    toSuite({ type: 'ready' })
    return () => removeEventListener('message', on)
  }, [open, flush])
  // RoarSet shows which list is open
  // and what the island shows live: shots ticked, pictures in the storyboard, lights on the plans
  const live = (() => {
    let shots = 0, done = 0, frames = 0, lights = 0, plans = 0
    for (const sc of p?.scenes || []) {
      for (const s of sc.shots) { shots++; if (s.done) done++; if (s.image) frames++ }
      if (sc.plan) { plans++; lights += sc.plan.items.filter((x) => x.kind === 'light').length }
    }
    return `${shots}|${done}|${frames}|${lights}|${plans}|${p?.date || ''}`
  })()
  useEffect(() => {
    const [shots, done, frames, lights, plans] = live.split('|').map(Number)
    toSuite({ type: 'at', home, id: home ? null : p?.id || null, title: p?.title || '', writer: p?.writer || null, date: p?.date || '', shots, done, frames, lights, plans })
  }, [home, p?.id, p?.title, p?.writer, live])
  useEffect(() => { toSuite({ type: 'view', view }) }, [view])
  // RoarMe's opening: the side slides in and the page rises, only the first moment
  useEffect(() => { const id = setTimeout(() => setIntro(false), 1400); return () => clearTimeout(id) }, [])

  // the side panel's edge drags its width (370-720 in RoarMe; 220-480 here), a double click puts it back
  const grip = (e: React.PointerEvent) => {
    e.preventDefault()
    const x0 = e.clientX, w0 = sideW
    document.body.classList.add('resizing')
    const move = (ev: PointerEvent) => setSideW(Math.round(Math.min(480, Math.max(220, w0 + ev.clientX - x0))))
    const up = () => {
      document.body.classList.remove('resizing')
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      setSideW((w) => { try { localStorage.setItem('roarlist-side', String(w)) } catch { /* private */ } return w })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  const duplicate = async (id: string, title: string) => {
    await flush()
    const n = await api.duplicate(id, `${t.copyOf} ${title || t.untitled}`)
    setFreshList(n.id)
    flip(() => setLists((ls) => upsert(ls, n)))
    open(n.id)
  }
  const removeList = async (id: string) => {
    if (!confirm(isWeb && !isDemo ? t.removeQWeb : t.removeQ)) return
    if (cur.current?.id === id) { clearTimeout(timer.current); dirty.current = false; cur.current = null; setP(null) }
    await api.remove(id)
    // it folds away in the side, the others slide up
    leave(byId('data-list', id), () => setLists((ls) => ls && ls.filter((x) => x.id !== id)))
  }

  // each list opens where it was left: the shot at the top of the page is remembered, not a pixel count
  const pageRef = useRef<HTMLDivElement>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const onPageScroll = () => {
    clearTimeout(scrollTimer.current)
    scrollTimer.current = setTimeout(() => {
      const page = pageRef.current, id = cur.current?.id
      if (!page || !id) return
      const top = page.getBoundingClientRect().top
      const all = local.get<Record<string, { s: string; o: number; at: number }>>(SCROLL, {})
      if (page.scrollTop < 40) delete all[id]
      else {
        const row = [...page.querySelectorAll<HTMLElement>('[data-shot]')].find((el) => el.getBoundingClientRect().bottom > top + 8)
        if (row) all[id] = { s: row.dataset.shot!, o: Math.round(row.getBoundingClientRect().top - top), at: Date.now() }
      }
      const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 40) // the 40 most recent lists
      local.set(SCROLL, Object.fromEntries(keep))
    }, 250)
  }
  useLayoutEffect(() => {
    const page = pageRef.current, id = p?.id
    if (!page || !id) return
    const at = local.get<Record<string, { s: string; o: number }>>(SCROLL, {})[id]
    const row = at && page.querySelector<HTMLElement>(`[data-shot="${at.s}"]`)
    if (row) page.scrollTop += row.getBoundingClientRect().top - page.getBoundingClientRect().top - at.o
  }, [p?.id])

  const vocab = useVocab()

  if (isWeb && mfa) return <Mfa />
  if (isWeb && authed === false) return <Auth />
  if (!lists) return <div className="boot"><div className="spinner" /></div>

  const tot = p ? totals(p) : null
  const q = query.trim().toLowerCase()
  const shown = q ? lists.filter((x) => (x.title || t.untitled).toLowerCase().includes(q)) : lists
  const ctxList = ctx && lists.find((x) => x.id === ctx.id)
  // client, director and DOP offer the names already used in your lists
  const field = (k: 'client' | 'director' | 'dop', label: string) => (
    <label className="meta-field"><span>{caps(label)}</span><input list={`rl-${k}`} autoComplete="off" value={p![k]} onChange={(e) => edit((x) => ({ ...x, [k]: e.target.value }))} /></label>
  )
  const pct = tot && tot.shots ? Math.round((tot.done / tot.shots) * 100) : 0

  return (
    <div className={`app${sideOpen ? ' side-open' : ''}${intro ? ' intro' : ''}`} style={{ '--side-w': `${sideW}px` } as React.CSSProperties}>
      <div className="drag" />
      {sideOpen && <div className="side-shade" onClick={() => setSideOpen(false)} />}
      <aside className="side">
        <div className="brand"><b>ROAR</b><i>LIST</i></div>
        <button className="pill primary new" onClick={() => { setSideOpen(false); create() }}><Icon name="plus" size={16} />{t.newList}</button>
        <label className="side-search"><Icon name="search" size={15} />
          <input value={query} placeholder={t.searchPh} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); (e.target as HTMLInputElement).blur() } }} />
          {!query && <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>}
        </label>
        <div className="side-title muted small">{caps(t.shotlists)}</div>
        <div className="projects" key={query ? 'q' : 'all'}>
          {query && !shown.length && <div className="muted small side-empty">{t.noMatch}</div>}
          {shown.map((x) => (
            <div key={x.id} data-list={x.id} className={`project${p?.id === x.id ? ' on' : ''}${freshList === x.id ? ' fresh' : ''}`} onClick={() => { setSideOpen(false); if (p?.id !== x.id) open(x.id) }}
              onContextMenu={(e) => { e.preventDefault(); setCtx({ id: x.id, x: Math.min(e.clientX, innerWidth - 230), y: Math.min(e.clientY, innerHeight - 260) }) }}>
              <div className="cover">{x.cover ? <Img projectId={x.id} file={x.cover} /> : <Icon name="clapper" size={18} />}</div>
              <div className="grow">
                <div className="ellipsis">{(p?.id === x.id ? p.title : x.title) || t.untitled}</div>
                <div className="muted small ellipsis">
                  {x.date ? new Date(x.date + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' · ' : ''}{x.done}/{x.shots} {t.shots.toLowerCase()}
                </div>
              </div>
              <div className="project-tools">
                <button className="tool small" title={t.duplicate} onClick={(e) => { e.stopPropagation(); duplicate(x.id, x.title) }}><Icon name="copy" size={15} /></button>
                <button className="tool small" title={t.remove} onClick={(e) => { e.stopPropagation(); removeList(x.id) }}><Icon name="trash" size={15} /></button>
              </div>
            </div>
          ))}
        </div>
        {isDemo && (
          <a className="demo-note" href="./" target="_top"><b>{t.demoTitle}</b><span>{t.demoCta}</span></a>
        )}
        <div className="side-foot">
          <button className="link" onClick={importFile}><Icon name="open" size={16} />{t.open}</button>
          <button className="tool" title={t.settings} onClick={() => { setSideOpen(false); setSettings('appearance') }}><Icon name="gear" size={18} /></button>
        </div>
        <div className="side-grip" onPointerDown={grip} onDoubleClick={() => { setSideW(270); try { localStorage.removeItem('roarlist-side') } catch { /* private */ } }} />
      </aside>

      {SUITE && home ? (
        <main className="main rp">
          <div className="rp-head">
            <h1>{view === 'board' ? 'Storyboards' : view === 'plan' ? 'Light plans' : t.shotlists}</h1>
            <label className="rp-search"><Icon name="search" size={15} />
              <input value={query} placeholder={t.searchPh} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); (e.target as HTMLInputElement).blur() } }} />
            </label>
            <span className="grow" />
            <button className="pill rp-import" onClick={importFile} title={t.open}><Icon name="open" size={16} /><span>{t.open}</span></button>
            <button className="pill primary" onClick={async () => { await create(); setHome(false) }}><Icon name="plus" size={16} /><span>{t.newList}</span></button>
          </div>
          {lists && !lists.length ? (
            <div className="rp-empty">
              <div className="empty-mark"><b>ROAR</b><i>SET</i></div>
              <h2>{t.empty}</h2>
              <p className="muted">{t.emptySub}</p>
              <button className="pill primary" onClick={async () => { await create(); setHome(false) }}>{t.start}</button>
            </div>
          ) : (
            <div className="rp-grid" key={query ? 'q' : 'all'}>
              {query && !shown.length && <div className="muted rp-none">{t.noMatch}</div>}
              {shown.map((x, i) => {
                const pc = x.shots ? Math.round((x.done / x.shots) * 100) : 0
                const go = () => slide(1, () => { setHome(false); if (p?.id !== x.id) open(x.id) })
                return (
                  <div key={x.id} role="button" tabIndex={0} className={`rp-card${p?.id === x.id ? ' last' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                    onClick={go} onKeyDown={(e) => { if (e.key === 'Enter') go() }}
                    onContextMenu={(e) => { e.preventDefault(); setCtx({ id: x.id, x: Math.min(e.clientX, innerWidth - 230), y: Math.min(e.clientY, innerHeight - 260) }) }}>
                    <div className="rp-cover">{x.cover ? <Img projectId={x.id} file={x.cover} /> : <Icon name="clapper" size={28} />}</div>
                    <div className="rp-body">
                      <b className="ellipsis">{x.title || t.untitled}</b>
                      <div className="rp-meta">
                        {x.date && <span className="rp-chip"><i />{new Date(x.date + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>}
                        <span className="muted">{x.done}/{x.shots} {t.shots.toLowerCase()}</span>
                      </div>
                      <div className="rp-bar"><i style={{ width: `${pc}%` }} /></div>
                    </div>
                    <div className="rp-tools">
                      <button className="rp-round" title={t.duplicate} aria-label={t.duplicate} onClick={(e) => { e.stopPropagation(); duplicate(x.id, x.title) }}><Icon name="copy" size={15} /></button>
                      <button className="rp-round danger" title={t.remove} aria-label={t.remove} onClick={(e) => { e.stopPropagation(); removeList(x.id) }}><Icon name="trash" size={15} /></button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </main>
      ) : !p ? (
        <main className="main empty">
          <div className="empty-mark"><b>ROAR</b><i>LIST</i></div>
          <h2>{t.empty}</h2>
          <p className="muted">{t.emptySub}</p>
          <button className="pill primary" onClick={create}>{t.start}</button>
        </main>
      ) : (
        <main className="main">
          <div className="bar">
            <button className="tool side-toggle" title={t.shotlists} onClick={() => setSideOpen(true)}><Icon name="menu" size={18} /></button>
            <Lens className="seg" dep={view}>
              <button className={view === 'list' ? 'on' : ''} onClick={() => view !== 'list' && swap(() => setView('list'))}><Icon name="list" size={16} />{t.list}</button>
              <button className={view === 'board' ? 'on' : ''} onClick={() => view !== 'board' && swap(() => setView('board'))}><Icon name="board" size={16} />{t.board}</button>
              <button className={view === 'plan' ? 'on' : ''} onClick={() => view !== 'plan' && swap(() => setView('plan'))}><Icon name="plan" size={16} />{t.pl.tab}</button>
            </Lens>
            <span className="grow" />
            {/* On set (Alex, 10 Dec 2026): the list read only and full screen for a tablet, only the ticks work, offline (set/) */}
            {isWeb && !isDemo && <button className="pill order-btn" title="Shooting order: the order On set shows the scenes in" onClick={() => setOrderOpen(true)}><Icon name="list" size={16} />Shooting order</button>}
            {isWeb && !isDemo && <button className="pill on-set" title="On set: full screen, read only, only the ticks work" onClick={async () => { await flush(); location.href = new URL(`set/?id=${p.id}`, location.href).href }}><Icon name="clapper" size={16} />On set</button>}
            {tot && <span className="muted small totals"><b key={`${tot.done}/${tot.shots}`}>{tot.done}/{tot.shots}</b> {t.shots.toLowerCase()}{tot.secs ? ` · ${fmtDur(tot.secs)}` : ''}</span>}
            <div className="menu-wrap">
              <button className="pill" onClick={() => setMenu(!menu)}><Icon name="download" size={16} />{t.export}</button>
              {menu && (
                <>
                  <div className="menu-shade" onClick={() => setMenu(false)} />
                  <div className="menu">
                    <button onClick={() => exportAs('pdf')}><Icon name="list" size={16} />{t.pdfList}</button>
                    <button onClick={() => exportAs('board')}><Icon name="board" size={16} />{t.pdfBoard}</button>
                    <button onClick={() => exportAs('plan')}><Icon name="plan" size={16} />{t.pdfPlan}</button>
                    <button onClick={() => exportAs('html')}><Icon name="download" size={16} />{t.html}</button>
                    <button onClick={() => exportAs('file')}><Icon name="clapper" size={16} /><span>{t.file}<small className="muted">{t.fileHint}</small></span></button>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="progress" title={`${pct}%`}><i style={{ '--done': `${pct}%` } as React.CSSProperties} /></div>
          <div className="page swap" key={p.id} ref={pageRef} onScroll={onPageScroll}>
            <header className="doc-head">
              <input className="title" value={p.title} placeholder={t.untitled} onChange={(e) => edit((x) => ({ ...x, title: e.target.value }))} />
              <div className="meta-row">
                {field('client', t.client)}
                {field('director', t.director)}
                {field('dop', t.dop)}
                <label className="meta-field"><span>{caps(t.date)}</span><input type="date" value={p.date} onChange={(e) => edit((x) => ({ ...x, date: e.target.value }))} /></label>
                <label className="meta-field small-field"><span>{caps(t.aspect)}</span>
                  <select value={p.aspect} onChange={(e) => edit((x) => ({ ...x, aspect: e.target.value }))}>
                    {ASPECTS.map((a) => <option key={a}>{a}</option>)}
                  </select>
                </label>
              </div>
              <textarea className="doc-notes" rows={1} value={p.notes} placeholder={t.projectNotes} onChange={(e) => edit((x) => ({ ...x, notes: e.target.value }))} />
            </header>
            {view === 'list' ? <ShotList p={p} ops={stable.current} /> : view === 'plan' ? <PlanView p={p} ops={stable.current} /> : <Board p={p} ops={stable.current} />}
          </div>
        </main>
      )}

      {orderOpen && p && <OrderSheet p={p} edit={edit} onClose={() => setOrderOpen(false)} />}
      {/* what you have typed before, offered as you type (most used first) */}
      <datalist id="sizes">{vocab.size.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="lenses">{vocab.lens.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="rl-heading">{vocab.heading.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="rl-client">{vocab.client.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="rl-director">{vocab.director.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="rl-dop">{vocab.dop.map((v) => <option key={v} value={v} />)}</datalist>
      {settings && <SettingsSheet start={settings} onClose={() => setSettings(false)} />}
      {ctx && ctxList && (
        <>
          <div className="menu-shade" onMouseDown={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null) }} />
          <div className="ctx-menu" style={{ left: ctx.x, top: ctx.y }} onClick={() => setCtx(null)}>
            <button onClick={() => open(ctx.id)}><Icon name="open" size={16} />{t.openList}</button>
            <button onClick={async () => { await open(ctx.id); later(() => document.querySelector<HTMLInputElement>('.title')?.select()) }}><Icon name="edit" size={16} />{t.rename}</button>
            <button onClick={() => duplicate(ctx.id, ctxList.title)}><Icon name="copy" size={16} />{t.duplicate}</button>
            <hr />
            <button onClick={async () => { await open(ctx.id); exportRef.current('pdf') }}><Icon name="list" size={16} />{t.pdfList}</button>
            <button onClick={async () => { await open(ctx.id); exportRef.current('board') }}><Icon name="board" size={16} />{t.pdfBoard}</button>
            <button onClick={async () => { await open(ctx.id); exportRef.current('file') }}><Icon name="clapper" size={16} />{t.file}</button>
            <hr />
            <button className="danger" onClick={() => removeList(ctx.id)}><Icon name="trash" size={16} />{t.remove}</button>
          </div>
        </>
      )}
      {recovery && <NewPassword onDone={() => { setRecovery(false); say(t.passwordSaved) }} />}
      {toast && (
        <div className={`toast${toastOut ? ' out' : ''}`}>{toast.text}{toast.undo && <button className="link undo" onClick={undo}>{t.undo}</button>}</div>
      )}
      {update?.status === 'ready' && (
        <div className="update"><span>{t.updateReady} · {update.version}</span><button className="pill primary small" onClick={() => api.update.install()}>{t.restart}</button></div>
      )}
    </div>
  )
}
