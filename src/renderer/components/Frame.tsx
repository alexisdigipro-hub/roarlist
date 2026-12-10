// A shot's frame: a reference still or a storyboard sketch. Drop a file on it, paste one, or click to choose. A frame
// that already has a picture opens it big on a click, with Replace and Delete (Alex, 10 Dec 2026: "when it already has
// one, better it gets bigger so we can see it, and has delete").
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n'
import { Icon } from './Icon'
import { Img } from './Img'

type Props = {
  projectId: string
  image: string
  ratio: number
  big?: boolean
  onImage: (file: Blob) => void
  onClear: () => void
}

const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

export function Frame({ projectId, image, ratio, big, onImage, onClear }: Props) {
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
      {view && image && <Viewer projectId={projectId} image={image} onClose={() => setView(false)}
        onReplace={() => input.current?.click()} onDelete={() => { setView(false); onClear() }} />}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { onImage(f); setView(false) } e.target.value = '' }} />
    </div>
  )
}

// the picture big, over everything: Replace, Delete (in red, apart), close with the round x, a click outside or Esc
function Viewer({ projectId, image, onClose, onReplace, onDelete }: { projectId: string; image: string; onClose: () => void; onReplace: () => void; onDelete: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  return createPortal(
    <div className="sheet-wrap frame-view" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose() }}>
      <div className="fv-card" role="dialog" aria-label={t.viewImage}>
        <div className="fv-pic"><Img projectId={projectId} file={image} draggable={false} /></div>
        <div className="fv-bar">
          <button className="pill" onClick={onReplace}><Icon name="image" size={16} />{t.replaceImage}</button>
          <span className="grow" />
          <button className="pill fv-del" onClick={onDelete}><Icon name="trash" size={16} />{t.removeImage}</button>
          <button className="tool fv-x" title={t.close} onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
