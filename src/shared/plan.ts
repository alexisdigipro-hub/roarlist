// The floor plan's drawing: the marks (cameras with what they see, lights with their beam in the colour of their
// Kelvin, actors, props, notes) as one SVG, laid over the plan's picture. The same drawing is on the screen, where
// each mark is picked and dragged by its data-item, and in the PDF.
import type { Plan, PlanItem, PlanKind } from './api'

export const KINDS: PlanKind[] = ['camera', 'light', 'actor', 'prop', 'note']
export const ROLES = ['key', 'fill', 'back', 'practical', 'ambience', 'bounce', 'negative']
export const KELVINS = [1900, 2700, 3200, 4300, 5600, 6500]

export const W = 1000 // the drawing is 1000 wide; its height follows the picture
export const planHeight = (r: number) => Math.round(W / (r > 0.2 && r < 5 ? r : 4 / 3))

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const num = (x: unknown, d = 0) => (typeof x === 'number' && isFinite(x) ? x : typeof x === 'string' && x.trim() && isFinite(Number(x)) ? Number(x) : d)
const str = (x: unknown, n = 2000) => (typeof x === 'string' ? x.slice(0, n) : x == null ? '' : String(x).slice(0, n))
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export const newItem = (kind: PlanKind, x = 0.5, y = 0.5, from: Partial<PlanItem> = {}): PlanItem => ({
  id: crypto.randomUUID(), kind, x, y, rot: 0, label: '', shots: [], lens: '', height: '', fixture: '', kelvin: kind === 'light' ? 5600 : 0,
  power: '', role: kind === 'light' ? 'key' : '', beam: 0, notes: '', ...from,
})
export const emptyPlan = (): Plan => ({ image: '', block: '', ratio: 4 / 3, photos: [], items: [], notes: '' })

// whatever comes from disk, the cloud or the connector: only what a plan has, with the right types
export function cleanPlan(raw: any, isImg: (f: string) => boolean): Plan | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 300).map((it: any, i: number): PlanItem => {
    const kind = (KINDS as string[]).includes(it?.kind) ? it.kind : 'note'
    return {
      id: str(it?.id, 60) || `m${i + 1}`, kind,
      x: clamp(num(it?.x, 0.5), 0, 1), y: clamp(num(it?.y, 0.5), 0, 1), rot: ((num(it?.rot) % 360) + 360) % 360,
      label: str(it?.label, 60), shots: (Array.isArray(it?.shots) ? it.shots : typeof it?.shots === 'string' ? it.shots.split(/[\s,]+/) : []).map((x: any) => str(x, 12).trim()).filter(Boolean).slice(0, 60),
      lens: str(it?.lens, 60), height: str(it?.height, 40), fixture: str(it?.fixture, 120), kelvin: clamp(Math.round(num(it?.kelvin)), 0, 20000), power: str(it?.power, 80),
      role: str(it?.role, 30), beam: clamp(num(it?.beam), 0, 180), notes: str(it?.notes, 1000),
    }
  })
  const image = isImg(str(raw.image)) ? raw.image : ''
  const photos = (Array.isArray(raw.photos) ? raw.photos : []).filter((f: any) => typeof f === 'string' && isImg(f)).slice(0, 60)
  const ratio = num(raw.ratio, 4 / 3)
  return { image, block: str(raw.block, 80), ratio: ratio > 0.2 && ratio < 5 ? ratio : 4 / 3, photos, items, notes: str(raw.notes, 4000) }
}

// the light a lamp gives, as a colour (Tanner Helland's fit of the black body curve)
export function kelvinColor(k: number) {
  if (!k) return '#ffd27a'
  const t = clamp(k, 1000, 15000) / 100
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592)
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492)
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  const h = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

// what a lens sees across, on a Super 35 sensor (24.9mm wide): 35mm -> 39°
export function lensAngle(lens: string) {
  const m = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(lens || '') || /^\s*(\d+(?:[.,]\d+)?)\s*$/.exec(lens || '')
  const f = m ? Number(m[1].replace(',', '.')) : 0
  return f > 4 && f < 1200 ? Math.round((2 * Math.atan(24.9 / (2 * f)) * 180) / Math.PI) : 0
}

