// RoarList's smarts (Alex, 10 Dec 2026: "fast and smart, with memory"). Nothing leaves the page: it learns from the
// team's own lists what is usually typed (lenses, sizes, scene headings, cast, client, director, DOP) and offers it
// first, most used on top; and it tidies a few things as you leave a field ("35" is 35mm, "close up" is CU).
import { useSyncExternalStore } from 'react'
import type { Project } from '../shared/api'
import { SIZES } from './i18n'

export const LENSES = ['14mm', '18mm', '24mm', '28mm', '35mm', '40mm', '50mm', '65mm', '85mm', '100mm', '135mm']

export type Vocab = { size: string[]; lens: string[]; heading: string[]; cast: string[]; client: string[]; director: string[]; dop: string[] }
const EMPTY: Vocab = { size: SIZES, lens: LENSES, heading: [], cast: [], client: [], director: [], dop: [] }

let vocab: Vocab = EMPTY
let sig = ''
const subs = new Set<() => void>()

// most used first; the usual list follows for what was never typed
function ranked(counts: Map<string, number>, base: string[] = [], max = 60) {
  const used = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v)
  const seen = new Set(used.map((v) => v.toLowerCase()))
  return [...used, ...base.filter((v) => !seen.has(v.toLowerCase()))].slice(0, max)
}

function count(m: Map<string, number>, v: string) {
  const k = v.trim()
  if (k && k.length <= 80) m.set(k, (m.get(k) || 0) + 1)
}

// learnt again when the lists change (cheap: a few thousand shots at most)
export function learn(lists: Project[]) {
  const key = lists.map((x) => `${x.id}:${x.updatedAt}`).join('|')
  if (key === sig) return
  sig = key
  const c = { size: new Map(), lens: new Map(), heading: new Map(), cast: new Map(), client: new Map(), director: new Map(), dop: new Map() } as Record<keyof Vocab, Map<string, number>>
  for (const p of lists) {
    count(c.client, p.client); count(c.director, p.director); count(c.dop, p.dop)
    for (const sc of p.scenes) {
      count(c.heading, sc.heading)
      for (const s of sc.shots) {
        count(c.size, s.size); count(c.lens, s.lens)
        for (const name of s.cast.split(/[,\n&+/]| και | and /i)) count(c.cast, name)
      }
    }
  }
  vocab = {
    size: ranked(c.size, SIZES), lens: ranked(c.lens, LENSES), heading: ranked(c.heading, [], 80), cast: ranked(c.cast),
    client: ranked(c.client), director: ranked(c.director), dop: ranked(c.dop),
  }
  subs.forEach((f) => f())
}

export const useVocab = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => vocab)

// ---------- tidying a field as it is left ----------

// capitals without the Greek accent marks (ΚΟΝΤΙΝΟ, not ΚΟΝΤΙΝΌ); the diaeresis stays
const caps = (v: string) => v.normalize('NFD').replace(/[\u0301\u0341]/g, '').normalize('NFC').toUpperCase()


const SIZE_WORDS: [RegExp, string][] = [
  [/^(EXTREME|EX\.?|X) ?CLOSE[- ]?UPS?$|^XCU$|^ΠΟΛΥ ΚΟΝΤΙΝΟ$/, 'ECU'],
  [/^MEDIUM CLOSE[- ]?UPS?$|^MED\.? CLOSE[- ]?UP$|^ΜΕΣΑΙΟ ΚΟΝΤΙΝΟ$/, 'MCU'],
  [/^CLOSE[- ]?UPS?$|^CLOSE$|^ΚΟΝΤΙΝΟ$/, 'CU'],
  [/^MEDIUM WIDE( SHOT)?$|^MED\.? WIDE$/, 'MWS'],
  [/^MEDIUM( SHOT)?$|^MID( SHOT)?$|^MED\.?$|^ΜΕΣΑΙΟ$/, 'MS'],
  [/^(EXTREME|EX\.?) ?WIDE( SHOT)?$|^XWS$|^ΠΟΛΥ ΓΕΝΙΚΟ$/, 'EWS'],
  [/^WIDE( SHOT)?$|^LONG SHOT$|^LS$|^ΓΕΝΙΚΟ$/, 'WS'],
  [/^INSERTS?$|^ΙΝΣΕΡΤ$/, 'INS'],
  [/^OVER (THE )?SHOULDER$|^OTS$/, 'OTS'],
  [/^POINT OF VIEW$|^ΥΠΟΚΕΙΜΕΝΙΚΟ$/, 'POV'],
  [/^TWO[- ]?SHOT$|^2[- ]?SHOT$|^ΔΙΠΛΟ$/, '2S'],
]

export function tidySize(v: string) {
  const k = caps(v.trim().replace(/\s+/g, ' '))
  for (const [re, out] of SIZE_WORDS) if (re.test(k)) return out
  return k
}

// 35 -> 35mm, 24-70 -> 24-70mm, "50 mm" -> 50mm; anything else stays as typed
export function tidyLens(v: string) {
  const k = v.trim()
  const m = /^(\d{1,3}(?:\s*-\s*\d{1,3})?)\s*(mm)?$/i.exec(k)
  return m ? `${m[1].replace(/\s+/g, '')}mm` : k
}
