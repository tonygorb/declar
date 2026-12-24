// A component's picture (24 Dec). It was cut out of the screenshot: at the edge of the first 1440 x 900, blurred on a sharp
// display, and only when it sat that high on the page. Now each component is photographed where it stands, as Playwright's own
// element screenshots do (scrolled to, then taken), whole and at twice the size: the instance that shows it best, with what is
// around it hidden for the moment of the picture, so no neighbor, sticky header or scroll box cuts it. Nothing in the app changes:
// the styles set for a picture are taken off again. A picture is only ever the component itself. A dialog that is closed has no
// element of its own, so the button that opens it is never shown as the dialog.
import { writeFileSync } from 'node:fs'
import type { Probe } from './capture.ts'

/** w and h: its size on the page, in CSS pixels (the file is twice that); bg: the surface it sat on */
export type Pic = { file: string; w: number; h: number; bg: string; /** How well it shows the component: of all its pages' pictures, the highest is shown */ score?: number; /** Where it is on the page's own capture, when it is on it */ crop?: { x: number; y: number; w: number; h: number } }
export type ChoicePics = { prop: string; word: string; pic: Pic; /** Drawn by the app's own component with this choice, on a page: no page picks it */ asked?: true }[]
export type Candidate = { at: number; w: number; h: number; crop?: Pic['crop']; /** Something shows in it, and how much it shows of the component: words over an icon alone, its own look over one a page restyled, a box over none */ text: boolean; words: boolean; /** Not a disabled one, which a person hardly sees as its usual look */ usable: boolean; plain: boolean; boxed: boolean; choices: Record<string, string> }

/** Which elements on the page each component drew: what React itself recorded, for a component written for React, and only for the
 *  others a guess by what its code puts there. A guess named a sidebar link Checkbox on a page where React had drawn none (24 Dec).
 *  Leaves them on the page for the marks (server/capture.ts) and for stage(). Runs in the page, so it uses no outside names. */
