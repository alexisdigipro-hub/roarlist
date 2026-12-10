// A shot's frame: a reference still or a storyboard sketch. Drop a file on it, paste one, or click to choose. A frame
// that already has a picture opens it big on a click, with Replace and Delete (Alex, 10 Dec 2026: "when it already has
// one, better it gets bigger so we can see it, and has delete"). In the big view the pictures go round in the shot
// list's order (Alex, same night: "a carousel left and right, by the shot list's order, swipe on a tablet, arrows on the
// desktop"): shots with no picture are skipped, the shot's number shows.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Project } from '../../shared/api'
import { shotNo } from '../../shared/print'
import type { Ops } from '../App'
import { t } from '../i18n'
import { Icon } from './Icon'
import { Img } from './Img'

type Props = {
  projectId: string
  image: string
  shot?: string                  // the shot's id, where the big view starts
  ratio: number
  big?: boolean
  onImage: (file: Blob) => void
  onClear: () => void
}

// the list a frame belongs to: the big view walks through its pictures (ShotList and Board provide it)
export const FrameList = createContext<{ p: Project; ops: Ops } | null>(null)

const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

export function Frame({ projectId, image, shot, ratio, big, onImage, onClear }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [view, setView] = useState(false)
  return (
    <div
      className={`frame${image ? ' has' : ''}${over ? ' over' : ''}${big ? ' big' : ''}`}
      style={{ aspectRatio: ratio }}
      title={image ? t.viewImage : t.dropImage}
      onClick={() => (image ? setView(true) : input.current?.click())}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setOver(true) } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation(); setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) onImage(f)
      }}
    >
      {image
        ? <Img projectId={projectId} file={image} draggable={false} />
        : <span className="frame-empty"><Icon name="image" size={big ? 26 : 18} />{big && <small>{t.dropImage}</small>}</span>}
      {image && (
        <button className="frame-x" title={t.removeImage} onClick={(e) => { e.stopPropagation(); onClear() }}><Icon name="close" size={14} /></button>
      )}
      {view && <Viewer projectId={projectId} start={shot} image={image} onClose={() => setView(false)} onClear={onClear} onImage={onImage} />}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImage(f); e.target.value = '' }} />
    </div>
  )
}

type Item = { id: string; no: string; image: string }

// the picture big, over everything: ‹ › and the keyboard's arrows on a computer, a swipe on a tablet or phone; the shot's
// number on top; Replace, Delete (in red, apart), close with the round x, a click outside or Esc
function Viewer({ projectId, start, image, onClose, onClear, onImage }: { projectId: string; start?: string; image: string; onClose: () => void; onClear: () => void; onImage: (f: Blob) => void }) {
  const list = useContext(FrameList)
  const items: Item[] = list
    ? list.p.scenes.flatMap((sc) => sc.shots.map((s, i) => ({ id: s.id, no: shotNo(sc.number, i), image: s.image }))).filter((x) => x.image)
    : image ? [{ id: start || '', no: '', image }] : []
  const [cur, setCur] = useState(() => start || items[0]?.id || '')
  const lastIdx = useRef(0)
  let idx = items.findIndex((x) => x.id === cur)
  if (idx < 0) idx = Math.min(lastIdx.current, items.length - 1) // the shown one lost its picture: its neighbour
  lastIdx.current = Math.max(0, idx)
  const item = items[idx]
  const [dir, setDir] = useState(0)
  const go = (d: number) => { if (items.length < 2) return; setDir(d); setCur(items[(idx + d + items.length) % items.length].id) }
  const file = useRef<HTMLInputElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const goRef = useRef(go); goRef.current = go

  useEffect(() => { if (!items.length) onClose() }, [items.length, onClose])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); goRef.current(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); goRef.current(-1) }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  if (!item) return null

  const clear = () => {
    if (!list) return onClear()
    const id = item.id
    list.ops.edit((x) => ({ ...x, scenes: x.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((s) => (s.id === id ? { ...s, image: '' } : s)) })) }), true)
  }
  const replace = (f: Blob) => (list ? list.ops.setImage(item.id, f) : onImage(f))
  const many = items.length > 1

  return createPortal(
    <div className="sheet-wrap frame-view" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose() }}>
      <div className="fv-card" role="dialog" aria-label={t.viewImage}>
        <div className="fv-pic"
          onPointerDown={(e) => { if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY } }}
          onPointerUp={(e) => {
            const s0 = swipe.current; swipe.current = null
            if (!s0) return
            const dx = e.clientX - s0.x, dy = e.clientY - s0.y
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(dx < 0 ? 1 : -1)
          }}
          onPointerCancel={() => { swipe.current = null }}>
          <div key={item.id} className={`fv-slide${dir > 0 ? ' from-right' : dir < 0 ? ' from-left' : ''}`}>
            <Img projectId={projectId} file={item.image} draggable={false} />
          </div>
          {item.no && <span className="fv-no">{item.no}{many && <i>{idx + 1} / {items.length}</i>}</span>}
          {many && <button className="fv-nav prev" title={t.prevImage} onClick={() => go(-1)}><Icon name="up" size={20} /></button>}
          {many && <button className="fv-nav next" title={t.nextImage} onClick={() => go(1)}><Icon name="down" size={20} /></button>}
        </div>
        <div className="fv-bar">
          <button className="pill" onClick={() => file.current?.click()}><Icon name="image" size={16} />{t.replaceImage}</button>
          <span className="grow" />
          <button className="pill fv-del" onClick={clear}><Icon name="trash" size={16} />{t.removeImage}</button>
          <button className="tool fv-x" title={t.close} onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) replace(f); e.target.value = '' }} />
      </div>
    </div>,
    document.body,
  )
}
