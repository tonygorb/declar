// D040: Declar's scrollbars float over the content, the macOS way, on every OS. Native bars are hidden (hub/components.css); a 4 px
// thumb shows while a list moves (6 px under the pointer), then fades, and it can be dragged. Ported from the design's
// system/overlay-scroll.js, with the same behavior sideways for a row that scrolls horizontally (the bottom bar's group filter).
type Axis = 'y' | 'x'
const scrolls = (el: EventTarget | null, axis: Axis): el is Element => {
  if (!(el instanceof Element) || el === document.body || el === document.documentElement) return false
  const style = getComputedStyle(el), overflow = axis === 'y' ? style.overflowY : style.overflowX
  return (overflow === 'auto' || overflow === 'scroll') && (axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1)
}
const attached = { y: new WeakMap<Element, () => void>(), x: new WeakMap<Element, () => void>() }
function attach(el: Element, axis: Axis) {
  const known = attached[axis].get(el)
  if (known) return known
  const thumb = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'ovthumb' + (axis === 'x' ? ' h' : ''), hidden: true }))
  thumb.setAttribute('aria-hidden', 'true')
  let hide: number | undefined, over = false, drag: { at: number; start: number } | null = null
  const size = () => axis === 'y' ? { view: el.clientHeight, whole: el.scrollHeight, pos: el.scrollTop } : { view: el.clientWidth, whole: el.scrollWidth, pos: el.scrollLeft }
  const place = () => {
    const { view, whole, pos } = size()
    if (!el.isConnected || whole <= view + 1 || !view) { thumb.hidden = true; return false }
    const box = el.getBoundingClientRect(), length = Math.max(32, (view * view) / whole), girth = thumb.classList.contains('wide') ? 6 : 4
    thumb.hidden = false
    const along = 2 + ((view - length - 4) * pos) / (whole - view)
    if (axis === 'y') Object.assign(thumb.style, { top: box.top + along + 'px', height: length + 'px', left: box.right - girth - 2 + 'px' })
    else Object.assign(thumb.style, { left: box.left + along + 'px', width: length + 'px', top: box.bottom - girth - 2 + 'px' })
    return true
  }
  const show = () => {
    if (!place()) return
    thumb.classList.add('on'); clearTimeout(hide)
    hide = window.setTimeout(() => { if (!over && !drag) { thumb.classList.remove('on', 'wide'); window.setTimeout(() => { if (!thumb.classList.contains('on')) thumb.hidden = true }, 320) } }, 600)
  }
  el.addEventListener('scroll', show, { passive: true })
  thumb.addEventListener('pointerenter', () => { over = true; thumb.classList.add('wide'); show() })
  thumb.addEventListener('pointerleave', () => { over = false; if (!drag) thumb.classList.remove('wide'); show() })
  thumb.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); thumb.setPointerCapture(event.pointerId); drag = { at: axis === 'y' ? event.clientY : event.clientX, start: size().pos }; thumb.classList.add('drag') })
  thumb.addEventListener('pointermove', event => {
    if (!drag) return
    const { view, whole } = size(), length = Math.max(32, (view * view) / whole)
    const moved = ((axis === 'y' ? event.clientY : event.clientX) - drag.at) * (whole - view) / Math.max(1, view - length - 4)
    if (axis === 'y') el.scrollTop = drag.start + moved; else el.scrollLeft = drag.start + moved
  })
  const end = () => { drag = null; thumb.classList.remove('drag'); show() }
  thumb.addEventListener('pointerup', end); thumb.addEventListener('pointercancel', end)
  attached[axis].set(el, show)
  return show
}
// A list gets its thumb the first time it scrolls, so lists drawn later (menus, redraws) get one too
document.addEventListener('scroll', event => {
  for (const axis of ['y', 'x'] as const) if (scrolls(event.target, axis)) attach(event.target as Element, axis)()
}, { capture: true, passive: true })
// The page itself scrolling moves every list: hide the thumbs until a list moves again
window.addEventListener('scroll', () => { for (const thumb of document.querySelectorAll<HTMLElement>('.ovthumb.on')) { thumb.classList.remove('on', 'wide'); thumb.hidden = true } }, { passive: true })
