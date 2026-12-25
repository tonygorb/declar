// The app's components, live (design sc-std-component, sc-components, 24 Dec): each runs from the app's own code in a closed frame that
// can't reach this page (server/live.ts). A list draws all its components in one frame laid over its tiles, since every frame costs
// memory; a component that opens over the whole page, like a menu, gets a small frame of its own, held open.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { liveState } from '../../server/live-run.ts'
import type { Control, LiveDoc, Piece, Value } from '../../server/live-doc.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { request } from '../api.ts'
import { Copy } from './code-block.tsx'
import { Icon } from './icons.tsx'
import { cx, useCompact } from './shell.tsx'
import './live.css'

export type LiveState = ReturnType<typeof liveState>
export type Props = Record<string, Value>
/** What a frame is asked to draw: a component's example with these props, or one of its states held on */
export type Ask = { name: string; /** Which example of it: a frame that holds another one says so */ v?: string; props?: Props; parts?: Record<string, Props>; force?: 'hover' | 'focus'; /** The part the state is held on */ part?: string; /** An icon in place of its words */ icon?: boolean }
export type Said = { drawn?: { width: number; height: number; empty: boolean; /** Still empty after a while */ settled?: boolean }; failed?: string; /** The frame is older than its example */ missing?: boolean; states?: string[]; opens?: boolean; own?: boolean; box?: { x: number; y: number; w: number; h: number } }

// ---------- The copy that runs them: it starts by itself once the person has said yes, and only for a page that shows components
const askedNow = 'declar-live'
/** A project whose components can run: its own code, with components in its system */
export const liveOn = ({ repo, library, initialized, system }: Workspace) => repo.id !== 'example' && !library && initialized && Object.keys(system.components).length > 0
/** What was heard last, for the way back to a list. One project's alone, since opening another's components closes this one's copy,
 *  and not for long: a copy nobody looks at is closed too (server/live-run.ts) */
let heardLast: { repo: string; live: LiveState | null; at: number } | undefined
const lastFor = (repo: string) => heardLast?.repo === repo && heardLast.live && Date.now() - heardLast.at < 5 * 60_000 ? heardLast : undefined
/** undefined until Declar has said whether they run, and a page waits for that: guessing showed one thing and then another (the maintainer,
 *  24 Dec). null when it couldn't say */
export function useLive(workspace: Workspace): LiveState & { start: (yes?: boolean) => void } | null | undefined {
  const { repo, revision } = workspace, on = liveOn(workspace)
  const [state, keep] = useState<{ repo: string; live: LiveState | null } | undefined>(() => lastFor(repo.id)), [asked, ask] = useState(0)
  const setState = useCallback((next: { repo: string; live: LiveState }) => { heardLast = { ...next, at: Date.now() }; keep(was => was?.repo === next.repo && JSON.stringify(was.live) === JSON.stringify(next.live) ? was : next) }, [])
  useEffect(() => {
    if (!on) return
    let current = true, timer = 0, started = false
    const at = '/api/workspace/' + repo.id
    const look = async () => {
      if (document.hidden) { timer = window.setTimeout(() => void look(), 5000); return }
      let live: LiveState | undefined
      try {
        live = await request<LiveState>(at + '/live')
        // Started once per visit, and again when a component is new or changed; one that failed is not started over and over
        if (current && live.agreed && !live.writing && (live.state === 'off' && !started || live.state === 'ready' && live.waiting.length > 0 && !started)) { started = true; live = await request<LiveState>(at + '/live-start', {}) }
        else if (live.state === 'off' && !live.agreed) started = false
      } catch { /* asked again below */ }
      if (!current) return
      const next = live
      if (next) setState({ repo: repo.id, live: next }); else keep(was => was?.repo === repo.id ? was : { repo: repo.id, live: null })
      timer = window.setTimeout(() => void look(), next?.state === 'starting' || next?.writing ? 1000 : next?.state === 'ready' ? 30_000 : 5000)
    }
    void look()
    // Something was just asked of it: looked at now
    const now = () => { clearTimeout(timer); void look() }
    window.addEventListener(askedNow, now)
    return () => { current = false; clearTimeout(timer); window.removeEventListener(askedNow, now) }
  }, [repo.id, revision, on, asked])
  // The person's yes, said once per project; or another try after the app didn't start
  const start = useCallback((yes = false) => { void request<LiveState>('/api/workspace/' + repo.id + '/live-start', yes ? { yes: true, ...(state?.live?.shut ? {} : { open: true }) } : {}).then(live => setState({ repo: repo.id, live }), () => undefined).then(() => ask(n => n + 1)) }, [repo.id, state?.live?.shut])
  return useMemo(() => on && state?.repo === repo.id ? state.live && { ...state.live, start } : undefined, [on, state, repo.id, start])
}
/** "Ask Declar to fix", for one or for all that need it: the agent writes each example once more first. What still fails then is in the
 *  app's code, and the conversation is asked once, with each one's reason */
