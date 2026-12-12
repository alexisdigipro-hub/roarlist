// RoarList's movement (Alex, 10 Dec 2026: "animation everywhere"). Three helpers on top of the CSS in motion.css:
// flip() lets rows, scenes and lists glide to their new place after a change (a reorder, a removal, a new list);
// leave() plays an element out before it is taken away; swap() crossfades a whole change of view.
// All three step aside when the person asked for less movement (the system's setting, Settings > Smooth animations
// off, or power saving), so the change simply happens.
import { flushSync } from 'react-dom'

export function still() {
  const h = document.documentElement
  return h.hasAttribute('data-still') || h.hasAttribute('data-lite') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

const EASE = 'cubic-bezier(.2, .9, .25, 1)'
const KEYED = '[data-shot], [data-scene], [data-list]'
const keyOf = (el: Element) => (el as HTMLElement).dataset.shot ? `s:${(el as HTMLElement).dataset.shot}`
  : (el as HTMLElement).dataset.scene ? `c:${(el as HTMLElement).dataset.scene}` : `l:${(el as HTMLElement).dataset.list}`

// only what is on screen is measured (a long list stays cheap)
function snapshot() {
  const out = new Map<string, DOMRect>()
  const vh = innerHeight
  document.querySelectorAll(KEYED).forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.bottom > -200 && r.top < vh + 200 && r.height) out.set(keyOf(el), r)
  })
  return out
}

// run a change, then let everything that moved slide from where it was
export function flip(change: () => void) {
  if (still()) { change(); return }
  const before = snapshot()
  flushSync(change)
  const vh = innerHeight
  // how far each thing moved; a shot inside a scene that moved moves with it, so only its own part is played
  const moved = new Map<Element, [number, number]>()
  document.querySelectorAll<HTMLElement>(KEYED).forEach((el) => {
    const a = before.get(keyOf(el))
    if (!a) return
    const b = el.getBoundingClientRect()
    if (b.bottom < -200 || b.top > vh + 200) return
    moved.set(el, [a.left - b.left, a.top - b.top])
  })
  moved.forEach(([dx, dy], el) => {
    const up = el.parentElement?.closest(KEYED)
    const p = up && moved.get(up)
    if (p) { dx -= p[0]; dy -= p[1] }
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    ;(el as HTMLElement).animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 380, easing: EASE })
  })
}

// play an element out (it folds away), then make the change
export function leave(el: Element | null | undefined, change: () => void) {
  if (!el || still()) { flip(change); return }
  const h = (el as HTMLElement).offsetHeight
  const a = (el as HTMLElement).animate([
    { opacity: 1, transform: 'none', height: `${h}px` },
    { opacity: 0, transform: 'translateX(-14px) scale(.98)', height: `${h}px`, offset: 0.55 },
    { opacity: 0, transform: 'translateX(-14px) scale(.98)', height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' },
  ], { duration: 300, easing: EASE, fill: 'forwards' })
  ;(el as HTMLElement).style.pointerEvents = 'none'
  a.onfinish = () => { flushSync(change); a.cancel() }
}

// a whole change of view (list and storyboard): the browser's view transition where there is one
export function swap(change: () => void) {
  const d = document as any
  if (still() || !d.startViewTransition) { change(); return }
  document.documentElement.classList.add('vt-swap')
  const vt = d.startViewTransition(() => flushSync(change))
  vt.finished.finally(() => document.documentElement.classList.remove('vt-swap'))
}

// a page sliding in from one side (RoarSet's tabs, Alex 12 Dec 2026: "the pages leave with a slide, right or left"):
// dir 1 = the new page comes from the right, -1 = from the left
export function slide(dir: 1 | -1, change: () => void) {
  const d = document as any
  if (still() || !d.startViewTransition) { change(); return }
  const c = dir > 0 ? 'vt-next' : 'vt-prev'
  document.documentElement.classList.add(c)
  const vt = d.startViewTransition(() => flushSync(change))
  vt.finished.finally(() => document.documentElement.classList.remove(c))
}
