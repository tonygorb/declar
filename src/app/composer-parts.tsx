// D101 (approved c-composer, 13 Dec 22:50; design questions "D101 composer: BUILD SPEC"): the parts both composers
// share. The tray (Home always; the project chat only while a warning shows), one chip for every attachment with an 18 px
// round thumb, two chips then +N with the list rising from that chip, and the + menu: Add files (⌘U) and Mention (@).
import { keys } from '../../shared/platform.ts'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Brand, Icon } from './icons.tsx'
import { CAP, addWhatFits, capLine, type Attachment } from './model.ts'
export { CAP, addWhatFits, capLine }
import { Popover, cx } from './shell.tsx'
import { Favicon, imageReference } from './references.tsx'
import type { Reference, Shown } from '../../shared/workspace.ts'

/** What you dropped or pasted, in your message: each item after its kind's mark, inline, no chips (design components.py attach()) */
export function ShownItems({ items }: { items: Shown[] }) {
  const mark = (item: Shown) => item.kind === 'figma' ? <Brand name="figma-color" size={14} /> : item.kind === 'link' ? <Favicon link={item.name} size={14} icon={14} /> : <Icon name={item.kind === 'image' ? 'image' : 'file-text'} size={14} />
  return <span className="shown">{items.map((item, i) => <span key={i} title={item.name}>{mark(item)}<span className="nm">{item.name}</span></span>)}</span>
}

export type Attached = Attachment & { image?: Extract<Reference, { kind: 'image' }> & { data?: string } }
/** Images go into the message; .fig, tokens files and archives open the import dialog (D101) */
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const isImage = (file: File) => imageTypes.includes(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name)
export const importAccept = '.json,.zip,.fig,application/json'  // .css waits for a stylesheet import (overnight decision 50)
export const pickAccept = importAccept + ',' + imageTypes.join(',')
/** An image as a chip: its picture for the thumb, and what Declar measures of it (size, main colors) for the agent */
export const readImage = async (file: File): Promise<Attached> => {
  const thumb = await new Promise<string>((done, fail) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.onerror = () => fail(reader.error); reader.readAsDataURL(file) })
  return { key: 'image:' + crypto.randomUUID(), name: file.name, thumb, image: { ...await imageReference(file), data: await scaled(file) } }
}
/** The picture an agent sees: at most 1568 px on its long side (Claude's own guidance for image input), as JPEG, raw base64 */
async function scaled(file: File) {
  const bitmap = await createImageBitmap(file)
  const ratio = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio)); canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)  // JPEG has no transparency: a see-through screenshot sits on white
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.9).slice('data:image/jpeg;base64,'.length)
}

/** The 18 px round thumb: an image's own picture, a token's swatch, a component's cube, a Figma file's logo, a file icon */
export function Thumb({ item }: { item: Attached }) {
  const kind = item.key.slice(0, item.key.indexOf(':'))
  if (kind === 'image') return <i className="th img" style={item.thumb ? { backgroundImage: `url("${item.thumb}")` } : undefined} />
  if (kind === 'token' && item.thumb) return <i className="th sw" style={{ background: item.thumb }} />
  if (kind === 'file' && /\.fig$/i.test(item.name)) return <i className="th"><Brand name="figma-color" size={12} /></i>
  return <i className="th"><Icon name={kind === 'component' ? 'cube' : kind === 'token' ? 'palette' : kind === 'guideline' ? 'book-open' : 'file-text'} size={12} /></i>
}

/** Two chips show; the rest fold into +N, whose list rises 6 px above it, right edges aligned: thumb and name, × on the
 *  hovered row, Clear all last. No header, no kind labels. */
export function Chips({ items, onRemove, onClear }: { items: Attached[]; onRemove: (key: string) => void; onClear: () => void }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  useEffect(() => { if (items.length <= 2) setOpen(false) }, [items.length])
  if (!items.length) return null
  return <div className="chips">
    {items.slice(0, 2).map(item => <span className="d-chip ref" key={item.key} title={item.name}><Thumb item={item} /><span className="nm">{item.name}</span>
      <button className="x" aria-label={'Remove ' + item.name} onClick={() => onRemove(item.key)}><Icon name="x" size={12} /></button></span>)}
    {items.length > 2 && <span className="ovw">
      <button className={cx('d-chip more', open && 'is-on')} aria-expanded={open} aria-label={'All ' + items.length + ' attached'} onClick={() => setOpen(!open)}>+{items.length - 2}</button>
      {open && <Popover className="d-menu d-ctxlist ovl" align="end" close={close}>
        {items.map(item => <div className="it" key={item.key}><Thumb item={item} /><span className="nm" title={item.name}>{item.name}</span>
          <button className="x" aria-label={'Remove ' + item.name} onClick={() => onRemove(item.key)}><Icon name="x" size={12} /></button></div>)}
        <div className="sep" /><button className="it" onClick={() => { onClear(); close() }}><span className="dim">Clear all</span></button>
      </Popover>}
    </span>}
  </div>
}

/** The + menu: opens at once, 6 px above the pressed +, left edges aligned. Add files (⌘U) and, in a project, Mention (@). */
export function PlusMenu({ onFiles, onMention, disabled, off }: { onFiles: () => void; onMention?: () => void; disabled?: boolean; /** D109: grayed with its reason (first run, before the way step) */ off?: string }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return <span className="pa">
    {/* A grayed + (D109) is aria-disabled, not disabled, so a click on it keeps the composer's focus and caret (15 Dec 22:11) */}
    <button className={cx('d-ib round', open && 'is-on', off && 'is-disabled')} aria-label="Add" aria-expanded={open} disabled={disabled} aria-disabled={off ? true : undefined} title={off}
      onMouseDown={off ? event => event.preventDefault() : undefined} onClick={off ? undefined : () => setOpen(!open)}><Icon name="plus" size={14} /></button>
    {open && <Popover className="d-menu pm" align="start" close={close}>
      <button className="it" onClick={() => { close(); onFiles() }}><Icon name="paperclip" size={16} /><span>Add files</span><span className="k">{keys('U')}</span></button>
      {onMention && <button className="it" onClick={() => { close(); onMention() }}><Icon name="at" size={16} /><span>Mention</span><span className="k">@</span></button>}
    </Popover>}
  </span>
}

/** The tray: the composer as a white card in a gray shelf with one line under it (a hint on Home, a warning in the chat) */
export function Tray({ on, line, warn, children }: { on: boolean; line?: ReactNode; warn?: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>
  return <div className="d-tray">{children}
    {line && <p className="hint">{warn ? <span className="wl"><Icon name="warning-circle" size={14} /><span>{line}</span></span> : line}</p>}</div>
}

/** ⌘U opens the file picker while a composer is on screen */
export function useAddFilesKey(open: () => void, active = true) {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'u') { event.preventDefault(); open() } }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, active])
}
