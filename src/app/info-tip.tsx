// Info tip (build questions 17 Dec 14:15, 14:40; design Components › Overlays › "Info tip", system/info-tip.js): an (i) after a
// field label. Hover, focus or tap shows a small tip 6px above it, below when there is no room, kept 8px inside the window
// (the flip and shift of the app's Popover, no new dependency). The tip is drawn in the page's top layer, fixed to the
// window, so no panel or dialog clips it. Tap or Enter toggles it; Escape or a tap elsewhere closes it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons.tsx'

// The Beta tag (design b-beta-label) is the same tip on a .d-tag: pass the tag's class, its word and a label that reads both.
export function InfoTip({ text, className = 'd-info', label = text, children = <Icon name="info" size={14} /> }: { text: string, className?: string, label?: string, children?: ReactNode }) {
  const icon = useRef<HTMLSpanElement>(null), tip = useRef<HTMLSpanElement>(null)
  const [hover, setHover] = useState(false), [focus, setFocus] = useState(false), [pinned, setPinned] = useState(false)
  const open = hover || focus || pinned
  useLayoutEffect(() => {
    const el = tip.current, at = icon.current
    if (!open || !el || !at) return
    const a = at.getBoundingClientRect(), t = el.getBoundingClientRect(), gap = 6, edge = 8
    const above = a.top - gap - t.height >= edge
    const top = above ? a.top - gap - t.height : a.bottom + gap
    const left = Math.min(Math.max(a.left + a.width / 2 - t.width / 2, edge), window.innerWidth - edge - t.width)
    el.style.top = Math.round(top) + 'px'; el.style.left = Math.round(left) + 'px'; el.style.visibility = 'visible'
  }, [open])
  useEffect(() => {
    if (!pinned) return
    const down = (event: PointerEvent) => { if (!icon.current?.contains(event.target as Node)) setPinned(false) }
    document.addEventListener('pointerdown', down)
    return () => document.removeEventListener('pointerdown', down)
  }, [pinned])
  return <span ref={icon} className={className + (open ? ' is-open' : '')} tabIndex={0} role="button" aria-label={label}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setHover(true) }} onPointerLeave={() => setHover(false)}
    onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setPinned(false) }}
    onClick={event => { event.preventDefault(); event.stopPropagation(); setPinned(!pinned) }}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setPinned(!pinned) }
      // Escape closes the tip first, not the dialog or panel around it
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setPinned(false); setFocus(false); setHover(false) }
    }}>
    {children}
    {open && createPortal(<span ref={tip} className="d-tip" data-info-tip="" role="tooltip" style={{ visibility: 'hidden' }}>{text}</span>, document.body)}
  </span>
}
