// The web implementation of ListApi (themadlions.com/roarlist): shot lists live in the signed-in person's cloud
// (table roarlist_projects, pictures in the private bucket roarlist-images under <user>/<project>/<file>).
// PDF goes through the browser's print dialog ("Save as PDF").
// Shot lists made in this browser before accounts (IndexedDB) move into the account on the first sign-in.
import type { ListApi, PrintLabels, PrintMode, Project, ProjectSummary } from '../shared/api'
import { IMG, clean, imagesOf, newScene } from '../shared/clean'
import { printHtml } from '../shared/print'
import { sb, uid as me } from './cloud'
import { idbDel, idbGet, idbSet, local } from './cache'

const BUCKET = 'roarlist-images'
const uid = () => crypto.randomUUID()
const urls = new Map<string, string>() // object URLs of pictures already downloaded
const blobs = new Map<string, Blob>()
const path = (pid: string, file: string) => `${me()}/${pid}/${file}`

function must<T>(r: { data: T; error: any }): T {
  if (r.error) throw r.error
  return r.data
}

// a picture: from this session, else from this device's memory, else from the bucket (then kept on the device;
// its name is new for every upload, so a kept copy is never out of date)
const inflight = new Map<string, Promise<Blob | undefined>>()
const imgKey = (key: string) => `img:${me()}/${key}`
async function blobOf(pid: string, file: string): Promise<Blob | undefined> {
  const key = `${pid}/${file}`
  if (blobs.has(key)) return blobs.get(key)
  if (inflight.has(key)) return inflight.get(key)
  const job = (async () => {
    const kept = await idbGet<Blob>(imgKey(key))
    if (kept) { blobs.set(key, kept); return kept }
    const { data } = await sb.storage.from(BUCKET).download(path(pid, file))
    if (data) { blobs.set(key, data); idbSet(imgKey(key), data) }
    return data || undefined
  })()
  inflight.set(key, job)
  try { return await job } finally { inflight.delete(key) }
}
const toDataUrl = (b: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ok(''); r.readAsDataURL(b) })
const b64 = (data: string) => data.slice(data.indexOf(',') + 1)
const imagesIn = imagesOf

export function summary(p: Project): ProjectSummary {
  let shots = 0, done = 0, cover = ''
  for (const sc of p.scenes) for (const s of sc.shots) { shots++; if (s.done) done++; if (!cover && s.image) cover = s.image }
  return { id: p.id, title: p.title, date: p.date, updatedAt: p.updatedAt, shots, done, cover }
}

// RoarList's memory on this device (Alex, 10 Dec 2026: "fast, smart, with memory"): every list of the account, whole,
// as last read or saved; the page opens from here at once and catches up with the cloud behind it
const full = new Map<string, Project>()
const listsKey = () => `lists:${me()}`
let keepTimer: ReturnType<typeof setTimeout> | undefined
function keep() {
  clearTimeout(keepTimer)
  keepTimer = setTimeout(() => { idbSet(listsKey(), [...full.values()]) }, 800)
}
function remember(p: Project) { full.set(p.id, p); keep() }

// what was typed and not saved yet stays in localStorage until the cloud has it
const PENDING = () => `roarlist-pending:${me()}:`
const pending = (id: string) => local.get<Project | null>(PENDING() + id, null)

// the cloud's own version of each list as last seen here (and its updated_at), so a save can tell what changed
// elsewhere since: On set ticks shots on a tablet while the list is open on a computer (Alex, 10 Dec 2026)
const base = new Map<string, Project>()
const stamp = new Map<string, string>()
function seen(p: Project, at: string | undefined) { base.set(p.id, p); if (at) stamp.set(p.id, at) }

async function get(id: string): Promise<Project | null> {
  const row = must(await sb.from('roarlist_projects').select('data, updated_at').eq('id', id).maybeSingle()) as any
  const p = row ? clean(row.data, id) : null
  if (p) seen(p, row.updated_at)
  if (p && !pending(id)) remember(p)
  return p
}