export const beamOf = (it: PlanItem) => it.beam || (it.kind === 'camera' ? lensAngle(it.lens) || 50 : it.kind === 'light' ? 40 : 0)

// ── The drawing ──────────────────────────────────────────────────────────────────────────────────────────────
// Read like a lighting plot (Alex, 10 Dec 2026: "make it professional, like the programs they plan lights in, and
// make it say what it says"): every fixture drawn as what it is (fresnel, soft box, panel, tube, practical, bounce,
// flag), its beam a soft cone in the colour of its Kelvin, each camera with its field of view and the shots it
// takes, actors with where they look, and every mark named on a tag that is placed so that no two tags overlap,
// tied to its mark with a thin leader when it had to move away. Symbols and text keep their size on screen
// whatever the size of the plan: `scale` is how many drawing units one screen pixel is (1000 / the width in px).

export type Fixture = 'fresnel' | 'soft' | 'panel' | 'tube' | 'practical' | 'bounce' | 'flag'
export const FIXTURES: Fixture[] = ['fresnel', 'soft', 'panel', 'tube', 'practical', 'bounce', 'flag']

// what the fixture is, from its name (and its role when the name says nothing)
export function fixtureOf(it: Pick<PlanItem, 'fixture' | 'role' | 'label'>): Fixture {
  const f = `${it.fixture || ''}`.toLowerCase()
  if (it.role === 'negative' || /flag|floppy|negative|μαύρο πανί|duvetyne/.test(f)) return 'flag'
  if (it.role === 'bounce' || /bounce|ultrabounce|poly|reflector|αντανακλ|φελιζολ/.test(f)) return 'bounce'
  if (it.role === 'practical') return 'practical'
  if (/fresnel|par ?64|followspot|hmi|m18|m40|\bspot/.test(f)) return 'fresnel'
  if (/tube|titan|helios|astera|pavo|σωλήν|strip/.test(f)) return 'tube'
  if (/dome|softbox|lantern|chimera|china|space ?light|soft|σοφτ|μπαλόνι|grid cloth|diffusion|8x8|6x6|12x12|20x20|frame|butterfly|silk/.test(f)) return 'soft'
  if (/panel|skypanel|litemat|nova|gemini|vortex|πάνελ/.test(f)) return 'panel'
  if (/practical|πρακτικ|bulb|crt|τηλεόρασ|\btv\b|neon|πυρακτ|λάμπα/.test(f)) return 'practical'
  return 'fresnel'
}

const esc2 = esc
let seq = 0
const r1 = (n: number) => (Math.round(n * 10) / 10).toString()
const rad = (d: number) => (d * Math.PI) / 180

// a cone pointing up from 0,0: how far, how wide
function wedge(len: number, deg: number) {
  const a = rad(Math.min(deg, 170) / 2)
  const x = Math.sin(a) * len, y = -Math.cos(a) * len
  return `M0 0 L${r1(-x)} ${r1(y)} A${r1(len)} ${r1(len)} 0 0 1 ${r1(x)} ${r1(y)} Z`
}

export const CAMERA_INK = '#ff5a4e'
const ACTOR_INK = '#4aa3ff'
const PROP_INK = '#b9ad98'
const NOTE_INK = '#ffd166'
const FONT = "Inter, 'SF Pro Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace"

export const ROLE_SHORT: Record<string, string> = { key: 'KEY', fill: 'FILL', back: 'BACK', practical: 'PRAC', ambience: 'AMB', bounce: 'BNC', negative: 'NEG' }

