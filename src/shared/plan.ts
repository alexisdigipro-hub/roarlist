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

// a wedge pointing up from 0,0: how far, how wide
function wedge(len: number, deg: number) {
  const a = (Math.min(deg, 170) / 2) * (Math.PI / 180)
  const x = Math.sin(a) * len, y = -Math.cos(a) * len
  return `M0 0 L${-x.toFixed(1)} ${y.toFixed(1)} A${len} ${len} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Z`
}

export const CAMERA_INK = '#ff6b57'
const FONT = "Jost, Futura, 'Avenir Next', 'Segoe UI', Helvetica, Arial, sans-serif"
const LABEL = `font: 600 15px ${FONT}; paint-order: stroke; stroke: rgba(10,10,12,.8); stroke-width: 3px; stroke-linejoin: round; fill: #fff;`
const SMALL = `font: 500 12px ${FONT}; paint-order: stroke; stroke: rgba(10,10,12,.8); stroke-width: 2.5px; stroke-linejoin: round; fill: #fff;`

function mark(it: PlanItem, selected: boolean, i: number) {
  const x = (it.x * W).toFixed(1)
  const sel = selected ? '<circle r="30" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/>' : ''
  let body = ''
  let under = ''
  if (it.kind === 'camera') {
    body = `<path d="${wedge(150, beamOf(it))}" fill="${CAMERA_INK}" fill-opacity=".16" stroke="${CAMERA_INK}" stroke-opacity=".55" stroke-width="1.5"/>
      <rect x="-14" y="-9" width="28" height="22" rx="4" fill="${CAMERA_INK}" stroke="#fff" stroke-width="2"/>
      <path d="M-8 -9 L-11 -19 L11 -19 L8 -9 Z" fill="#fff"/>`
    under = [it.lens, it.height, it.shots.join(' ')].filter(Boolean).join(' · ')
  } else if (it.kind === 'light') {
    const c = kelvinColor(it.kelvin)
    const negative = it.role === 'negative'
    body = `${negative ? '' : `<path d="${wedge(130, beamOf(it))}" fill="${c}" fill-opacity=".22" stroke="${c}" stroke-opacity=".6" stroke-width="1.5"/>`}
      <rect x="-13" y="-8" width="26" height="16" rx="3" fill="${negative ? '#111' : c}" stroke="#fff" stroke-width="2"/>
      <path d="M-13 -8 L-17 -14 L17 -14 L13 -8" fill="none" stroke="#fff" stroke-width="2"/>`
    under = [it.kelvin ? `${it.kelvin}K` : '', it.power].filter(Boolean).join(' · ')
  } else if (it.kind === 'actor') {
    body = `<circle r="15" fill="#2f8cff" stroke="#fff" stroke-width="2"/><path d="M-6 -13 L0 -25 L6 -13" fill="#fff"/>`
  } else if (it.kind === 'prop') {
    body = `<rect x="-14" y="-14" width="28" height="28" rx="3" fill="#8b8273" stroke="#fff" stroke-width="2"/>`
  } else {
    body = `<circle r="11" fill="#151412" stroke="#fff" stroke-width="2"/><text y="4.5" text-anchor="middle" style="font: 700 13px sans-serif; fill: #fff;">${i}</text>`
  }
  const text = it.kind === 'note' ? (it.label || it.notes).slice(0, 60) : it.label
  return `<g data-item="${esc(it.id)}" class="pm pm-${it.kind}${selected ? ' on' : ''}" transform="translate(${x} %Y%)">
      <g transform="rotate(${it.rot.toFixed(1)})">${body}</g>${sel}
      ${text ? `<text y="${it.kind === 'note' ? -18 : 36}" text-anchor="middle" style="${LABEL}">${esc(text)}</text>` : ''}
      ${under ? `<text y="${text ? 52 : 36}" text-anchor="middle" style="${SMALL}">${esc(under)}</text>` : ''}
    </g>`
}
// the whole drawing; show: which kinds are drawn (both layers by default)
export function planSvg(plan: Plan, opts: { selected?: string; show?: PlanKind[]; grid?: boolean } = {}) {
  const H = planHeight(plan.ratio)
  const show = opts.show || KINDS
  let n = 0
  const marks = plan.items
    .filter((it) => show.includes(it.kind))
    // the beams underneath, the lamps and cameras over them
    .sort((a, b) => KINDS.indexOf(b.kind) - KINDS.indexOf(a.kind))
    .map((it) => mark(it, it.id === opts.selected, it.kind === 'note' ? ++n : 0).replace('%Y%', (it.y * H).toFixed(1)))
    .join('')
  const grid = opts.grid
    ? `<defs><pattern id="pg" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="currentColor" stroke-opacity=".14"/></pattern></defs><rect width="${W}" height="${H}" fill="url(#pg)"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${marks}</svg>`
}