// a tick changed elsewhere since this page last read the list (a shot, or a script paragraph ticked On set) wins
// over this page's old value; a tick this page changed itself stays. Returns null when nothing came from elsewhere.
const ticks = (p: Project) => {
  const m = new Map<string, boolean>()
  for (const sc of p.scenes) { for (const s of sc.shots) m.set(s.id, s.done); for (const x of sc.script || []) m.set(`p:${x.id}`, x.done) }
  return m
}
function mergeDone(mine: Project, theirs: Project, was: Project | undefined): Project | null {
  const old = was ? ticks(was) : new Map<string, boolean>()
  const now = ticks(theirs)
  let changed = false
  const pick = <T extends { done: boolean }>(key: string, x: T): T => {
    const t = now.get(key)
    if (t === undefined || t === x.done) return x
    const o = old.get(key)
    if (o === undefined || (o !== t && x.done === o)) { changed = true; return { ...x, done: t } }
    return x
  }
  // a scene's floor plan or script written elsewhere (the connector, another device) wins when this page did not
  // touch it itself: an old open page must not put back what was there before
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const wasScene = new Map((was?.scenes || []).map((s) => [s.id, s]))
  const theirScene = new Map(theirs.scenes.map((s) => [s.id, s]))
  const scenes = mine.scenes.map((sc0) => {
    let sc = sc0
    const w = wasScene.get(sc.id), th = theirScene.get(sc.id)
    if (w && th) {
      for (const k of ['plan', 'script'] as const) {
        if (same(sc[k], w[k]) && !same(th[k], w[k])) {
          changed = true
          const { [k]: _old, ...rest } = sc
          sc = (th[k] === undefined ? rest : { ...rest, [k]: th[k] }) as typeof sc
        }
      }
    }
    return {
      ...sc,
      shots: sc.shots.map((s) => pick(s.id, s)),
      ...(sc.script ? { script: sc.script.map((x) => pick(`p:${x.id}`, x)) } : {}),
    }
  })
  return changed ? { ...mine, scenes } : null
}

async function save(p: Project): Promise<Project | null> {
  let merged: Project | null = null
  local.set(PENDING() + p.id, { ...p, updatedAt: Date.now() })
  // has the list changed in the cloud since this page read it? (a tiny question first, the list only if so)
  const known = stamp.get(p.id)
  if (known) {
    const { data: there } = await sb.from('roarlist_projects').select('updated_at').eq('id', p.id).maybeSingle()
    if (there && there.updated_at !== known) {
      const row = must(await sb.from('roarlist_projects').select('data, updated_at').eq('id', p.id).maybeSingle()) as any
      if (row) { merged = mergeDone(p, clean(row.data, p.id), base.get(p.id)); seen(clean(row.data, p.id), row.updated_at) }
    }
  }
  const data = { ...clean(merged || p, p.id), updatedAt: Date.now() }
  local.set(PENDING() + p.id, data)
  remember(data)
  const updated = must(await sb.from('roarlist_projects').update({ data }).eq('id', p.id).select('id, updated_at')) as any[]
  let at = updated?.[0]?.updated_at
  if (!updated?.length) at = (must(await sb.from('roarlist_projects').insert({ id: p.id, data }).select('updated_at')) as any[])?.[0]?.updated_at
  seen(data, at)
  // a newer edit may have been kept while this one travelled: only this exact version is cleared
  if (pending(p.id)?.updatedAt === data.updatedAt) local.del(PENDING() + p.id)
  return merged
}

// lists typed into while the connection was down go up now (the newer of the two wins)
async function sendPending(rows: Project[]) {
  for (const k of local.keys(PENDING())) {
    const mine = local.get<Project | null>(k, null)
    if (!mine) { local.del(k); continue }
    const there = rows.find((x) => x.id === mine.id)
    if (there && there.updatedAt >= mine.updatedAt) { local.del(k); continue }
    try { await save(mine) } catch { /* still offline: next time */ }
  }
}

async function listFiles(pid: string) {
  const { data } = await sb.storage.from(BUCKET).list(`${me()}/${pid}`, { limit: 1000 })
  return (data || []).map((f) => f.name)
}
// with when each was put there
async function listFilesAt(pid: string) {
  const { data } = await sb.storage.from(BUCKET).list(`${me()}/${pid}`, { limit: 1000 })
  return (data || []).map((f) => ({ name: f.name, at: Date.parse((f as any).created_at || '') || 0 }))
}

// pictures no shot uses any more go when the project is opened
const swept = new Set<string>()
async function sweep(p: Project) {
  if (swept.has(p.id)) return // once a session is enough
  swept.add(p.id)
  // only pictures a week old that neither this copy nor the cloud's latest uses: a picture the connector or another
  // device has just added (a floor plan, a frame) must never go because this page read the list a moment before
  // (10 Dec 2026 the plans of scenes 1–12 went that way)
  const week = Date.now() - 7 * 864e5
  const old = (await listFilesAt(p.id)).filter((f) => f.at && f.at < week)
  if (!old.length) return
  const row = (await sb.from('roarlist_projects').select('data').eq('id', p.id).maybeSingle()).data as any
  if (!row) return
  const used = new Set([...imagesIn(p), ...imagesIn(clean(row.data, p.id)), ...imagesIn(pending(p.id) || p)])
  const gone = old.map((f) => f.name).filter((f) => !used.has(f))
  if (gone.length) await sb.storage.from(BUCKET).remove(gone.map((f) => path(p.id, f)))
}

