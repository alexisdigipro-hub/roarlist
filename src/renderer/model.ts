// Small pure helpers the screens use to change a project (each returns a new project, nothing is mutated).
import type { Project, Scene, ScriptPara, Shot } from '../shared/api'
import { caps } from '../shared/caps'

export const uid = () => crypto.randomUUID()
export const newShot = (from?: Partial<Shot>): Shot => ({
  id: uid(), size: '', angle: '', move: '', lens: from?.lens || '', description: '', cast: '', duration: 0, notes: '', image: '', done: false,
})
export const newScene = (number: string): Scene => ({ id: uid(), number, heading: '', shots: [newShot()] })

export const mapScene = (p: Project, sceneId: string, fn: (s: Scene) => Scene): Project =>
  ({ ...p, scenes: p.scenes.map((sc) => (sc.id === sceneId ? fn(sc) : sc)) })

export const mapShot = (p: Project, shotId: string, fn: (s: Shot) => Shot): Project =>
  ({ ...p, scenes: p.scenes.map((sc) => (sc.shots.some((s) => s.id === shotId) ? { ...sc, shots: sc.shots.map((s) => (s.id === shotId ? fn(s) : s)) } : sc)) })

export function addShot(p: Project, sceneId: string, afterId?: string): [Project, string] {
  const sc = p.scenes.find((x) => x.id === sceneId)
  if (!sc) return [p, '']
  const i = afterId ? sc.shots.findIndex((s) => s.id === afterId) : sc.shots.length - 1
  const prev = sc.shots[i]
  const shot = newShot(prev)
  const shots = [...sc.shots]
  shots.splice(i + 1, 0, shot)
  return [mapScene(p, sceneId, (x) => ({ ...x, shots })), shot.id]
}

export const removeShot = (p: Project, shotId: string): Project =>
  ({ ...p, scenes: p.scenes.map((sc) => ({ ...sc, shots: sc.shots.filter((s) => s.id !== shotId) })) })

// the next scene number after the last one that is a plain number
export function nextSceneNumber(p: Project) {
  const nums = p.scenes.map((s) => parseInt(s.number, 10)).filter((n) => !isNaN(n))
  return String(nums.length ? Math.max(...nums) + 1 : p.scenes.length + 1)
}

export function moveShot(p: Project, shotId: string, toScene: string, toIndex: number): Project {
  let shot: Shot | undefined
  let fromScene = ''
  let fromIndex = -1
  for (const sc of p.scenes) {
    const i = sc.shots.findIndex((s) => s.id === shotId)
    if (i >= 0) { shot = sc.shots[i]; fromScene = sc.id; fromIndex = i }
  }
  if (!shot) return p
  // dropping below itself in the same scene: the gap it leaves shifts the target up by one
  if (fromScene === toScene && fromIndex < toIndex) toIndex--
  const out = removeShot(p, shotId)
  return mapScene(out, toScene, (sc) => {
    const shots = [...sc.shots]
    shots.splice(Math.max(0, Math.min(toIndex, shots.length)), 0, shot!)
    return { ...sc, shots }
  })
}

export function moveScene(p: Project, sceneId: string, by: number): Project {
  const i = p.scenes.findIndex((s) => s.id === sceneId)
  const j = i + by
  if (i < 0 || j < 0 || j >= p.scenes.length) return p
  const scenes = [...p.scenes]
  ;[scenes[i], scenes[j]] = [scenes[j], scenes[i]]
  return { ...p, scenes }
}

// "1:30", "90", "1.30", "1m30" all mean ninety seconds
export function parseDur(s: string): number {
  const v = s.trim()
  if (!v) return 0
  const m = /^(\d+)\s*[:.m]\s*(\d{1,2})\s*s?$/.exec(v)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  const n = parseFloat(v)
  return isFinite(n) && n > 0 ? Math.round(n) : 0
}

const OK = /^image\/(png|jpeg|webp|gif)$/
const MAX = 2400