// the fixture itself, pointing up, `u` units to a screen pixel
function fixtureBody(type: Fixture, c: string, u: number) {
  const s = (n: number) => r1(n * u)
  const line = `stroke="#0d0f12" stroke-width="${s(1.5)}" stroke-linejoin="round"`
  switch (type) {
    case 'fresnel': // a lamp head with its lens at the front and barn doors open
      return `<path d="M${s(-8)} ${s(9)} L${s(-10)} ${s(-6)} L${s(10)} ${s(-6)} L${s(8)} ${s(9)} Z" fill="#20242b" ${line}/>
        <rect x="${s(-10)}" y="${s(-9)}" width="${s(20)}" height="${s(4)}" rx="${s(1)}" fill="${c}" ${line}/>
        <path d="M${s(-10)} ${s(-9)} L${s(-16)} ${s(-17)} M${s(10)} ${s(-9)} L${s(16)} ${s(-17)}" stroke="#e8eaed" stroke-width="${s(2)}" stroke-linecap="round"/>`
    case 'soft': // a soft box: deep body, wide diffusion
      return `<path d="M${s(-6)} ${s(9)} L${s(-14)} ${s(-6)} L${s(14)} ${s(-6)} L${s(6)} ${s(9)} Z" fill="#20242b" ${line}/>
        <rect x="${s(-15)}" y="${s(-10)}" width="${s(30)}" height="${s(5)}" rx="${s(2.5)}" fill="${c}" ${line}/>`
    case 'panel':
      return `<rect x="${s(-15)}" y="${s(-5)}" width="${s(30)}" height="${s(10)}" rx="${s(1.5)}" fill="#20242b" ${line}/>
        <rect x="${s(-13)}" y="${s(-5)}" width="${s(26)}" height="${s(3.5)}" fill="${c}"/>
        <path d="M${s(-9)} ${s(1.5)}h${s(18)}" stroke="#4b525c" stroke-width="${s(1)}"/>`
    case 'tube':
      return `<rect x="${s(-19)}" y="${s(-3.5)}" width="${s(38)}" height="${s(7)}" rx="${s(3.5)}" fill="${c}" ${line}/>
        <path d="M${s(-15)} 0h${s(30)}" stroke="#fff" stroke-opacity=".7" stroke-width="${s(1.2)}"/>`
    case 'practical': // a bulb with its glow lines
      return `<circle r="${s(7)}" fill="${c}" ${line}/>
        <path d="${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const x = Math.sin(rad(a)), y = -Math.cos(rad(a)); return `M${s(x * 10)} ${s(y * 10)}L${s(x * 14)} ${s(y * 14)}` }).join('')}" stroke="${c}" stroke-width="${s(1.8)}" stroke-linecap="round"/>`
    case 'bounce':
      return `<rect x="${s(-17)}" y="${s(-2.5)}" width="${s(34)}" height="${s(5)}" rx="${s(1)}" fill="#f4f1ea" ${line}/>
        <path d="M${s(-17)} ${s(5)}h${s(34)}" stroke="#8a8f98" stroke-width="${s(1)}" stroke-dasharray="${s(2)} ${s(2)}"/>`
    case 'flag':
      return `<rect x="${s(-16)}" y="${s(-3)}" width="${s(32)}" height="${s(6)}" rx="${s(1)}" fill="#050506" stroke="#8a8f98" stroke-width="${s(1.2)}"/>`
  }
}

// how far a beam reaches, in drawing units
const REACH: Record<Fixture, number> = { fresnel: 230, soft: 170, panel: 170, tube: 120, practical: 80, bounce: 130, flag: 0 }

type Tag = { id: string; x: number; y: number; w: number; h: number; ax: number; ay: number; r: number; title: string; sub: string; ink: string; kind: PlanKind; prefer: number }