async function putImage(pid: string, name: string, blob: Blob) {
  must(await sb.storage.from(BUCKET).upload(path(pid, name), blob, { contentType: blob.type, upsert: true }))
  blobs.set(`${pid}/${name}`, blob)
  idbSet(imgKey(`${pid}/${name}`), blob)
}

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30e3)
}
const safeName = (s: string) => (s || 'RoarList').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'RoarList'

async function pageFor(id: string, mode: PrintMode, labels: PrintLabels, screen: boolean) {
  const p = await get(id)
  if (!p) return null
  const data: Record<string, string> = {}
  await Promise.all(imagesIn(p).map(async (f) => { const b = await blobOf(id, f); if (b) data[f] = await toDataUrl(b) }))
  return { p, html: printHtml(p, mode, labels, (f) => data[f] || '', screen) }
}

function pickFile(accept: string) {
  return new Promise<File | null>((ok) => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept
    i.onchange = () => ok(i.files?.[0] || null)
    i.click()
  })
}

const mimeOf = (name: string) => `image/${name.split('.').pop()!.replace('jpg', 'jpeg')}`

// a project from a .roarlist file (or from this browser's old storage) becomes a new one in the account
async function adopt(raw: unknown, images: Record<string, Blob>): Promise<Project> {
  const id = uid()
  const p = clean(raw, id)
  const have = new Set<string>()
  for (const [name, blob] of Object.entries(images)) {
    if (!IMG.test(name)) continue
    await putImage(id, name, blob.type ? blob : new Blob([blob], { type: mimeOf(name) }))
    have.add(name)
  }
  p.scenes = p.scenes.map((sc) => ({ ...sc, id: uid(), shots: sc.shots.map((x) => ({ ...x, id: uid(), image: have.has(x.image) ? x.image : '' })),
    ...(sc.plan ? { plan: { ...sc.plan, image: have.has(sc.plan.image) ? sc.plan.image : '', photos: sc.plan.photos.filter((f) => have.has(f)) } } : {}) }))
  await save(p)
  return (await get(id))!
}

async function unpack(text: string): Promise<Project> {
  const data = JSON.parse(text)
  if (data?.format !== 'roarlist' || !data.project) throw new Error('not a RoarList file')
  const images: Record<string, Blob> = {}
  for (const [name, enc] of Object.entries(data.images || {})) {
    if (typeof enc !== 'string') continue
    images[name] = new Blob([Uint8Array.from(atob(enc), (c) => c.charCodeAt(0))], { type: mimeOf(name) })
  }
  return adopt(data.project, images)
}

/* ---------- shot lists from before accounts, kept in this browser's IndexedDB ---------- */
function openLegacy(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    const r = indexedDB.open('roarlist', 1)
    r.onupgradeneeded = () => { r.transaction?.abort(); ok(null) } // never made: nothing to move
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ok(null)
  })
}
const idb = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error) })

export async function importLegacy(): Promise<number> {
  const db = await openLegacy()
  if (!db || !db.objectStoreNames.contains('projects')) return 0
  const all = (await idb(db.transaction('projects').objectStore('projects').getAll())) as any[]
  let n = 0
  for (const raw of all) {
    const images: Record<string, Blob> = {}
    const s = db.transaction('images').objectStore('images')
    const keys = (await idb(s.getAllKeys(IDBKeyRange.bound(`${raw.id}/`, `${raw.id}/￿`)))) as string[]
    for (const k of keys) {
      const b = (await idb(db.transaction('images').objectStore('images').get(k))) as Blob
      if (b) images[k.slice(raw.id.length + 1)] = b
    }
    await adopt({ ...raw, updatedAt: raw.updatedAt }, images)
    await idb(db.transaction('projects', 'readwrite').objectStore('projects').delete(raw.id))
    await idb(db.transaction('images', 'readwrite').objectStore('images').delete(IDBKeyRange.bound(`${raw.id}/`, `${raw.id}/￿`)))
    n++
  }
  db.close()
  return n
}

const noop = () => () => {}

// what the web store can do beyond the desktop's door: memory on this device (the screens use it when it is there)
export type Memory = {
  remembered?(): Promise<ProjectSummary[] | null>
  peek?(id: string): Project | null
  all?(): Project[]
  imageNow?(pid: string, file: string): string
}

