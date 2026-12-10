// What a project read from disk, the browser or a file someone sent must look like: only what a project has,
// with the right types. Used by the desktop store and the web store alike.
import type { Project, Scene, Shot } from './api'
import { cleanPlan } from './plan'

// A lens is its focal length, nothing more (Alex, 10 Dec 2026: "the degrees and the T-stop are not needed on the lenses"):
// "25mm (84°), T4" -> "25mm", "100mm macro (18°), T4 (macro)" -> "100mm macro", "Zoom 25–250 εποχής, Zoom 25–250, T4" ->
// "Zoom 25–250 εποχής". Old lists are tidied as they load.
export function lensShort(v: string) {
  let s = String(v ?? '').replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*°\s*\)/g, '').replace(/\s*\d+(?:[.,]\d+)?\s*°/g, '')
  const parts: string[] = []
  for (let part of s.split(',')) {
    if (/^\s*T\s*\d/i.test(part)) break // the T-stop and whatever follows it
    part = part.replace(/(^|\s)T\s*\d+(?:[.,]\d+)?\b.*$/i, '').trim()
    if (part && !parts.some((x) => x.toLowerCase().includes(part.toLowerCase()))) parts.push(part)
  }
  return parts.join(', ').replace(/\s+/g, ' ').trim()
}

export const IMG = /^[a-z0-9-]{8,40}\.(png|jpe?g|webp|gif)$/

export const newShot = (): Shot => ({ id: crypto.randomUUID(), size: '', angle: '', move: '', lens: '', description: '', cast: '', duration: 0, notes: '', image: '', done: false })
export const newScene = (n: number): Scene => ({ id: crypto.randomUUID(), number: String(n), heading: '', shots: [newShot()] })

// every picture a project uses: the shots' frames, the floor plans' pictures and recce photos
export const imagesOf = (p: Project) => [...new Set(p.scenes.flatMap((sc) => [...sc.shots.map((s) => s.image), sc.plan?.image || '', ...(sc.plan?.photos || [])]).filter(Boolean))]

const script = (raw: any) => {
  if (!Array.isArray(raw)) return {}
  const s = (x: any, n: number) => (typeof x === 'string' ? x.slice(0, n) : '')
  return { script: raw.slice(0, 200).map((p: any, i: number) => ({
    id: s(p?.id, 60) || `p${i + 1}`, text: s(p?.text, 6000),
    shots: (Array.isArray(p?.shots) ? p.shots : typeof p?.shots === 'string' ? p.shots.split(/[\s,]+/) : []).map((x: any) => s(String(x ?? ''), 12).trim()).filter(Boolean).slice(0, 60),
    done: !!p?.done,
  })) }
}
const plan = (raw: any) => { const pl = cleanPlan(raw, (f) => IMG.test(f)); return pl ? { plan: pl } : {} }

// whatever comes from disk or a file someone sent: keep only what a project has, with the right types
export function clean(raw: any, id: string): Project {
  const str = (x: any) => (typeof x === 'string' ? x : '')
  const shots = (a: any): Shot[] => (Array.isArray(a) ? a : []).map((s: any) => ({
    id: str(s?.id) || crypto.randomUUID(), size: str(s?.size), angle: str(s?.angle), move: str(s?.move), lens: lensShort(str(s?.lens)),
    description: str(s?.description), cast: str(s?.cast), duration: Math.max(0, Number(s?.duration) || 0), notes: str(s?.notes),
    image: IMG.test(str(s?.image)) ? s.image : '', done: !!s?.done,
  }))
  return {
    id, title: str(raw?.title), client: str(raw?.client), director: str(raw?.director), dop: str(raw?.dop),
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(raw?.date)) ? raw.date : '', aspect: str(raw?.aspect) || '16:9', notes: str(raw?.notes),
    scenes: (Array.isArray(raw?.scenes) ? raw.scenes : []).map((sc: any) => ({ id: str(sc?.id) || crypto.randomUUID(), number: str(sc?.number), heading: str(sc?.heading), shots: shots(sc?.shots), ...plan(sc?.plan), ...script(sc?.script) })),
    order: (Array.isArray(raw?.order) ? raw.order : []).filter((x: any) => typeof x === 'string'),
    createdAt: Number(raw?.createdAt) || Date.now(), updatedAt: Number(raw?.updatedAt) || Date.now(),
  }
}