function mark(it: PlanItem, H: number, u: number, selected: boolean, n: number, no: number, pre: string, defs: string[]) {
  const x = it.x * W, y = it.y * H
  const s = (k: number) => r1(k * u)
  let under = '', body = '', r = 14 * u
  let title = it.label, sub = '', ink = '#e8eaed'
  if (it.kind === 'camera') {
    const fov = beamOf(it), len = 300
    const a = rad(Math.min(fov, 170) / 2)
    const lx = Math.sin(a) * len, ly = -Math.cos(a) * len
    under = `<path d="${wedge(len, fov)}" fill="url(#${pre}c${n})"/>
      <path d="M${r1(-lx)} ${r1(ly)} L0 0 L${r1(lx)} ${r1(ly)}" fill="none" stroke="${CAMERA_INK}" stroke-opacity=".5" stroke-width="${s(1.1)}"/>
      <path d="M0 0 L0 ${r1(-len * 0.92)}" stroke="${CAMERA_INK}" stroke-opacity=".5" stroke-width="${s(1)}" stroke-dasharray="${s(5)} ${s(4)}"/>`
    defs.push(`<radialGradient id="${pre}c${n}" cx="0" cy="0" r="${len}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${CAMERA_INK}" stop-opacity=".22"/><stop offset="1" stop-color="${CAMERA_INK}" stop-opacity="0"/></radialGradient>`)
    body = `<rect x="${s(-11)}" y="${s(-6)}" width="${s(22)}" height="${s(17)}" rx="${s(3)}" fill="${CAMERA_INK}" stroke="#0d0f12" stroke-width="${s(1.5)}"/>
      <path d="M${s(-6)} ${s(-6)} L${s(-9)} ${s(-14)} L${s(9)} ${s(-14)} L${s(6)} ${s(-6)} Z" fill="#14161a" stroke="#0d0f12" stroke-width="${s(1.2)}"/>
      <circle cx="${s(-5)}" cy="${s(13)}" r="${s(3.4)}" fill="#14161a"/><circle cx="${s(5)}" cy="${s(13)}" r="${s(3.4)}" fill="#14161a"/>`
    title = `CAM ${it.label || '·'}${it.shots.length ? `  ${it.shots.join(' ')}` : ''}`
    sub = [it.lens, it.height].filter(Boolean).join(' · ')
    ink = CAMERA_INK
  } else if (it.kind === 'light') {
    const c = kelvinColor(it.kelvin)
    const type = fixtureOf(it)
    const reach = REACH[type]
    if (type === 'practical') {
      defs.push(`<radialGradient id="${pre}l${n}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`)
      under = `<circle r="${reach}" fill="url(#${pre}l${n})"/>`
    } else if (reach) {
      defs.push(`<radialGradient id="${pre}l${n}" cx="0" cy="0" r="${reach}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity="${type === 'bounce' ? '.3' : '.5'}"/><stop offset=".55" stop-color="${c}" stop-opacity="${type === 'bounce' ? '.12' : '.2'}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`)
      under = `<path d="${wedge(reach, beamOf(it))}" fill="url(#${pre}l${n})"/>`
    }
    body = fixtureBody(type, c, u)
    r = (type === 'tube' ? 19 : type === 'practical' ? 12 : 16) * u
    title = it.label || '·'
    sub = [it.kelvin ? `${it.kelvin}K` : '', it.power, ROLE_SHORT[it.role] || ''].filter(Boolean).join(' · ')
    ink = type === 'flag' ? '#8a8f98' : c
  } else if (it.kind === 'actor') {
    body = `<ellipse rx="${s(14)}" ry="${s(7)}" fill="#1b3350" stroke="${ACTOR_INK}" stroke-width="${s(1.5)}"/>
      <circle r="${s(7)}" fill="${ACTOR_INK}" stroke="#0d0f12" stroke-width="${s(1.5)}"/>
      <path d="M${s(-4)} ${s(-9)} L0 ${s(-17)} L${s(4)} ${s(-9)} Z" fill="${ACTOR_INK}"/>
      <path d="M0 ${s(-17)} L0 ${s(-34)}" stroke="${ACTOR_INK}" stroke-width="${s(1.2)}" stroke-dasharray="${s(2)} ${s(3)}"/>`
    ink = ACTOR_INK
    r = 15 * u
  } else if (it.kind === 'prop') {
    body = `<rect x="${s(-11)}" y="${s(-11)}" width="${s(22)}" height="${s(22)}" rx="${s(3)}" fill="#2a2621" fill-opacity=".85" stroke="${PROP_INK}" stroke-width="${s(1.4)}" stroke-dasharray="${s(3)} ${s(2)}"/>`
    ink = PROP_INK
    r = 13 * u
  } else {
    body = `<circle r="${s(10)}" fill="${NOTE_INK}" stroke="#0d0f12" stroke-width="${s(1.5)}"/><text y="${s(4)}" text-anchor="middle" style="font: 700 ${s(11)}px ${FONT}; fill: #111;">${no}</text>`
    title = (it.label || it.notes).slice(0, 48)
    ink = NOTE_INK
    r = 11 * u
  }
  const ring = selected ? `<circle r="${r1(r + 7 * u)}" fill="none" stroke="#fff" stroke-width="${s(1.6)}" stroke-dasharray="${s(4)} ${s(3)}"/>` : ''
  const turn = it.kind === 'note' || it.kind === 'prop' ? '' : ` transform="rotate(${r1(it.rot)})"`
  const tag: Tag | null = title || sub ? { id: it.id, x: 0, y: 0, w: 0, h: 0, ax: x, ay: y, r, title, sub, ink, kind: it.kind, prefer: it.kind === 'prop' || it.kind === 'note' ? 180 : (it.rot + 180) % 360 } : null
  return {
    under: under ? `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(it.rot)})" pointer-events="none">${under}</g>` : '',
    over: `<g data-item="${esc2(it.id)}" class="pm pm-${it.kind}${selected ? ' on' : ''}" transform="translate(${r1(x)} ${r1(y)})"><circle r="${r1(r + 4 * u)}" fill="transparent"/><g${turn}>${body}</g>${ring}</g>`,
    tag,
  }
}