export function useFix(repo: string, live: LiveState | null | undefined, ask?: (failed: { id: string; say: string }[]) => void) {
  const waiting = useRef(new Set<string>()), run = useRef(ask); run.current = ask
  const failed = live && !live.writing ? Object.entries(live.components).flatMap(([id, c]) => c.cant?.tried ? [id] : []).join('\n') : ''
  useEffect(() => {
    const now = failed.split('\n').filter(id => waiting.current.has(id)); if (!now.length || !live) return
    // One request for all: the last ones are still being drawn for the first time
    const timer = setTimeout(() => { const still = now.filter(id => waiting.current.delete(id)); if (still.length) run.current?.(still.flatMap(id => { const cant = live.components[id]?.cant; return cant ? [{ id, say: cant.say }] : [] })) }, waiting.current.size > now.length ? 4000 : 0)
    return () => clearTimeout(timer)
  }, [failed])
  return useCallback((...ids: string[]) => {
    const all = ids.flatMap(id => { const cant = live?.components[id]?.cant; return cant ? [{ id, ...cant }] : [] }), fresh = all.filter(c => !c.tried).map(c => c.id)
    if (!all.length) return
    if (!fresh.length) return run.current?.(all)
    void request('/api/workspace/' + repo + '/live-again', { components: fresh }).then(() => { for (const { id } of all) waiting.current.add(id); window.dispatchEvent(new Event(askedNow)) }, () => run.current?.(all))
  }, [repo, live])
}
/** Which examples can be drawn now */
export const stampOf = (live: LiveState) => Object.entries(live.components).flatMap(([id, c]) => c.frame ? [id + c.v] : []).join()
export const darkMode = (mode: string) => /dark|night|black/i.test(mode)

/** The one row over the plain list while nothing runs: the question, the wait, or why the app didn't start (design cp-before,
 *  cp-list-starting, cp-wont-start) */
export function LiveRow({ live, one }: { /** On a component's own page (sc-std-component-before) */ one?: boolean; live: LiveState & { start: (yes?: boolean) => void } }) {
  if (live.state === 'starting' || live.state === 'off' && live.agreed) return <div className="behind lask" role="status"><span className="d-dots"><i /><i /><i /><i /></span><span>Starting a copy of your app to show these live.</span></div>
  if (live.state === 'off') return <div className="behind lask"><Icon name="app-window" size={16} /><span>Declar runs a copy of your app. {live.agent} writes and updates examples on your plan.{!live.shut && ' On this computer the copy isn’t closed off. It runs like your app does when you start it yourself, but without your keys.'}</span>
    <div className="btns"><button className="d-btn primary" onClick={() => live.start(true)}>{one ? 'Show it live' : 'Show them live'}</button></div></div>
  const again = (first: boolean) => <button className={cx('d-btn', first && 'primary')} onClick={() => live.start()}>Check again</button>
  return <div className="behind lask"><Icon name="app-window" size={16} /><span>{live.stuck === 'packages' ? 'Your app’s packages aren’t installed yet. Run ' + live.install + ' in its folder, then try again.'
    : live.stuck === 'other' ? 'I can’t show components live in this app yet. It works in most Next.js and Vite apps with React.'
      : live.stuck === 'signin' ? 'Your app opens on its sign-in. ' + live.agent + ' may be able to fix it.' : 'Your app didn’t start. ' + live.agent + ' may be able to fix it.'}</span>
    {live.stuck !== 'other' && <div className="btns">{live.request && <Copy text={live.request} bare className="d-btn primary">Copy request</Copy>}{again(!live.request)}</div>}</div>
}