// a dropped or pasted picture, made a sensible size (big photos are scaled to 2400px, kept as JPEG) and saved to the project
export async function ingestImage(projectId: string, file: Blob): Promise<string> {
  if (!OK.test(file.type)) throw new Error('type')
  let blob: Blob = file
  let ext = file.type.split('/')[1].replace('jpeg', 'jpg')
  if (file.type !== 'image/gif') {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
    if (scale < 1 || file.size > 3e6) {
      const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale))
      const g = c.getContext('2d')!
      g.fillStyle = '#fff' // transparent PNG sketches stay readable as JPEG
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(bmp, 0, 0, c.width, c.height)
      blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
      ext = 'jpg'
    }
    bmp.close()
  }
  return window.roarlist.saveImage(projectId, await blob.arrayBuffer(), ext)
}

/* RoarSet (Alex, 11 Dec 2026: RoarWriter and RoarList under one roof): a RoarWriter script made into a shot list,
   or brought up to date in the list made from it before. Every scene heading becomes a scene (its number as the
   script prints it), its lines become the scene's script paragraphs: an action on its own, a name with its
   parenthetical and dialogue together, set as On set reads a screenplay. Nothing already planned is lost: a scene
   keeps its shots, plan and order (found again by the heading's id), a paragraph keeps its ticks and its shots
   (found again by its words), and a scene the script no longer has stays at the end with what was planned in it. */
export type WriterScript = { id: string; title: string; els: { id: string; t: string; x: string }[]; numbers?: Record<string, string> }

const writerParas = (els: WriterScript['els']) => {
  const out: string[] = []
  for (let i = 0; i < els.length; i++) {
    const e = els[i], x = (e.x || '').trim()
    if (!x) continue
    if (e.t === 'character') {
      const lines = [caps(x)]
      while (i + 1 < els.length && ['paren', 'dialogue', 'lyric'].includes(els[i + 1].t)) {
        const n = els[++i], y = (n.x || '').trim()
        if (y) lines.push(n.t === 'paren' && !/^\(/.test(y) ? `(${y})` : y)
      }
      out.push(lines.join('\n'))
    } else if (e.t === 'transition') continue
    else out.push(x)
  }
  return out
}

export function fromScript(ws: WriterScript, base: Project): Project {
  const heads = ws.els.map((e, i) => [e, i] as const).filter(([e]) => e.t === 'scene' || e.t === 'page')
  const bySrc = new Map(base.scenes.filter((sc) => sc.src).map((sc) => [sc.src!, sc]))
  // a list that was planned before it knew the script: its scenes are matched in order the first time
  const loose = base.writer ? [] : base.scenes.filter((sc) => !sc.src)
  const used = new Set<string>()
  const scenes: Scene[] = heads.map(([h, at], k) => {
    const next = heads[k + 1]?.[1] ?? ws.els.length
    const texts = writerParas(ws.els.slice(at + 1, next))
    const was = bySrc.get(h.id) || loose[k]
    if (was) used.add(was.id)
    const old = new Map((was?.script || []).map((p) => [p.text.trim(), p]))
    const script: ScriptPara[] = texts.map((text) => {
      const p = old.get(text)
      if (p) { old.delete(text); return p }
      return { id: uid(), text, shots: [], done: false }
    })
    const heading = caps((h.x || '').trim())
    const number = ws.numbers?.[h.id] || String(k + 1)
    if (was) return { ...was, src: h.id, number, heading, script }
    return { ...newScene(number), src: h.id, heading, script }
  })
  // what was planned in scenes the script no longer has is kept, after the rest
  const kept = base.scenes.filter((sc) => !used.has(sc.id) && (sc.shots.some((s) => s.description || s.image || s.size) || sc.plan))
  return { ...base, title: base.title || ws.title, writer: ws.id, scenes: [...scenes, ...kept], updatedAt: Date.now() }
}