// rough width of a line of text, in units
const textW = (t: string, px: number, u: number, mono = false) => [...t].reduce((a, ch) => a + (/[\sA-Z0-9·]/.test(ch) ? (mono ? 0.62 : 0.62) : 0.56), 0) * px * u

// tags placed one by one: near their mark, away from where it points, never on another tag or a mark
function placeTags(tags: Tag[], H: number, u: number) {
  const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const placed: { x: number; y: number; w: number; h: number }[] = []
  const marks = tags.map((t) => ({ x: t.ax - t.r, y: t.ay - t.r, w: t.r * 2, h: t.r * 2 }))
  const order = [...tags].sort((a, b) => (a.kind === 'camera' ? 0 : a.kind === 'light' ? 1 : 2) - (b.kind === 'camera' ? 0 : b.kind === 'light' ? 1 : 2))
  for (const t of order) {
    const pad = 6 * u
    t.w = Math.max(textW(t.title, 11.5, u), t.sub ? textW(t.sub, 10.5, u) : 0) + pad * 2 + 4 * u
    t.h = (t.sub ? 32 : 19) * u
    let best: { x: number; y: number; cost: number } | null = null
    for (const dist of [8, 22, 42, 70, 105]) {
      for (let k = 0; k < 16; k++) {
        const ang = t.prefer + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 22.5
        const dx = Math.sin(rad(ang)), dy = -Math.cos(rad(ang))
        const d = t.r + dist * u
        // the tag's nearest corner/edge sits at distance d in that direction
        const cx = t.ax + dx * (d + t.w / 2 * Math.abs(dx)), cy = t.ay + dy * (d + t.h / 2 * Math.abs(dy))
        const b = { x: cx - t.w / 2, y: cy - t.h / 2, w: t.w, h: t.h }
        let cost = dist * 0.6 + Math.ceil(k / 2) * 2
        if (b.x < 2 || b.y < 2 || b.x + b.w > W - 2 || b.y + b.h > H - 2) cost += 1000
        for (const p of placed) if (hit(b, p)) cost += 500
        for (const m of marks) if (hit(b, m)) cost += 300
        if (!best || cost < best.cost) best = { x: b.x, y: b.y, cost }
      }
      if (best && best.cost < 300) break
    }
    t.x = best!.x
    t.y = best!.y
    placed.push({ x: t.x - 3 * u, y: t.y - 3 * u, w: t.w + 6 * u, h: t.h + 6 * u })
  }
}

function tagSvg(t: Tag, u: number) {
  const s = (k: number) => r1(k * u)
  // a leader from the mark's edge to the nearest point of the tag, when the tag is not right beside it
  const nx = Math.max(t.x, Math.min(t.ax, t.x + t.w)), ny = Math.max(t.y, Math.min(t.ay, t.y + t.h))
  const dx = nx - t.ax, dy = ny - t.ay, dd = Math.hypot(dx, dy)
  const leader = dd > t.r + 14 * u
    ? `<path d="M${r1(t.ax + (dx / dd) * (t.r + 2 * u))} ${r1(t.ay + (dy / dd) * (t.r + 2 * u))} L${r1(nx)} ${r1(ny)}" stroke="${t.ink}" stroke-opacity=".8" stroke-width="${s(1)}"/><circle cx="${r1(nx)}" cy="${r1(ny)}" r="${s(1.8)}" fill="${t.ink}"/>`
    : ''
  const lx = t.x + 9 * u
  return `<g data-item="${esc2(t.id)}" class="pm-tag">${leader}
    <rect x="${r1(t.x)}" y="${r1(t.y)}" width="${r1(t.w)}" height="${r1(t.h)}" rx="${s(4)}" fill="#0e1014" fill-opacity=".9" stroke="${t.ink}" stroke-opacity=".55" stroke-width="${s(1)}"/>
    <rect x="${r1(t.x)}" y="${r1(t.y)}" width="${s(3)}" height="${r1(t.h)}" rx="${s(1.5)}" fill="${t.ink}"/>
    <text x="${r1(lx)}" y="${r1(t.y + 13.5 * u)}" style="font: 650 ${s(11.5)}px ${FONT}; fill: #f2f3f5; letter-spacing: .01em;">${esc2(t.title)}</text>
    ${t.sub ? `<text x="${r1(lx)}" y="${r1(t.y + 26.5 * u)}" style="font: 500 ${s(10.5)}px ${FONT}; font-variant-numeric: tabular-nums; fill: #aeb4bd;">${esc2(t.sub)}</text>` : ''}
  </g>`
}