export function find(probe: Probe): Candidate[][] {
  type Info = { name?: string; owner?: Info; props?: Record<string, unknown> }
  type Fiber = { type?: unknown; return?: Fiber; alternate?: Fiber; memoizedProps?: Record<string, unknown>; _debugInfo?: Info[]; _debugOwner?: Fiber & Info }
  const nameOf = (type: unknown): string | undefined => { const t = type as { displayName?: string; name?: string; render?: unknown; type?: unknown } | null | undefined; return !t || typeof t === 'string' ? undefined : t.displayName || t.name || nameOf(t.render) || nameOf(t.type) }
  // On screen for a person: not see-through, and not shut in a closed part (an accordion's, a menu's) or a part that hides it
  const open = new Map<Element, DOMRect | undefined>()
  const room = (node: Element | null): DOMRect | undefined => {
    if (!node || node === document.body || node === document.documentElement) return undefined
    if (open.has(node)) return open.get(node)
    const above = room(node.parentElement), style = getComputedStyle(node), r = node.getBoundingClientRect()
    // A part that scrolls can bring it into view, unless the part itself is closed
    const cuts = /hidden|clip/.test(style.overflowX + style.overflowY), scrolls = /auto|scroll/.test(style.overflowX + style.overflowY)
    let mine = above
    if (cuts || (scrolls && (r.width < 2 || r.height < 2))) { const a = above ?? new DOMRect(-1e6, -1e6, 2e6, 2e6), left = Math.max(a.left, scrolls && !cuts ? r.left : r.left), top = Math.max(a.top, r.top); mine = new DOMRect(left, top, Math.max(0, Math.min(a.right, r.right) - left), Math.max(0, Math.min(a.bottom, r.bottom) - top)) }
    if (scrolls && r.width >= 2 && r.height >= 2) mine = undefined
    open.set(node, mine); return mine
  }
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect()
    // A line (a separator) is 1px one way
    if (Math.max(r.width, r.height) <= 1 || Math.min(r.width, r.height) < .5 || !(el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true } as never) ?? getComputedStyle(el).visibility !== 'hidden')) return false
    const inside = room(el.parentElement)
    return !inside || (Math.min(r.right, inside.right) - Math.max(r.left, inside.left) > Math.min(1, r.width / 2) && Math.min(r.bottom, inside.bottom) - Math.max(r.top, inside.top) > Math.min(1, r.height / 2))
  }
  /** Every name React has on this page, shown or not (a Toaster with no message yet draws nothing to see) */
  const anywhere = new Set<string>(), roots = new Set<Fiber>()
  type Group = { els: Element[]; fiber?: Fiber; own: boolean; props?: Record<string, unknown> }
  const groups = new Map<unknown, Group>(), byName = new Map<string, Group[]>()
  // Only a development build keeps names; one with server components keeps theirs beside the elements, in newer versions
  let named = false, server = false
  for (const el of document.querySelectorAll('body *')) {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'))
    if (!key) continue
    const host = (el as unknown as Record<string, Fiber>)[key]
    named ||= '_debugOwner' in host
    if (!roots.size || el.parentElement === document.body) { let top = host; while (top.return) top = top.return; roots.add((top as { stateNode?: { current?: Fiber } }).stateNode?.current ?? top) }
    let up: Fiber | undefined = host
    if (!server) for (let i = 0; up && i < 6; i++, up = up.return) if (up._debugInfo?.length) server = true
    if (!shown(el)) continue
    // What the component itself draws was made while it, or a part it draws, rendered: React keeps who made each element
    const owners = new Set<unknown>()
    for (let o: (Fiber & Info) | undefined = host._debugOwner, i = 0; o && i < 60; o = o._debugOwner ?? o.owner as (Fiber & Info) | undefined, i++) { owners.add(o); if (o.alternate) owners.add(o.alternate) }
    const add = (name: string | undefined, by: unknown, other: unknown, fiber: Fiber | undefined, props: Record<string, unknown> | undefined) => {
      if (!name) return
      let group = groups.get(by) ?? groups.get(other)
      if (!group) { group = { els: [], fiber, own: false, props }; groups.set(by, group); byName.set(name, [...(byName.get(name) ?? []), group]) }
      group.els.push(el)
      if (!host._debugOwner || owners.has(by) || (other && owners.has(other))) group.own = true
    }
    let fiber: Fiber | undefined = host
    do {
      for (const info of fiber!._debugInfo ?? []) add(info.name, info, undefined, undefined, info.props)
      fiber = fiber!.return
      if (fiber && typeof fiber.type !== 'string') add(nameOf(fiber.type), fiber, fiber.alternate, fiber, fiber.memoizedProps)
    } while (fiber && typeof fiber.type !== 'string')
  }
  const walk = [...roots]
  while (walk.length) {
    const fiber = walk.pop()! as Fiber & { child?: Fiber; sibling?: Fiber }, name = typeof fiber.type === 'string' ? undefined : nameOf(fiber.type)
    if (name) anywhere.add(name)
    for (const info of fiber._debugInfo ?? []) if (info.name) anywhere.add(info.name)
    if (fiber.child) walk.push(fiber.child)
    if (fiber.sibling) walk.push(fiber.sibling)
  }
  const kept: Group[] = [], page = window as unknown as { __declarShown: Group[]; __declarFound: { els: Element[]; choices: Record<string, string>; closed?: boolean }[][]; __next_f?: unknown }
  page.__declarShown = kept; page.__declarFound = []
  const sure = named && (server || !page.__next_f)
  const matches = (selector: string) => { try { return [...document.querySelectorAll(selector)].filter(shown) } catch { return [] } }
  return probe.components.map(c => {
    const drawn = c.drawn ? byName.get(c.drawn) : undefined
    const fits = new Set(matches(c.selector))
    // Its own elements; one it passes its look to (a Button drawn as a link) carries its class or slot; a part that opens is <Name>Content
    // An icon that shares its name (lucide's Command) is not the app's own Command
    let list = (drawn ?? []).filter(g => (g.own || (g.els.length === 1 && fits.has(g.els[0]))) && (c.icon || !g.els.every(el => el.tagName.toLowerCase() === 'svg')))
    if (!list.length && c.drawn) list = (byName.get(c.drawn + 'Content') ?? []).filter(g => g.own)
    // Written for React, and React kept its names: it isn't on this page. Another kind of component, or a finished build, is guessed
    if (!list.length && !drawn && !(sure && c.react)) list = [...fits].filter((el, i, every) => !every.some(other => other !== el && other.contains(el))).map(el => ({ els: [el], own: true }))
    const found: { els: Element[]; choices: Record<string, string> }[] = []
    page.__declarFound.push(found)
    // There, with nothing of its own to show: a dialog or a menu nobody opened
    if (!list.length && drawn?.length) (found as unknown as { closed?: number }).closed = drawn.length
    // "Not found" is said only where React would have named it
    else if (!list.length && !(sure && c.react && !c.unnamed && !(c.drawn && anywhere.has(c.drawn)))) (found as unknown as { unsure?: boolean }).unsure = true
    return list.map(group => {
      const rects = group.els.map(el => el.getBoundingClientRect())
      const w = Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left)), h = Math.max(...rects.map(r => r.bottom)) - Math.min(...rects.map(r => r.top))
      const choices: Record<string, string> = {}
      for (const choice of c.choices ?? []) {
        const value = group.props?.[choice.prop]
        if (typeof value === 'string' && choice.words.includes(value)) choices[choice.prop] = value
        else if (group.props && (value === undefined || value === null) && choice.fallback) choices[choice.prop] = choice.fallback
        else if (!group.props) {
          const marks = group.els.flatMap(el => [...el.classList, ...[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.value)]).map(v => v.toLowerCase())
          const word = choice.words.find(w => marks.some(m => m === w.toLowerCase() || m.endsWith('-' + w.toLowerCase())))
          if (word) choices[choice.prop] = word
        }
      }
      // A picture that didn't load shows its words in its place
      const broken = group.els.some(el => [el, ...el.querySelectorAll('img')].some(i => i.tagName === 'IMG' && (i as HTMLImageElement).complete && !(i as HTMLImageElement).naturalWidth && !!i.getAttribute('src')))
      kept.push(group); found.push({ els: group.els, choices })
      const x = Math.min(...rects.map(r => r.left)), y = Math.min(...rects.map(r => r.top)), left = Math.max(0, Math.floor(x)), top = Math.max(0, Math.floor(y))
      const crop = x < innerWidth - 4 && y < innerHeight - 4 && x + w > 4 && y + h > 4 ? { x: left, y: top, w: Math.max(1, Math.min(innerWidth, Math.ceil(x + w)) - left), h: Math.max(1, Math.min(innerHeight, Math.ceil(y + h)) - top) } : undefined
      return { at: kept.length - 1, w: Math.round(w), h: Math.round(h), ...(crop ? { crop } : {}), text: !broken && group.els.some(el => !!(el as HTMLElement).innerText?.trim() || !!el.querySelector('img, svg, canvas, video') || /^(IMG|SVG|CANVAS|INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)),
        words: !broken && group.els.some(el => /\p{L}{2}/u.test((el as HTMLElement).innerText ?? '') || !!(el as HTMLInputElement).placeholder),
        usable: !group.els.some(el => !group.els.some(o => o !== el && o.contains(el)) && el.matches(':disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])')),
        plain: !group.props?.className && !group.props?.style,
        boxed: group.els.some(el => { const s = getComputedStyle(el); return (s.backgroundColor !== 'transparent' && !/^rgba\(.*, 0\)$/.test(s.backgroundColor)) || parseFloat(s.borderTopWidth) > 0 }), choices }
    })
  })
}