/** The address of a frame, with what it is asked to draw */
const framed = (address: string, ask: object) => address.replace(/#.*$/, '') + '#' + encodeURIComponent(JSON.stringify(ask))
const heard = (event: MessageEvent, frame: HTMLIFrameElement | null) => frame && event.source === frame.contentWindow && event.data && typeof event.data.declar === 'object' ? event.data.declar as Record<string, unknown> : undefined
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const reported = new Set<string>()

// ---------- Many in one frame
type Place = { ask: Ask; el: HTMLElement; width?: number }
type Board = { bad: (id: string, why: string) => void; /** A frame opened again and again without its example */ lost: (id: string) => void; gone: (id: string) => boolean; put: (id: string, place: Place | undefined) => void; said: Record<string, Said>; address: string; dark: boolean; max: number }
const BoardContext = createContext<Board | undefined>(undefined)

/** Holds tiles, and lays the one frame that draws them over them. `address` is the live state's `tiles`; none, and tiles stay plain */
export function LiveBoard({ repo, address, dark, max = 1, busy = false, stamp = '', onSaid, children }: { /** Which examples there are: a frame opened with others is opened anew before it draws one more, since its packages may have been made again since */ stamp?: string; /** Examples are still being written, and packages made ready for them: what stops meanwhile is judged after */ busy?: boolean; /** The largest a component is drawn: a phone's small tiles draw at .7 */ max?: number; repo: string; address?: string; dark: boolean; onSaid?: (said: Record<string, Said>) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), places = useRef(new Map<string, Place>()), near = useRef(new Set<string>())
  const [said, setSaid] = useState<Record<string, Said>>({}), [ready, setReady] = useState(false), [round, setRound] = useState(0), skip = useRef(new Set<string>()), last = useRef<{ id: string; at: number }>(undefined)
  /** How often the frame was opened again for one */
  const tries = useRef(new Map<string, number>())
  const stampNow = useRef(stamp), opened = useRef(''), drawn = useRef(new Set<string>()); stampNow.current = stamp
  const sent = useRef(''), saidNow = useRef(said); saidNow.current = said
  const up = useRef(false)
  const post = useCallback(() => {
    const root = box.current?.getBoundingClientRect(), to = frame.current?.contentWindow
    if (!root || !to) return
    const tiles = [...places.current].filter(([id, p]) => near.current.has(id) && !skip.current.has(id) && !p.width && !saidNow.current[id]?.own && !(saidNow.current[id]?.opens && !p.ask.force)).map(([id, { ask, el }]) => {
      const r = el.getBoundingClientRect()
      return { ...ask, id, max, x: r.x - root.x, y: r.y - root.y, w: r.width, h: r.height, r: getComputedStyle(el).borderRadius }
    })
    const more = tiles.filter(t => !drawn.current.has(t.id + ' ' + t.v))
    if (more.length && opened.current !== stampNow.current) { opened.current = stampNow.current; up.current = false; setRound(n => n + 1); return }
    for (const t of more) drawn.current.add(t.id + ' ' + t.v)
    const next = JSON.stringify({ tiles, dark })
    if (next === sent.current) return
    sent.current = next
    to.postMessage({ declar: { tiles, dark } }, '*')
  }, [dark, max])
  const postRef = useRef(post); postRef.current = () => { if (up.current) post() }
  const watch = useRef<IntersectionObserver>(undefined)
  // Only those near the screen run; one that has come near stays
  useEffect(() => {
    const seen = new IntersectionObserver(list => { let more = false; for (const e of list) if (e.isIntersecting) for (const [id, p] of places.current) if (p.el === e.target && !near.current.has(id)) { near.current.add(id); more = true } if (more) { postRef.current(); setSaid(was => ({ ...was })) } }, { rootMargin: '300px 0px' })
    watch.current = seen
    for (const p of places.current.values()) seen.observe(p.el)
    const size = new ResizeObserver(() => postRef.current())
    size.observe(box.current!)
    return () => { seen.disconnect(); size.disconnect(); watch.current = undefined }
  }, [])
  const put = useCallback((id: string, place: Place | undefined) => {
    const was = places.current.get(id)
    // Another example than the one it had: what was heard of that one is over
    if (place && was && was.ask.v !== place.ask.v) { tries.current.delete(id); skip.current.delete(id); setSaid(({ [id]: _, ...rest }) => rest) }
    if (place) { places.current.set(id, place); if (was?.el !== place.el) watch.current?.observe(place.el) } else { if (was) watch.current?.unobserve(was.el); places.current.delete(id); near.current.delete(id) }
  }, [])
  // Moved, searched or changed: the frame is told after every draw of the page, and only of what differs
  useLayoutEffect(() => { if (ready) post() })
  useEffect(() => {
    sent.current = ''; up.current = false; opened.current = stampNow.current; drawn.current = new Set(); setReady(false)
    const hear = (event: MessageEvent) => {
      const got = heard(event, frame.current)
      if (!got) return
      // It says so again when it starts over: it holds nothing then
      if (got.ready) { up.current = true; sent.current = ''; setReady(true); postRef.current(); return }
      if (typeof got.drawing === 'string') { last.current = { id: got.drawing, at: Date.now() }; return }
      const id = typeof got.own === 'string' ? got.own : got.id
      if (typeof id !== 'string') return
      if (last.current?.id === id) last.current = undefined
      const { id: _, own, ...rest } = got
      setSaid(was => { const next = { ...was[id], ...rest as Said, ...(own ? { own: true } : {}) }; return same(was[id], next) ? was : { ...was, [id]: next } })
    }
    window.addEventListener('message', hear)
    // A component that never lets the frame draw again: the frame is opened anew without it
    const stuck = setInterval(() => { if (last.current && Date.now() - last.current.at > 12_000 && !document.hidden) { const { id } = last.current; last.current = undefined; skip.current.add(id); setSaid(was => ({ ...was, [id]: { ...was[id], failed: 'It kept the page busy and never finished.' } })); setRound(n => n + 1) } }, 3000)
    return () => { window.removeEventListener('message', hear); clearInterval(stuck) }
  }, [address, round])
  useEffect(() => { onSaid?.(said) }, [said, onSaid])
  // Packages may still be made ready while the first page asks for them: what stopped is opened once more before anyone hears of it
  // A frame older than an example is opened again too, a few times: that is never a failure of the component
  const due = (id: string, s: Said) => (s.failed && !skip.current.has(id) || s.missing) && (tries.current.get(id) ?? 0) < (s.missing || notLoaded(s) ? 3 : 1)
  useEffect(() => { if (!busy) tries.current.clear() }, [address, busy])
  const wait = Object.entries(said).filter(([id, s]) => due(id, s)).map(([id]) => id).join('\n')
  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => { const ids = new Set(wait.split('\n')); for (const id of ids) tries.current.set(id, (tries.current.get(id) ?? 0) + 1); setSaid(was => Object.fromEntries(Object.entries(was).filter(([id]) => !ids.has(id)))); setRound(n => n + 1) }, 1500)
    return () => clearTimeout(timer)
  }, [wait])
  // What stopped goes back to Declar once, for the agent's second try
  useEffect(() => { for (const [id, s] of Object.entries(said)) { const ask = places.current.get(id)?.ask; if (ask && id === ask.name && !busy && !due(id, s)) tellFailed(repo, address, ask, s) } }, [said, repo, address, round, busy])
  const bad = useCallback((id: string, why: string) => setSaid(was => was[id]?.failed ? was : { ...was, [id]: { ...was[id], failed: why } }), [])
  const lost = useCallback((id: string) => { tries.current.set(id, 3); setSaid(was => ({ ...was, [id]: { ...was[id], missing: true } })) }, [])
  const board = useMemo(() => ({ gone: (id: string) => (tries.current.get(id) ?? 0) >= 3, bad, lost, put, said, address: address ?? '', dark, max }), [bad, lost, put, said, address, dark, max])
  return <div className="lboard" ref={box}><BoardContext.Provider value={board}>{children}</BoardContext.Provider>
    {address && <iframe key={address + round} ref={frame} className="lover" inert tabIndex={-1} aria-hidden="true" sandbox="allow-scripts" title="" style={{ colorScheme: dark ? 'dark' : 'light' }} src={framed(address, { tiles: true, dark })} />}</div>
}
/** Its files didn't come: a busy computer is enough for that, so it is opened again a few times */
const notLoaded = (said?: Said) => /dynamically imported module|importing a module script|Its code didn’t load/i.test(said?.failed ?? '')
function tellFailed(repo: string, address: string | undefined, { name, v }: Ask, said: Said) {
  const why = said.failed ?? (said.drawn?.settled && said.drawn.empty && !said.opens && !said.own ? 'It drew nothing.' : undefined), key = [repo, address, name, v].join(' ')
  if (!address || !why || reported.has(key)) return
  reported.add(key); void request('/api/workspace/' + repo + '/live-failed', { component: name, why: why.slice(0, 400), v }).then(() => window.dispatchEvent(new Event(askedNow)), () => reported.delete(key))
}

