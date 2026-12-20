// What a person sees wrong on a page that a test of "is it there" never notices (visual QA, 20 Dec): text past the window,
// text a box cuts off without an ellipsis, text drawn over other text, a page wider than the window, and a preview tile with
// nothing in it. Runs inside the page (page.evaluate(probe)) and returns one finding per problem. e2e-visual.mjs runs it on
// every page at every size; scripts can also run it on a page of their own.
export function probe() {
  const out = []
  const vw = innerWidth, vh = innerHeight
  const label = e => (e.getAttribute('aria-label') || e.innerText || String(e.className) || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 70)
  const path = e => { const p = []; for (let n = e; n && n !== document.body && p.length < 4; n = n.parentElement) p.unshift(n.tagName.toLowerCase() + (n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : '')); return p.join('>') }
  const shown = e => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    if (r.width <= 0 || r.height <= 0 || s.visibility === 'hidden' || s.display === 'none') return false
    for (let n = e; n && n !== document.body; n = n.parentElement) if (Number(getComputedStyle(n).opacity) < 0.05) return false
    return true
  }
  const ownText = e => [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim())
  if (document.documentElement.scrollWidth > vw + 1) out.push({ kind: 'page-wider-than-window', what: document.documentElement.scrollWidth + 'px on a ' + vw + 'px window', where: 'html' })
  const texts = []
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg, [aria-hidden="true"], [data-st], [data-pv], iframe') || !ownText(e).length || !shown(e)) continue
    const s = getComputedStyle(e), r = e.getBoundingClientRect()
    if (r.bottom < 0 || r.top > vh) continue
    // The boxes the words themselves take, not the element's (a block is wider than its text)
    const range = document.createRange()
    const rects = ownText(e).flatMap(n => { range.selectNodeContents(n); return [...range.getClientRects()].filter(x => x.width > 1 && x.height > 1) })
    if (!rects.length) continue
    // What a box that hides its overflow cuts away is not drawn, so it overlaps nothing (an ellipsis title under a button);
    // text on a bar that floats over the page (fixed, sticky, or placed with a z-index, like the filter bar) sits on its own
    // layer, over the page's text by design
    let clip = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }, layer = null
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      const st = getComputedStyle(a)
      if (!layer && (/fixed|sticky/.test(st.position) || st.position === 'absolute' && st.zIndex !== 'auto')) layer = a
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue
      const b = a.getBoundingClientRect()
      clip = { left: Math.max(clip.left, b.left), top: Math.max(clip.top, b.top), right: Math.min(clip.right, b.right), bottom: Math.min(clip.bottom, b.bottom) }
    }
    const seen = rects.map(x => { const l = Math.max(x.left, clip.left), t = Math.max(x.top, clip.top), r = Math.min(x.right, clip.right), b = Math.min(x.bottom, clip.bottom); return { left: l, top: t, right: r, bottom: b, width: Math.max(0, r - l), height: Math.max(0, b - t) } }).filter(x => x.width > 1 && x.height > 1)
    texts.push({ e, rects: seen, layer })
    // Cut by a box that hides its overflow; a scroller is fine (it scrolls) and so is an ellipsis (it says it's cut)
    let cut = null
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      const st = getComputedStyle(a)
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue
      if (/auto|scroll/.test(st.overflowX + st.overflowY)) { cut = 'scroll'; break }
      const box = a.getBoundingClientRect()
      if (rects.some(x => x.right > box.right + 2 || x.bottom > box.bottom + 2 && st.overflowY !== 'visible' && !/\d/.test(st.webkitLineClamp))) cut = a
      break
    }
    if (cut && cut !== 'scroll' && s.textOverflow !== 'ellipsis' && getComputedStyle(cut).textOverflow !== 'ellipsis') out.push({ kind: 'text-cut-off', what: label(e), where: path(e) })
    else if (!cut && s.position !== 'fixed' && rects.some(x => x.right > vw + 2 && x.left < vw)) out.push({ kind: 'text-past-window', what: label(e) + ' (to ' + Math.round(Math.max(...rects.map(x => x.right))) + 'px)', where: path(e) })
  }
  // Text drawn over other text: two runs of words whose boxes cross, neither inside the other's element
  const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j]
    if (a.e.contains(b.e) || b.e.contains(a.e) || a.layer !== b.layer) continue
    for (const x of a.rects) for (const y of b.rects) {
      const both = area(x, y)
      if (both > 12 && both > 0.15 * Math.min(x.width * x.height, y.width * y.height)) {
        out.push({ kind: 'text-over-text', what: label(a.e) + ' / ' + label(b.e), where: path(a.e) + ' | ' + path(b.e) }); x.width = 0; break
      }
    }
  }
  // A preview tile (Overview's area tiles, a component's card) with nothing drawn in it
  for (const e of document.querySelectorAll('.ovk .t, .ctile .pv, [data-tile]')) {
    if (!shown(e)) continue
    const r = e.getBoundingClientRect(); if (r.width < 40 || r.height < 40) continue
    const drawn = [...e.querySelectorAll('*')].some(k => shown(k) && (ownText(k).length || /^(IMG|svg|CANVAS|IFRAME|I)$/.test(k.tagName) || getComputedStyle(k).backgroundColor !== 'rgba(0, 0, 0, 0)' || getComputedStyle(k).borderTopWidth !== '0px' || getComputedStyle(k).boxShadow !== 'none'))
    if (!drawn && !e.innerText.trim()) out.push({ kind: 'empty-tile', what: label(e.closest('a, button, [role=button]') ?? e), where: path(e) })
  }
  const seen = new Set()
  return out.filter(f => { const k = f.kind + f.what + f.where; if (seen.has(k)) return false; seen.add(k); return true })
}