// the whole drawing; show: which kinds are drawn (all by default); scale: drawing units per screen pixel
export function planSvg(plan: Plan, opts: { selected?: string; show?: PlanKind[]; grid?: boolean; scale?: number; tags?: boolean } = {}) {
  const H = planHeight(plan.ratio)
  const u = Math.min(6, Math.max(0.6, opts.scale || 1.25))
  const show = opts.show || KINDS
  let no = 0
  const pre = `p${++seq}`
  const defs: string[] = []
  const items = plan.items.filter((it) => show.includes(it.kind))
  const drawn = items
    // lights and cameras over actors over props; notes on top
    .sort((a, b) => ['prop', 'actor', 'light', 'camera', 'note'].indexOf(a.kind) - ['prop', 'actor', 'light', 'camera', 'note'].indexOf(b.kind))
    .map((it, i) => mark(it, H, u, it.id === opts.selected, i, it.kind === 'note' ? ++no : 0, pre, defs))
  const tags = drawn.map((d) => d.tag).filter(Boolean) as Tag[]
  if (opts.tags !== false) placeTags(tags, H, u)
  const g = 50
  const grid = `<defs><pattern id="${pre}g" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><path d="M${g} 0H0V${g}" fill="none" stroke="#9fb3c8" stroke-opacity="${opts.grid ? '.16' : '.07'}" stroke-width="${r1(u)}"/></pattern>${defs.join('')}</defs><rect width="${W}" height="${H}" fill="url(#${pre}g)"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${drawn.map((d) => d.under).join('')}${drawn.map((d) => d.over).join('')}${opts.tags !== false ? tags.map((t) => tagSvg(t, u)).join('') : ''}</svg>`
}

// one symbol on its own, for the legend: a fixture type, a camera, an actor
export function symbolSvg(what: Fixture | 'camera' | 'actor' | 'prop' | 'note', k = 3200) {
  const u = 1
  if (what === 'camera') return `<svg viewBox="-20 -20 40 40" width="30" height="30"><rect x="-11" y="-6" width="22" height="17" rx="3" fill="${CAMERA_INK}" stroke="#0d0f12" stroke-width="1.5"/><path d="M-6 -6 L-9 -14 L9 -14 L6 -6 Z" fill="#14161a"/></svg>`
  if (what === 'actor') return `<svg viewBox="-20 -20 40 40" width="30" height="30"><ellipse rx="14" ry="7" fill="#1b3350" stroke="${ACTOR_INK}" stroke-width="1.5"/><circle r="7" fill="${ACTOR_INK}"/><path d="M-4 -9 L0 -17 L4 -9 Z" fill="${ACTOR_INK}"/></svg>`
  if (what === 'prop') return `<svg viewBox="-20 -20 40 40" width="30" height="30"><rect x="-11" y="-11" width="22" height="22" rx="3" fill="#2a2621" stroke="${PROP_INK}" stroke-width="1.4" stroke-dasharray="3 2"/></svg>`
  if (what === 'note') return `<svg viewBox="-20 -20 40 40" width="30" height="30"><circle r="10" fill="${NOTE_INK}"/><text y="4" text-anchor="middle" style="font: 700 11px ${FONT}; fill: #111;">1</text></svg>`
  return `<svg viewBox="-22 -22 44 44" width="30" height="30">${fixtureBody(what, kelvinColor(k), u)}</svg>`
}