/** One component's place in a list or a section. It takes no pointer and no keyboard: what is around it opens its page */
export function LiveTile({ id, ask, width, className }: { id: string; ask?: Ask; /** The window it needs to show at all */ width?: number; className: string }) {
  const board = useContext(BoardContext)!, el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { board.put(id, ask && el.current ? { ask, el: el.current, width } : undefined) })
  useEffect(() => () => board.put(id, undefined), [id])
  const said = board.said[id], own = !!ask && !!board.address && !said?.failed && (said?.own || said?.opens || !!width)
  if ((said?.missing || notLoaded(said)) && board.gone(id)) return <div ref={el} className={cx(className, 'ltile none')}><b>Can’t be shown yet</b><span>It stopped with an error</span></div>
  return <div ref={el} className={cx(className, 'ltile')} data-live={ask ? id : undefined}>{own && <OwnFrame address={board.address} ask={ask} dark={board.dark} max={board.max} width={width} held={said?.opens || said?.own || !!ask.part} onBad={why => board.bad(id, why)} onLost={() => board.lost(id)} />}</div>
}

/** A frame of its own, larger than its tile, moved so that what the component shows is in the middle */
export function OwnFrame({ address, ask, dark, max = 1, width, held, onBad, onLost }: { onLost?: () => void; onBad?: (why: string) => void; max?: number; address: string; ask: Ask; dark: boolean; width?: number; held?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null), at = useRef<HTMLDivElement>(null), [box, setBox] = useState<Said['box']>(), [color, setColor] = useState<string>(), [near, setNear] = useState(false), [size, setSize] = useState({ w: 0, h: 0 }), bad = useRef(onBad), [round, setRound] = useState(0), lost = useRef(onLost); bad.current = onBad; lost.current = onLost
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) setNear(true) }, { rootMargin: '300px 0px' }), sized = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    seen.observe(at.current!); sized.observe(at.current!)
    return () => { seen.disconnect(); sized.disconnect() }
  }, [])
  useEffect(() => {
    let turn = 0
    const hear = (event: MessageEvent) => { const got = heard(event, frame.current); if (!got) return; if (got.missing) { clearTimeout(turn); turn = window.setTimeout(() => round < 3 ? setRound(round + 1) : lost.current?.(), 1500); return } const drawn = got.drawn as Said['drawn']; if (typeof got.failed === 'string') bad.current?.(got.failed); else if (drawn?.settled && drawn.empty) bad.current?.('It drew nothing.'); if (got.box) { setBox(got.box as Said['box']); setColor(typeof got.color === 'string' ? got.color : undefined) } }
    window.addEventListener('message', hear)
    return () => { window.removeEventListener('message', hear); clearTimeout(turn) }
  }, [round])
  const wide = width ?? 640, tall = 520, scale = box && size.w ? Math.min(max, (size.w - 24) / Math.max(1, box.w), (size.h - 24) / Math.max(1, box.h)) : 1
  const style: CSSProperties = { width: wide, height: tall, colorScheme: dark ? 'dark' : 'light', ...(box ? { transform: `translate(${size.w / 2 - (box.x + box.w / 2) * scale}px, ${size.h / 2 - (box.y + box.h / 2) * scale}px) scale(${scale})` } : { visibility: 'hidden' }) }
  return <div className="lown" ref={at} style={{ backgroundColor: color }}>{near && <iframe key={round} ref={frame} inert tabIndex={-1} aria-hidden="true" sandbox="allow-scripts" title="" style={style} src={framed(address, { ...ask, dark, held: held ? 'open' : true, ...(width ? { full: true } : {}) })} />}</div>
}

