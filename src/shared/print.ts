// The printed shot list: one HTML page that becomes the PDF (A4 landscape) or the shareable .html file.
import type { PrintLabels, PrintMode, Project, Shot } from './api'
import { caps } from './caps'
import { kelvinColor, lensAngle, planSvg } from './plan'

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const br = (s: string) => esc(s).replace(/\n/g, '<br>')

export const ratio = (aspect: string) => {
  const m = /^([\d.]+):([\d.]+)$/.exec(aspect || '')
  const r = m ? Number(m[1]) / Number(m[2]) : 16 / 9
  return r > 0 && isFinite(r) ? r : 16 / 9
}

// 1A, 1B… (no I and O, they read as 1 and 0 on set)
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const shotNo = (scene: string, i: number) =>
  `${scene || ''}${i < LETTERS.length ? LETTERS[i] : LETTERS[Math.floor(i / LETTERS.length) - 1] + LETTERS[i % LETTERS.length]}`

export const fmtDur = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '')

export function totals(p: Project) {
  let shots = 0, done = 0, secs = 0
  for (const sc of p.scenes) for (const s of sc.shots) { shots++; if (s.done) done++; secs += s.duration || 0 }
  return { shots, done, secs }
}

export function printHtml(p: Project, mode: PrintMode, L: PrintLabels, img: (file: string) => string, forScreen = false) {
  const v = (k: string) => (k ? L.values[k] || k : '')
  const on = (col: string) => !(L.hide || []).includes(col)
  const cell = (col: string, html: string, cls = '') => (on(col) ? `<td${cls ? ` class="${cls}"` : ''}>${html}</td>` : '')
  const th = (col: string, label: string, cls = '') => (on(col) ? `<th${cls ? ` class="${cls}"` : ''}>${esc(caps(label))}</th>` : '')
  const t = totals(p)
  const meta = [
    p.client && `<span><i>${esc(caps(L.client))}</i>${esc(p.client)}</span>`,
    p.director && `<span><i>${esc(caps(L.director))}</i>${esc(p.director)}</span>`,
    p.dop && `<span><i>${esc(caps(L.dop))}</i>${esc(p.dop)}</span>`,
    p.date && `<span><i>${esc(caps(L.date))}</i>${esc(new Date(p.date + 'T12:00').toLocaleDateString())}</span>`,
    `<span><i>${esc(caps(L.shots))}</i>${t.shots}${t.secs ? ` · ${fmtDur(t.secs)}` : ''}</span>`,
  ].filter(Boolean).join('')
  const frame = (s: Shot) => s.image ? `<img src="${esc(img(s.image))}" alt="">` : ''
  const tech = (s: Shot) => [on('size') && s.size, on('angle') && v(s.angle), on('move') && v(s.move), on('lens') && s.lens].filter(Boolean).map((x) => esc(String(x))).join(' · ')

  const P = L.plan || {}
  const pw = (k: string, d: string) => P[k] || d
  const S = L.script || {}
  const body = (mode === 'plan' ? p.scenes.filter((sc) => sc.plan) : mode === 'script' ? p.scenes.filter((sc) => sc.script?.length) : p.scenes).map((sc) => {
    const head = `<h2><b>${esc(L.scene)} ${esc(sc.number)}</b>${sc.heading ? ` ${esc(caps(sc.heading))}` : ''}${mode === 'plan' && sc.plan?.block ? `<span class="block">${esc(sc.plan.block)}</span>` : ''}</h2>`
    if (mode === 'plan' && sc.plan) {
      const pl = sc.plan
      const cams = pl.items.filter((x) => x.kind === 'camera'), lights = pl.items.filter((x) => x.kind === 'light'), notes = pl.items.filter((x) => x.kind === 'note')
      const tables = [
        cams.length && `<table class="pt"><thead><tr><th>${esc(caps(pw('cameras', 'Cameras')))}</th><th>${esc(caps(pw('lens', 'Lens')))}</th><th>${esc(caps(pw('height', 'Height')))}</th><th>${esc(caps(pw('shots', 'Shots')))}</th></tr></thead><tbody>${cams.map((c) => `
          <tr><td><i class="dot" style="background:#ff6b57"></i><b>${esc(c.label)}</b></td><td>${esc(c.lens)}${lensAngle(c.lens) ? ` <small>${lensAngle(c.lens)}°</small>` : ''}</td><td>${esc(c.height)}</td><td>${esc(c.shots.join(' '))}${c.notes ? `<div class="n">${br(c.notes)}</div>` : ''}</td></tr>`).join('')}</tbody></table>`,
        lights.length && `<table class="pt"><thead><tr><th>${esc(caps(pw('lights', 'Lights')))}</th><th>${esc(caps(pw('fixture', 'Fixture')))}</th><th>K</th><th>${esc(caps(pw('power', 'Level')))}</th><th>${esc(caps(pw('role', 'Role')))}</th></tr></thead><tbody>${lights.map((l) => `
          <tr><td><i class="dot" style="background:${kelvinColor(l.kelvin)}"></i><b>${esc(l.label)}</b></td><td>${esc(l.fixture)}${l.notes ? `<div class="n">${br(l.notes)}</div>` : ''}</td><td>${l.kelvin || ''}</td><td>${esc(l.power)}</td><td>${esc(P[`role_${l.role}`] || l.role)}</td></tr>`).join('')}</tbody></table>`,
        notes.length && `<ol class="pn">${notes.map((n) => `<li>${br([n.label, n.notes].filter(Boolean).join(': '))}</li>`).join('')}</ol>`,
        pl.notes && `<p class="pnotes"><i>${esc(caps(pw('notes', 'Lighting notes')))}</i>${br(pl.notes)}</p>`,
      ].filter(Boolean).join('')
      return `<section class="plan-sec">${head}<div class="plan-row">
        <div class="plan-fig${pl.image ? '' : ' grid'}" style="aspect-ratio:${pl.ratio}; width: min(100%, ${Math.round(135 * pl.ratio)}mm)">${pl.image ? `<img src="${esc(img(pl.image))}" alt="">` : ''}${planSvg(pl, { grid: !pl.image })}</div>
        <div class="plan-info">${tables}</div></div></section>`
    }
    if (mode === 'script') {
      const nos = sc.shots.map((_, i) => shotNo(sc.number, i))
      const used = new Set((sc.script || []).flatMap((x) => x.shots))
      const loose = nos.filter((n) => !used.has(n))
      return `<section>${head}<table class="st"><tbody>${(sc.script || []).map((x, i) => `<tr class="${x.done ? 'is-done' : ''}">
        <td class="c-ok">${x.done ? '✓' : '<span class="box"></span>'}</td><td class="c-no">${i + 1}</td><td>${br(x.text)}</td>
        <td class="c-sh">${x.shots.length ? esc(x.shots.join(' ')) : `<span class="miss">${esc(S.noShot || '—')}</span>`}</td></tr>`).join('')}</tbody></table>
        ${loose.length ? `<p class="loose"><i>${esc(caps(S.loose || 'Shots with no paragraph'))}</i>${esc(loose.join(' '))}</p>` : ''}</section>`
    }
    if (mode === 'board') {
      return `<section>${head}<div class="board">${sc.shots.map((s, i) => `
        <figure class="${s.done ? 'is-done' : ''}">
          <div class="frame">${frame(s)}</div>
          <figcaption><b>${esc(shotNo(sc.number, i))}</b> <span class="tech">${tech(s)}${on('duration') && s.duration ? ` · ${fmtDur(s.duration)}` : ''}</span>
          ${s.description ? `<p>${br(s.description)}</p>` : ''}${on('cast') && s.cast ? `<p class="cast">${esc(s.cast)}</p>` : ''}</figcaption>
        </figure>`).join('')}</div></section>`
    }
    return `<section>${head}<table>
      <thead><tr><th class="c-no">${esc(caps(L.shot))}</th>${th('frame', L.frame, 'c-fr')}${th('size', L.size)}${th('angle', L.angle)}${th('move', L.move)}
      ${th('lens', L.lens)}<th class="c-desc">${esc(caps(L.description))}</th>${th('cast', L.cast)}${th('duration', L.duration)}${th('notes', L.notes, 'c-notes')}<th class="c-ok"></th></tr></thead>
      <tbody>${sc.shots.map((s, i) => `<tr class="${s.done ? 'is-done' : ''}">
        <td class="c-no"><b>${esc(shotNo(sc.number, i))}</b></td>${cell('frame', s.image ? `<div class="frame">${frame(s)}</div>` : '', 'c-fr')}
        ${cell('size', esc(s.size))}${cell('angle', esc(v(s.angle)))}${cell('move', esc(v(s.move)))}${cell('lens', esc(s.lens))}
        <td class="c-desc">${br(s.description)}</td>${cell('cast', esc(s.cast))}${cell('duration', fmtDur(s.duration))}${cell('notes', br(s.notes), 'c-notes')}
        <td class="c-ok">${s.done ? '✓' : '<span class="box"></span>'}</td></tr>`).join('')}</tbody></table></section>`
  }).join('')

  const r = ratio(p.aspect)
  return `<!doctype html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title || 'RoarList')}</title><style>
@page { size: ${L.paper === 'Letter' ? 'letter' : 'A4'} landscape; margin: 12mm 12mm 14mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 9.5pt/1.4 Jost, Futura, 'Avenir Next', 'Century Gothic', 'Segoe UI', Helvetica, Arial, sans-serif; color: #151412; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
${forScreen ? 'body { padding: 32px; max-width: 1400px; margin: 0 auto; }' : ''}
header { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding-bottom: 10px; border-bottom: 2px solid #151412; margin-bottom: 14px; }
h1 { margin: 0; font-size: 20pt; font-weight: 500; letter-spacing: .01em; }
.mark { font-size: 9pt; letter-spacing: .2em; white-space: nowrap; }
.mark b { font-weight: 300; } .mark i { font-style: normal; font-weight: 700; color: #d40000; }
.meta { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 6px; color: #3c3a35; }
.meta i { font-style: normal; color: #8a857b; margin-right: 5px; text-transform: uppercase; font-size: 7.5pt; letter-spacing: .08em; }
.notes { margin: -4px 0 14px; color: #3c3a35; }
section { margin-bottom: 14px; }
h2 { font-size: 10.5pt; font-weight: 400; margin: 0 0 6px; padding: 5px 10px; background: #f1ede4; border-left: 3px solid #d40000; break-after: avoid; }
h2 b { font-weight: 700; margin-right: 6px; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-weight: 500; font-size: 7.5pt; letter-spacing: .08em; text-transform: uppercase; color: #8a857b; padding: 4px 6px; border-bottom: 1px solid #d8d3c8; }
td { padding: 6px; border-bottom: 1px solid #ebe7dd; vertical-align: top; }
tr { break-inside: avoid; }
.c-no { width: 42px; } .c-fr { width: 128px; } .c-desc { width: 26%; } .c-notes { width: 15%; color: #3c3a35; } .c-ok { width: 22px; text-align: center; }
.c-fr .frame { width: 116px; }
.frame { aspect-ratio: ${r}; background: #f1ede4; border-radius: 3px; overflow: hidden; display: grid; place-items: center; }
.frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
.st td { font-size: 10pt; } .st .c-no { width: 26px; color: #8a857b; } .st .c-sh { width: 140px; font-weight: 600; white-space: normal; }
.miss { color: #d40000; font-weight: 400; font-size: 8.5pt; } .loose { margin: 6px 0 0; color: #d40000; } .loose i { font-style: normal; text-transform: uppercase; font-size: 7.5pt; letter-spacing: .08em; margin-right: 8px; }
.box { display: inline-block; width: 10px; height: 10px; border: 1px solid #b9b3a6; border-radius: 2px; }
.is-done td, .is-done figcaption { color: #8a857b; }
.board { display: grid; grid-template-columns: repeat(${r < 1 ? 5 : 3}, 1fr); gap: 12px 14px; }
figure { margin: 0; break-inside: avoid; }
figcaption { padding-top: 5px; }
figcaption p { margin: 2px 0 0; }
.tech { color: #8a857b; font-size: 8.5pt; }
.cast { color: #8a857b; font-size: 8.5pt; }
.plan-sec h2 { break-after: avoid; }
.plan-sec + .plan-sec { break-before: page; }
h2 .block { float: right; color: #8a857b; font-size: 9pt; }
.plan-row { display: grid; grid-template-columns: 62% 1fr; gap: 14px; align-items: start; }
.plan-fig { position: relative; border-radius: 3px; overflow: hidden; background: #f1ede4; color: #151412; break-inside: avoid; }
.plan-info { font-size: 8.5pt; }
.plan-fig img, .plan-fig svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.plan-fig img { object-fit: fill; }
.pt { margin-bottom: 10px; } .pt td { padding: 4px 6px; } .pt small, .pt .n { color: #8a857b; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; border: 1px solid rgba(0,0,0,.25); vertical-align: 0; }
.pn { margin: 0 0 10px; padding-left: 18px; } .pnotes { margin: 0; } .pnotes i { display: block; font-style: normal; color: #8a857b; text-transform: uppercase; font-size: 7.5pt; letter-spacing: .08em; }
footer { margin-top: 18px; color: #8a857b; font-size: 7.5pt; letter-spacing: .08em; }
</style></head><body>
<header><div><h1>${esc(p.title || 'RoarList')}</h1><div class="meta">${meta}</div></div><div class="mark"><b>ROAR</b><i>LIST</i></div></header>
${p.notes ? `<p class="notes">${br(p.notes)}</p>` : ''}
${body}
${forScreen ? '<footer>ROARLIST · THEMADLIONS LAB</footer>' : ''}
</body></html>`
}