/** Alone on its surface: scrolled to, what is beside it hidden, and nothing that holds it cutting it off */
function stage(at: number): { x: number; y: number; w: number; h: number } | undefined {
  const w = window as unknown as { __declarShown?: { els: HTMLElement[] }[]; __declarUndo?: (() => void)[] }
  const els = w.__declarShown?.[at]?.els.filter(el => el.isConnected)
  if (!els?.length) return undefined
  const undo: (() => void)[] = w.__declarUndo = []
  const set = (el: HTMLElement | SVGElement, name: string, value: string) => { const was = el.style.getPropertyValue(name), how = el.style.getPropertyPriority(name); el.style.setProperty(name, value, 'important'); undo.push(() => was ? el.style.setProperty(name, was, how) : el.style.removeProperty(name)) }
  els[0].scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior })
  const line = new Set<Element>(); for (const el of els) for (let node: Element | null = el; node; node = node.parentElement) line.add(node)
  for (const node of line) {
    if (els.includes(node as HTMLElement)) continue
    for (const beside of node.children) if (!line.has(beside) && 'style' in beside) set(beside as HTMLElement, 'visibility', 'hidden')
    const style = getComputedStyle(node)
    // A holder's own edge isn't the component's
    if (parseFloat(style.borderTopWidth) || parseFloat(style.borderBottomWidth) || parseFloat(style.borderLeftWidth)) set(node as HTMLElement, 'border-color', 'transparent')
    if (style.boxShadow !== 'none') set(node as HTMLElement, 'box-shadow', 'none')
    if (node !== document.body && node !== document.documentElement && /auto|scroll|hidden|clip/.test(style.overflowX + style.overflowY)) set(node as HTMLElement, 'overflow', 'visible')
  }
  // One that fills a wide page would be too small to read on a card. It is laid out again in 480px, as on a narrower page, when that
  // makes it larger there and nothing in it spills (24 Dec, Decided overnight). Undone with the rest
  const card = (r: DOMRect) => Math.min(1, 330 / r.width, 132 / r.height), only = els.length === 1 ? els[0] : undefined
  const was = only?.getBoundingClientRect()
  if (only && was && was.width > 640 && !/^(TABLE|TR|THEAD|TBODY|IMG|VIDEO|CANVAS|svg)$/i.test(only.tagName)) {
    const from = undo.length
    for (const [name, value] of [['width', '480px'], ['min-width', '0'], ['max-width', '480px'], ['flex', 'none'], ['justify-self', 'center']]) set(only, name, value)
    const now = only.getBoundingClientRect()
    const spills = only.scrollWidth > only.clientWidth + 1 || [...only.querySelectorAll('*')].some(el => { const r = el.getBoundingClientRect(); return r.width > 1 && r.right > now.right + 2 })
    if (spills || Math.abs(now.width - 480) > 2 || card(now) < card(was) * 1.2) for (const back of undo.splice(from).reverse()) back()
  }
  const rects = els.map(el => el.getBoundingClientRect())
  const left = Math.min(...rects.map(r => r.left)), top = Math.min(...rects.map(r => r.top)), right = Math.max(...rects.map(r => r.right)), bottom = Math.max(...rects.map(r => r.bottom))
  return { x: left + scrollX, y: top + scrollY, w: right - left, h: bottom - top }
}
function clear() { const w = window as unknown as { __declarUndo?: (() => void)[] }; for (const undo of (w.__declarUndo ?? []).reverse()) undo(); w.__declarUndo = [] }