/** The component itself, to try: its props change it in place, and what just happened is said over it for a moment */
export function LiveMain({ repo, address, ask, dark, title, width, busy = false, low = false, onSaid }: { /** A phone's smaller room */ low?: boolean; busy?: boolean; repo: string; address: string; ask: Ask; dark: boolean; title: string; width?: number; onSaid: (said: Said) => void }) {
  const frame = useRef<HTMLIFrameElement>(null), [event, setEvent] = useState(''), [on, setOn] = useState(false), [tall, setTall] = useState(low ? 200 : 280), [room, setRoom] = useState(0), at = useRef<HTMLDivElement>(null), clicks = useRef(0), now = useRef({ ask, dark }); now.current = { ask, dark }
  // While examples are written nothing is judged, and what stopped then is opened once more after
  const waits = useRef(busy); useEffect(() => { const was = waits.current; waits.current = busy; if (was && !busy && said.current.failed) setRound(n => n + 1) }, [busy])
  const said = useRef<Said>({}), done = useRef(false), [round, setRound] = useState(0)
  useEffect(() => { const sized = new ResizeObserver(([e]) => setRoom(e.contentRect.width)); sized.observe(at.current!); return () => sized.disconnect() }, [])
  // One that needs a wider window than there is room for is drawn at that width, smaller
  const scale = width && room && width > room ? room / width : 1
  const first = useMemo(() => framed(address, { ...ask, dark, ...(width ? { full: true } : {}) }), [address, ask.name, ask.v])
  const post = () => frame.current?.contentWindow?.postMessage({ declar: { props: now.current.ask.props ?? {}, parts: now.current.ask.parts ?? {}, icon: !!now.current.ask.icon, dark: now.current.dark } }, '*')
  useEffect(post, [JSON.stringify(ask), dark])
  useEffect(() => {
    let off = 0, back = 0
    said.current = {}; done.current = false; clicks.current = 0
    const hear = (message: MessageEvent) => {
      const got = heard(message, frame.current)
      if (!got) return
      if (got.ready) return post()
      if (got.missing) { if (round < 3) back = window.setTimeout(() => setRound(round + 1), 1500); return }
      if (typeof got.event === 'string') {
        if (got.event === 'Closed') return
        if (got.event === 'Clicked') clicks.current++
        setEvent(got.event === 'Clicked' ? 'Clicked ' + clicks.current + (clicks.current === 1 ? ' time' : ' times') : got.event.slice(0, 80)); setOn(true)
        clearTimeout(off); off = window.setTimeout(() => setOn(false), 2400)
        return
      }
      said.current = { ...said.current, ...got as Said }
      // A tall one gets the room it needs when it first shows; after that nothing moves
      if (got.box && !done.current) { done.current = true; setTall(Math.max(!low ? 280 : said.current.opens ? 248 : 200, Math.min(640, Math.round((said.current.drawn?.height ?? 0) + 48)))) }
      onSaid(said.current)
      if (said.current.failed && round < (notLoaded(said.current) ? 3 : 1)) { setTimeout(() => setRound(round + 1), 1500); return }
      if (!waits.current) tellFailed(repo, address, now.current.ask, said.current)
    }
    window.addEventListener('message', hear)
    return () => { window.removeEventListener('message', hear); clearTimeout(off); clearTimeout(back) }
  }, [first, round])
  return <div className="live lg" ref={at} style={{ height: tall }}><iframe key={first + round} ref={frame} sandbox="allow-scripts" title={title} style={{ colorScheme: dark ? 'dark' : 'light', ...(width ? { width, margin: '0 auto', ...(scale < 1 ? { height: tall / scale, transform: `scale(${scale})`, transformOrigin: '0 0', margin: 0 } : {}) } : {}) }} src={first} />
    <div className={cx('said', on && 'is-on')} aria-live="polite">{event && <span>{event}</span>}</div></div>
}