export const webApi: Omit<ListApi, 'save'> & { save(p: Project): Promise<Project | null> } & Memory & { update: any } = {
  platform: 'web',
  // a picture already in this session's memory, or ''
  imageNow(pid: string, file: string) { return urls.get(`${pid}/${file}`) || '' },
  imageSrc(pid, file) {
    const key = `${pid}/${file}`
    const u = urls.get(key)
    if (u) return u
    return blobOf(pid, file).then((b) => {
      if (!b) return ''
      const url = URL.createObjectURL(b)
      urls.set(key, url)
      return url
    })
  },
  async list() {
    const rows = must(await sb.from('roarlist_projects').select('id, data, updated_at').order('updated_at', { ascending: false }))
    let all = (rows || []).map((r: any) => { const x = clean(r.data, r.id); seen(x, r.updated_at); return x })
    if (local.keys(PENDING()).length) {
      await sendPending(all)
      all = all.map((x) => pending(x.id) || full.get(x.id) || x)
    }
    full.clear()
    for (const x of all) full.set(x.id, pending(x.id) || x)
    keep()
    return [...full.values()].map(summary).sort((a, b) => b.updatedAt - a.updatedAt)
  },
  // the lists as this device last saw them (and what it typed since), for the first moment
  async remembered() {
    if (!me()) return null
    const kept = await idbGet<Project[]>(listsKey())
    if (!kept?.length) return null
    for (const x of kept) full.set(x.id, pending(x.id) || x)
    return [...full.values()].map(summary).sort((a, b) => b.updatedAt - a.updatedAt)
  },
  // a list already in memory, drawn at once while the cloud is asked
  peek(id: string) { return pending(id) || full.get(id) || null },
  all() { return [...full.values()] },
  async get(id) {
    const p = await get(id)
    if (p) sweep(p).catch(() => {})
    return pending(id) || p
  },
  async create(title) {
    const now = Date.now()
    const p: Project = { id: uid(), title, client: '', director: '', dop: '', date: '', aspect: '16:9', notes: '', scenes: [newScene(1)], createdAt: now, updatedAt: now }
    await save(p)
    return p
  },
  save,
  saveNow(p) { save(p).catch(() => {}) },
  async duplicate(id, title) {
    const src = await get(id)
    if (!src) throw new Error('not found')
    const copy = { ...src, id: uid(), title, createdAt: Date.now() }
    for (const f of imagesIn(src)) await sb.storage.from(BUCKET).copy(path(id, f), path(copy.id, f))
    await save(copy)
    return (await get(copy.id))!
  },
  async remove(id) {
    must(await sb.from('roarlist_projects').delete().eq('id', id))
    full.delete(id); keep(); local.del(PENDING() + id)
    const files = await listFiles(id)
    if (files.length) await sb.storage.from(BUCKET).remove(files.map((f) => path(id, f)))
    for (const f of files) idbDel(imgKey(`${id}/${f}`))
  },
  async saveImage(pid, bytes, ext) {
    const e = String(ext).toLowerCase().replace('jpeg', 'jpg')
    if (!/^(png|jpg|webp|gif)$/.test(e)) throw new Error('unsupported image')
    const name = `${uid()}.${e}`
    const blob = new Blob([bytes], { type: mimeOf(name) })
    await putImage(pid, name, blob)
    urls.set(`${pid}/${name}`, URL.createObjectURL(blob))
    return name
  },
  // the printed page goes into a hidden frame and the browser's print dialog makes the PDF
  async exportPdf(id, mode, labels) {
    const page = await pageFor(id, mode, labels, false)
    if (!page) return false
    const f = document.createElement('iframe')
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    f.srcdoc = page.html
    document.body.appendChild(f)
    await new Promise((ok) => { f.onload = ok })
    await new Promise((ok) => setTimeout(ok, 300))
    const title = document.title
    document.title = safeName(`${page.p.title}${mode === 'board' ? ' storyboard' : ''}`) // Chrome names the PDF after it
    f.contentWindow!.focus()
    f.contentWindow!.print()
    document.title = title
    setTimeout(() => f.remove(), 1000)
    return true
  },
  async exportHtml(id, mode, labels) {
    const page = await pageFor(id, mode, labels, true)
    if (!page) return false
    download(`${safeName(page.p.title)}.html`, page.html, 'text/html')
    return true
  },
  async exportFile(id) {
    const p = await get(id)
    if (!p) return false
    const images: Record<string, string> = {}
    for (const f of imagesIn(p)) { const b = await blobOf(id, f); if (b) images[f] = b64(await toDataUrl(b)) }
    download(`${safeName(p.title)}.roarlist`, JSON.stringify({ format: 'roarlist', version: 1, project: p, images }), 'application/json')
    return true
  },
  async importFile() {
    const f = await pickFile('.roarlist,application/json')
    return f ? unpack(await f.text()) : null
  },
  onMenu: noop,
  onOpened: noop,
  update: {
    state: async () => ({ status: 'idle', version: '', progress: 0 }),
    install: async () => false,
    on: noop,
  },
}

// settings follow the account
export async function loadAccountSettings() {
  const row = must(await sb.from('roarlist_settings').select('data').maybeSingle())
  return (row?.data || null) as Record<string, unknown> | null
}
export async function saveAccountSettings(data: unknown) {
  const updated = must(await sb.from('roarlist_settings').update({ data }).eq('id', me()).select('id'))
  if (!updated?.length) must(await sb.from('roarlist_settings').insert({ data }))
}