// A layout taller than this isn't shown whole on a card anyway
const most = { w: 1440, h: 2400 }
const fits = (c: Candidate) => c.w <= most.w && c.h <= most.h
const better = (c: Candidate) => (c.text ? 64 : 0) + (c.w >= 24 && c.h >= 16 ? 32 : 0) + (c.words ? 16 : 0) + (c.usable ? 8 : 0) + (c.plain ? 4 : 0) + (c.boxed ? 2 : 0) + (c.h <= 900 ? 1 : 0)

/** The pictures one mode of the app has so far, over all its pages: the best one of each stays */
export class Album {
  /** "Button", or "Button size lg", and how well its picture shows it: a page that shows it better replaces it */
  score = new Map<string, number>()
}
type Taken = { name: string; pic?: Pic; choices?: ChoicePics }

/** Photographs what the album doesn't have yet of the components on this page. name(n): the picture's file, folder: where it goes */
export async function picturesOf(page: any, probe: Probe, found: Candidate[][], album: Album, folder: string, name: (n: number) => string, /** The color of its corner, which is what it sits on; none when it is one flat color */ surface: (png: Buffer) => string | undefined): Promise<Taken[]> {
  const session = await page.context().newCDPSession(page).catch(() => undefined)
  if (!session) return []
  let n = 0
  const take = async (c: Candidate): Promise<Pic | undefined> => {
    try {
      await page.evaluate(stage, c.at)
      // Drawn on scroll (a fade in, a picture loaded late) is waited for, and measured once it stands
      await page.waitForTimeout(120)
      let last: Buffer | undefined, at: Awaited<ReturnType<typeof stage>>
      for (let i = 0; i < 6; i++) {
        await page.evaluate(clear)
        at = await page.evaluate(stage, c.at)
        if (!at || Math.max(at.w, at.h) < 2 || at.w > most.w * 1.5 || at.h > most.h) return undefined
        // 2px around it for a ring or a shadow's edge, as its cut-out had
        const clip = { x: Math.max(0, at.x - 2), y: Math.max(0, at.y - 2), width: at.w + 4, height: at.h + 4, scale: 2 }
        const { data } = await session.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true })
        const next = Buffer.from(data, 'base64')
        if (last?.equals(next)) break
        last = next
        await page.waitForTimeout(100)
      }
      const bg = last && surface(last)
      if (!last || !at || !bg) return undefined
      const file = name(n++)
      writeFileSync(folder + '/' + file, last)
      return { file, w: Math.round(at.w) + 4, h: Math.round(at.h) + 4, bg, ...(c.crop ? { crop: c.crop } : {}) }
    } catch { return undefined } finally { await page.evaluate(clear).catch(() => undefined) }
  }
  const out: Taken[] = []
  try {
    for (const [i, candidates] of found.entries()) {
      const c = probe.components[i], taken: Taken = { name: c.name }
      const usual = (x: Candidate) => (c.choices ?? []).filter(choice => x.choices[choice.prop] === choice.fallback).length
      // Its usual look first; among those that show it as well, the one that differs least from it
      const score = (x: Candidate) => better(x) * 10 + usual(x)
      const ranked = candidates.filter(fits).sort((a, b) => score(b) - score(a))
      const best = async (key: string, from: Candidate[]) => {
        for (const x of from.slice(0, 3)) {
          if (score(x) <= (album.score.get(key) ?? -1)) return undefined
          const pic = await take(x)
          if (pic) { album.score.set(key, score(x)); return { ...pic, score: score(x) } }
        }
      }
      const pic = await best(c.name, ranked)
      if (pic) taken.pic = pic
      for (const choice of c.choices ?? []) for (const word of choice.words) {
        const own = await best(c.name + ' ' + choice.prop + ' ' + word, ranked.filter(x => x.choices[choice.prop] === word))
        if (own) taken.choices = [...(taken.choices ?? []), { prop: choice.prop, word, pic: own }]
      }
      if (taken.pic || taken.choices) out.push(taken)
    }
  } finally { await session.detach().catch(() => undefined) }
  return out
}