// ---------- One list for every choice, 2 options or 100: a menu at its field, a sheet from the bottom on a phone, a search past 8
export function Choice({ name, options, value, usual, pick, className, children }: { name: string; options: string[]; value: string; usual?: string; pick: (value: string) => void; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), field = useRef<HTMLButtonElement>(null)
  return <><button type="button" ref={field} className={className} aria-haspopup="listbox" aria-expanded={open} aria-label={name + ': ' + value} onClick={() => setOpen(!open)} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) } }}>{children}</button>
    {open && <ChoiceList name={name} options={options} value={value} usual={usual} field={field.current!} pick={pick} close={back => { setOpen(false); if (back) field.current?.focus({ preventScroll: true }) }} />}</>
}
function ChoiceList({ name, options, value, usual, field, pick, close }: { name: string; options: string[]; value: string; usual?: string; field: HTMLElement; pick: (value: string) => void; close: (back?: boolean) => void }) {
  const phone = useCompact(), long = options.length > 8, wrap = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(''), shown = options.filter(o => o.toLowerCase().includes(q.trim().toLowerCase())), [on, setOn] = useState(() => Math.max(0, options.indexOf(value))), [style, setStyle] = useState<CSSProperties>({ opacity: 0 }), [max, setMax] = useState<number>()
  const choose = (i: number) => { if (shown[i] === undefined) return; close(true); pick(shown[i]) }
  // Beside its field and out of the page's flow, so nothing moves; over the field where there is more room there
  useLayoutEffect(() => {
    if (phone) { setStyle({}); (list.current)!.focus({ preventScroll: true }); return }
    const menu = wrap.current!.querySelector<HTMLElement>('.choose')!, f = field.getBoundingClientRect(), extra = menu.offsetHeight - list.current!.offsetHeight, tall = extra + Math.min(264, list.current!.scrollHeight)
    const below = innerHeight - f.bottom - 14, above = f.top - 62, up = tall > below && above > below, right = field.classList.contains('d-btn')
    setMax(Math.max(96, Math.min(264, (up ? above : below) - extra)))
    setStyle({ position: 'fixed', ...(up ? { bottom: innerHeight - f.top + 6 } : { top: f.bottom + 6 }), ...(right ? { right: document.documentElement.clientWidth - f.right, minWidth: 160 } : { left: f.left, minWidth: f.width }) })
    ;(search.current ?? list.current!).focus({ preventScroll: true })
  }, [phone])
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node) && !field.contains(event.target as Node)) close() }
    const blur = () => setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME') close() }), moved = (event: Event) => { if (!wrap.current?.contains(event.target as Node)) close() }
    document.addEventListener('pointerdown', away, true); window.addEventListener('blur', blur); window.addEventListener('resize', moved); document.addEventListener('scroll', moved, true)
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', moved); document.removeEventListener('scroll', moved, true) }
  }, [])
  // Scrolls the list, never the page
  useLayoutEffect(() => { const box = list.current!, it = box.children[on] as HTMLElement | undefined; if (it) box.scrollTop = Math.max(it.offsetTop - box.offsetTop + it.offsetHeight - box.clientHeight, Math.min(box.scrollTop, it.offsetTop - box.offsetTop)) }, [on, q, max])
  const keys = (event: React.KeyboardEvent) => {
    const to = event.key === 'ArrowDown' ? Math.min(on + 1, shown.length - 1) : event.key === 'ArrowUp' ? Math.max(on - 1, 0) : !long && event.key === 'Home' ? 0 : !long && event.key === 'End' ? shown.length - 1 : undefined
    if (to !== undefined) { event.preventDefault(); setOn(to) } else if (event.key === 'Enter' || event.key === ' ' && !long) { event.preventDefault(); choose(on) } else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); close(true) }
  }
  return createPortal(<div ref={wrap} style={{ display: 'contents' }} onKeyDown={keys}>{phone && <div className="msheet-scrim" onClick={() => close(true)} />}
    <div className={cx('d-menu', phone && 'msheet', 'choose')} role="dialog" aria-label={name} style={style}>{phone && <div className="hd">{name}</div>}
      {long && <input ref={search} className="d-field q" type="text" placeholder={'Search ' + options.length} aria-label="Search" value={q} onChange={event => { setQ(event.target.value); setOn(0) }} />}
      <div className="opts" ref={list} role="listbox" tabIndex={-1} aria-label={name} aria-activedescendant={shown.length ? 'choice-' + on : undefined} style={{ maxHeight: phone ? undefined : max }}>{shown.length ? shown.map((o, i) => <div key={o} id={'choice-' + i} className={cx('it', i === on && 'on')} role="option" aria-selected={o === value} onPointerMove={() => { if (i !== on) setOn(i) }} onClick={() => choose(i)}>
        <span>{o}</span>{o === usual && o !== 'default' && <small>Default</small>}<span className="sp" style={{ flex: 1 }} />{o === value && <Icon name="check" size={14} />}</div>) : <div className="hd">Nothing found</div>}</div></div></div>,
  (phone ? document.querySelector('.phone') : null) ?? document.querySelector('.d') ?? document.body)
}
/** Light and Dark, one width whichever is on */
export function LiveMode({ modes, mode, setMode }: { modes: string[]; mode: string; setMode: (mode: string) => void }) {
  if (modes.length < 2) return null
  return <Choice name="Mode" options={modes} value={mode} pick={setMode} className="d-btn"><Icon name="circle-half" size={14} /><span className="mnow">{mode}{modes.filter(m => m !== mode).map(m => <i key={m} aria-hidden="true">{m}</i>)}</span><Icon name="caret-down" size={12} /></Choice>
}

// ---------- A component's choices, and the code that follows them
export function ControlField({ control, value, set }: { control: Control; value: Value | undefined; set: (value: Value) => void }) {
  const [typed, setTyped] = useState(String(value ?? '')), { label } = control
  if (control.kind === 'switch') return <div className="prop flip"><span className="k">{label}</span><button type="button" className="sw" role="switch" aria-checked={value === true} aria-label={label} onClick={() => set(value !== true)}><i /></button></div>
  if (control.kind === 'choice') return <div className="prop"><span className="k">{label}</span><Choice className="d-field" name={label} options={control.words!} value={String(value ?? '')} usual={control.usual as string | undefined} pick={set}><span>{value === undefined ? 'Not set' : String(value)}</span><Icon name="caret-down" size={12} /></Choice></div>
  return <div className="prop"><span className="k">{label}</span><input className="d-field" aria-label={label} {...(control.kind === 'number' ? { type: 'number', inputMode: 'numeric' as const, min: 0, max: Math.max(64, Number(control.usual ?? 0) * 4) } : {})} value={typed} onChange={event => { setTyped(event.target.value); if (control.kind !== 'number') set(event.target.value); else if (event.target.value !== '' && event.target.checkValidity()) set(Number(event.target.value)) }} /></div>
}
export const keyOf = (c: Control) => (c.part ?? '') + '.' + c.prop
/** The code to copy, with what differs from each prop's own default written out */
export function codeOf(doc: LiveDoc, values: Record<string, Value | undefined>, words: string | undefined, icon: boolean) {
  const attrs = (part: string) => doc.controls.filter(c => (c.part ?? '') === part).map(c => { const v = values[keyOf(c)]; return v === undefined || v === c.usual || v === false && c.usual === undefined ? '' : ' ' + c.prop + (v === true ? '' : typeof v === 'string' ? '="' + v.replace(/"/g, '&quot;') + '"' : '={' + v + '}') }).join('')
  const safe = (text: string) => /[{}<>]/.test(text) ? '{' + JSON.stringify(text) + '}' : text
  const text = doc.usage.map((p: Piece) => typeof p === 'string' ? p : 'attrs' in p ? attrs(p.attrs) : icon ? '<Menu />' : safe(words ?? '')).join('')
  // Words alone sit on their tag's own line
  return text.replace(/(<[\w.]+)\s*\n\s*(\/?>)/g, (_, a: string, b: string) => a + (b === '>' ? b : ' ' + b)).replace(/>\n\s*([^<\n]*|<Menu \/>)\n\s*<\/(\w+)>$/, '>$1</$2>')
}
