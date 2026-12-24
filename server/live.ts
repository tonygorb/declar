// A component live, made from the app's own code (24 Dec): Declar runs a copy of the app that opens on one component instead of the
// app's own pages, and shows it in a closed frame. The example (server/examples.ts) is loaded only in that frame, never on the app's
// server. Between the frame and the copy stands a door that passes the app's scripts, styles, fonts and pictures, and nothing else.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, renameSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join, posix, sep, dirname } from 'node:path'
import { parse } from '@babel/parser'
import type { Repo } from '../shared/workspace.ts'
import { repoFiles } from './adopt.ts'
import { box, canBox, fontDoor } from './box.ts'
import { devScript, freePort, reason } from './capture.ts'
import { folderIn, packagesOf, type Example, versionsOf } from './examples.ts'
import { resolveIn } from './loaded.ts'
import { endsWithDeclar, stopTree, ownFolder, withKeeper } from './platform.ts'
import { bareEnv, clearLeft, copyApp, mayCopy, placeIn, copyPackages, copySources, packageFolders } from './screen-proof.ts'
import { dataPath } from './store.ts'

type Node = { type: string; start: number; end: number; [key: string]: any }
/** Why the app's components can't be shown live, as the end of "because …" */
export class NotLive extends Error {
  /** What can be done about it: install, have the app fixed, or nothing */
  stuck: Stuck
  constructor(message: string, stuck: Stuck = 'start') { super(message); this.stuck = stuck }
}
export type Stuck = 'start' | 'packages' | 'signin' | 'other'
// Never through a link that leads out of the project: what is read here is written into the copy
const textAt = (repo: Repo, file: string) => { try { const at = realpathSync(join(repo.path, file)); return at.startsWith(realpathSync(repo.path) + sep) ? readFileSync(at, 'utf8') : undefined } catch { return undefined } }
const stamp = (path: string) => { const s = statSync(path, { throwIfNoEntry: false }); return s ? s.mtimeMs + ' ' + s.size : '' }
const endings = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js']

// ---------- What the copy opens on
type Kind = { name: 'next' | 'vite' | 'react-scripts'; major: number; react: number; /** TanStack Start, which newer Lovable apps are made with: Vite, but a server draws each page and there is no index.html */ start?: true }
/** What the app is made with, from its installed packages: what runs is what is there */
export function kindOf(repo: Repo, root: string): Kind {
  const packages = packagesOf(repo, root)
  const major = (name: string) => { for (const at of [root, '']) try { return Number(/^\d+/.exec(JSON.parse(readFileSync(join(repo.path, at, 'node_modules', name, 'package.json'), 'utf8')).version)![0]) } catch { /* not here */ } return 0 }
  const name = (['next', 'react-scripts', 'vite'] as const).find(name => packages.has(name))
  if (!name) throw new NotLive('I can only show components live in React apps made with Next.js, Vite or Create React App for now', 'other')
  if (!major(name) || !major('react')) throw new NotLive('your app’s packages aren’t installed yet', 'packages')
  return { name, major: major(name), react: major('react'), ...(name === 'vite' && packages.has('@tanstack/react-start') ? { start: true as const } : {}) }
}

/** The stylesheets every page of the app has: the ones its first file and the files it brings in import, in the app's own order */
function sheetsFrom(repo: Repo, entry: string) {
  const all = repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.mjs', '*.css', '*.scss', '*.sass', '*.less'], 1_000_000), seen = new Set<string>(), out: string[] = []
  const read = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const m of (textAt(repo, file) ?? '').matchAll(/^\s*(?:import|export)\s+(?:(type\s)?[^'";]*?from\s*)?['"]([^'"]+)['"]/gm)) {
      if (m[1]) continue
      // TanStack Start links its stylesheet by address: import css from "../styles.css?url"
      m[2] = m[2].replace(/\?url$/, '')
      if (/\.(css|scss|sass|less)$/.test(m[2]) || /^@fontsource/.test(m[2])) {
        if (/\.module\.\w+$/.test(m[2])) continue
        const found = /^[.@~#/]/.test(m[2]) ? resolveIn(file, m[2], all) : []
        const name = found.length === 1 ? found[0] : /^[./]/.test(m[2]) ? undefined : 'package:' + m[2]
        if (name && !out.includes(name)) out.push(name)
      } else { const found = /^[.@~#/]/.test(m[2]) ? resolveIn(file, m[2], all, endings) : []; if (found.length === 1) read(found[0]) }
    }
  }
  read(entry)
  return out
}
/** The class most of the app's own rules sit under, where it has one (.app .button): without it around them they don't apply */
export function wrapperOf(css: string[]) {
  const under = new Map<string, number>()
  let rules = 0
  for (const text of css) for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[{};])\s*([^{};@]+)\{/g)) {
    rules++
    const first = /^\.([\w-]+)\s+[^\s,{]/.exec(m[1].trim())?.[1]
    if (first && !/^(dark|light|group|peer)$/.test(first)) under.set(first, (under.get(first) ?? 0) + 1)
  }
  const [name, n] = [...under].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  if (n >= 20 && n > rules / 3) return name
  // Fewer sit under it, but it sets the letters and their color for all that is inside it, and rules for plain elements sit under it
  const all = css.join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  return [...all.matchAll(/(?<=^|[{}])\s*\.([\w-]+)\s*\{([^{}]*)\}/g)].map(m => ({ name: m[1], sets: /(^|[;\s])font(-family)?\s*:/.test(m[2]) && /(^|[;\s])color\s*:/.test(m[2]) }))
    .find(c => c.sets && (all.match(new RegExp('(?<![\\w.#-])\\.' + c.name + '\\s+[^\\s,{)]', 'g'))?.length ?? 0) >= 20 && new RegExp('(?<![\\w.#-])\\.' + c.name + '\\s+(button|a|input|p|h[1-6]|ul)\\b').test(all))?.name
}
/** The names an app's stylesheets read and none of them gives: some apps write those while they run, which the copy doesn't. The
 *  project's own system gives them */
export function namesFor(css: string[], own: string) {
  const all = css.join('\n'), given = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1])), has = new Set([...own.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))
  return [...all.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => !given.has(m[1]) && has.has(m[1])) ? own.replace(/^@import[^;\n]*(?:;|$)/gm, '').trim() : ''
}

/** A root layout with only the page left inside its body: its fonts, classes and styles stay, its menus and providers go. Undefined
 *  when its body isn't written in it */
export function bareLayout(text: string, /** The stylesheets a file that is no longer drawn brought with it */ sheets: (from: string) => string[] = () => []): string | undefined {
  let ast: Node
  try { ast = parse(text, { sourceType: 'module', plugins: ['typescript', 'jsx'] }) as unknown as Node } catch { return undefined }
  let html: Node | undefined, body: Node | undefined, outer: Node | undefined, kids: Node | undefined
  const visit = (node: Node, top?: Node) => {
    const jsx = node.type === 'JSXElement' || node.type === 'JSXFragment', named = node.type === 'JSXElement' && node.openingElement.name.name
    if (named === 'html' && !html) { html = node; outer = top ?? node }
    if (named === 'body' && html && !body) body = node
    if (body && node.type === 'JSXExpressionContainer' && /^\{\s*(\w+\.)?children\s*\}$/.test(text.slice(node.start, node.end))) kids ??= node
    for (const [key, value] of Object.entries(node)) if (key !== 'loc' && !key.endsWith('Comments')) for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object' && typeof child.type === 'string') visit(child, jsx ? top ?? node : undefined)
  }
  visit(ast.program)
  if (!html || !body?.closingElement || !kids || !outer) return undefined
  const inside = text.slice(html.start, body.openingElement.end) + text.slice(kids.start, kids.end) + text.slice(body.closingElement.start, html.end)
  let out = text.slice(0, outer.start) + inside + text.slice(outer.end)
  // What only the menus and providers used isn't loaded either; the styles it brought stay
  for (const node of (ast.program.body as Node[]).filter(n => n.type === 'ImportDeclaration' && n.specifiers.length && n.importKind !== 'type').reverse()) {
    const rest = out.slice(0, node.start) + out.slice(node.end)
    if (node.specifiers.some((s: Node) => new RegExp('(?<![\\w$])' + s.local.name.replace(/\$/g, '\\$') + '(?![\\w$])').test(rest))) continue
    out = out.slice(0, node.start) + sheets(node.source.value).map(s => 'import ' + JSON.stringify(s) + ';').join(' ') + out.slice(node.end)
  }
  return out
}

/** Draws what Declar's page asks for: one component that fills the frame, or many, each in its own place (a list's tiles, a component's
 *  variants), in one frame, since every frame costs memory. Plain JavaScript, so it runs in any of these apps */
const stage = (imports: string, options: object) => `"use client";
import * as React from "react";
const made = {${imports}};
const options = ${JSON.stringify(options)};
const h = React.createElement;
const tell = said => window.parent.postMessage({ declar: said }, "*");
const asked = () => { try { return JSON.parse(decodeURIComponent(location.hash.slice(1))) || {} } catch { return {} } };
// Only words, numbers and yes or no, under a prop's plain name
const plain = props => Object.fromEntries(Object.entries(props && typeof props === "object" ? props : {}).filter(([name, value]) => /^([a-z][A-Za-z0-9]*|aria-invalid)$/.test(name) && !/^(dangerously|on[A-Z]|ref$|key$|style$|src[A-Z]|href$|formAction$|action$)/.test(name) && ["string", "number", "boolean"].includes(typeof value)));
// An icon stands where the words would, in a size made for one
const icon = () => h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", "aria-hidden": true }, h("path", { d: "M4 6h16M4 12h16M4 18h16" }));
const taken = ask => { const parts = ask.parts && typeof ask.parts === "object" ? Object.fromEntries(Object.entries(ask.parts).filter(([name]) => /^[A-Z]\\w*$/.test(name)).map(([name, props]) => [name, { ...plain(props), "data-declar-part": name }])) : {}; return { ...plain(ask.props), ...(ask.held === "open" ? { open: true } : {}), ...(ask.icon ? { children: icon() } : {}), ...(Object.keys(parts).length ? { parts } : {}) } };
const closed = typeof window !== "undefined" && window.origin === "null" && window.parent !== window;
const why = error => String(error && error.message || error).slice(0, 300);
const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
class Edge extends React.Component {
  constructor(own) { super(own); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { this.props.say({ failed: why(error) }) }
  render() { return this.state.failed ? null : this.props.children }
}
// Every rule of the page's stylesheets, with the selector it has where it stands inside another
const rules = each => { const go = (list, up) => { for (const rule of list) { let own = up; if (rule.selectorText) { own = rule.selectorText.replace(/&/g, ":is(" + (up || "*") + ")"); each(rule, own) } else if (rule.media && /hover/.test(rule.media.mediaText)) each(rule); if (rule.cssRules && rule.cssRules.length) go(rule.cssRules, own) } }; for (const sheet of document.styleSheets) try { go(sheet.cssRules, "") } catch { /* another address's sheet can't be read */ } };
// Hover and focus can be held on: each rule for them also takes a class
const held = { hover: /(?<!\\\\):hover(?![\\w-])/g, focus: /(?<!\\\\):focus(-visible)?(?![\\w-])/g };
const hold = () => rules((rule, own) => {
  if (!own) { rule.media.mediaText = "all"; return }
  if (rule.selectorText.includes("declar-")) return;
  let more = rule.selectorText;
  for (const [name, real] of Object.entries(held)) more = more.replace(real, ".declar-" + name);
  if (more !== rule.selectorText) try { rule.selectorText = rule.selectorText + ", " + more } catch { /* stays as it is */ }
});
const control = "button, input, textarea, select, a[href], [role=button], [role=switch], [role=checkbox], [role=tab]";
const opener = "[aria-haspopup]:not([aria-haspopup=false])", popped = "[role=menu], [role=dialog], [role=alertdialog], [role=listbox], [role=tooltip], [data-radix-popper-content-wrapper] > *";
// Something a person can see: words, a picture, a field, or an area with a color, a line or a shadow of its own
const ground = at => getComputedStyle(at.closest("[data-declar-tile]") || document.body).backgroundColor;
const seen = (el, under) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el), clear = c => c === under || /^transparent$|^rgba\\(.*, 0\\)$|\\/ 0\\)$/.test(c); if (r.width < .5 || r.height < .5 || (r.width <= 1 || r.height <= 1) && !(r.width > 8 || r.height > 8)) return false; if (s.visibility === "hidden" || (el.checkVisibility && !el.checkVisibility({ opacityProperty: true }))) return false;
  return /^(img|svg|canvas|video|picture|input|textarea|select|progress|meter)$/i.test(el.tagName) || [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || !clear(s.backgroundColor) || s.backgroundImage !== "none" || s.boxShadow !== "none" || ["Top", "Right", "Bottom", "Left"].some(side => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none" && !clear(s["border" + side + "Color"])) };
const spills = el => el.clientHeight > 0 && [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && el.scrollHeight - el.clientHeight > parseFloat(getComputedStyle(el).fontSize) * .8 && getComputedStyle(el).overflow === "visible";
const blank = at => { const under = ground(at); return !document.querySelector(popped) && ![...at.querySelectorAll("*")].some(el => seen(el, under)) };
/** Some fade in: what has an end is taken to it */
const settled = at => { for (const a of at.getAnimations({ subtree: true })) try { if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish() } catch { /* it has no end */ } };
const main = at => { const el = at && [...at.children].find(e => e.tagName !== "STYLE"); return el && (el.matches(control) ? el : el.querySelector(control) || el) };
/** The states its own styles know */
const statesOf = at => {
  const el = main(at), out = new Set(), kinds = { ...held, disabled: /(?<!\\\\):disabled(?![\\w-])|\\[(data-|aria-)?disabled[^\\]]*\\]/g, invalid: /\\[aria-invalid[^\\]]*\\]|(?<!\\\\):invalid(?![\\w-])/g };
  if (el) rules((rule, own) => { if (own) for (const [name, real] of Object.entries(kinds)) if (!out.has(name) && own.search(real) >= 0) { const base = own.replace(real, "").replace(/:is\\(\\s*\\)/g, ""); try { if (/[\\w.#]/.test(base.replace(/[*:&]/g, "")) && el.matches(base)) out.add(name) } catch { /* not a selector without it */ } } });
  return Object.keys(kinds).filter(name => out.has(name));
};
// The app's own page color, read before the frame turns see-through around its tiles: its background token first, which changes with
// the mode even where a page paints something else over it
const pageColor = clear => {
  const root = document.documentElement, body = document.body, none = c => /^transparent$|^rgba\\(.*, 0\\)$|\\/ 0\\)$/.test(c);
  for (const el of [root, body]) { el.style.removeProperty("background"); el.style.setProperty("transition", "none", "important") }
  const probe = body.appendChild(document.createElement("i")), token = ["var(--color-background)", "var(--background)", "hsl(var(--background))"].map(c => { probe.style.backgroundColor = c; return getComputedStyle(probe).backgroundColor }).find(c => !none(c)); probe.remove();
  const color = token || [body, root].map(el => getComputedStyle(el).backgroundColor).find(c => !none(c)) || (root.style.colorScheme === "dark" ? "#121212" : "#ffffff");
  for (const el of [root, body]) el.style.setProperty("background", clear ? "transparent" : color, "important");
  return color;
};
const mode = dark => { const root = document.documentElement; root.classList.toggle("dark", dark === true); root.style.colorScheme = dark ? "dark" : "light"; if (dark) root.dataset.theme = "dark"; else if (root.dataset.theme === "dark") root.dataset.theme = "light" };
/** Where the thing to see is: all of the frame for a panel at its edge, else what opened, else all the component draws, also what it fixes to the page's side */
/** An element's place, without what a box around it cuts off */
const shown = (e, top) => { let { left, top: high, right, bottom } = e.getBoundingClientRect(); for (let up = e.parentElement; up && up !== top && top.contains(up); up = up.parentElement) if (getComputedStyle(up).overflow !== "visible") { const b = up.getBoundingClientRect(); left = Math.max(left, b.left); high = Math.max(high, b.top); right = Math.min(right, b.right); bottom = Math.min(bottom, b.bottom) } return { left, top: high, right, bottom } };
const spot = (over, el, whole) => {
  const under = ground(el), kid = [...el.children].find(e => e.tagName !== "STYLE"), all = over ? [over] : [...(kid && kid.matches(control) ? [kid] : []), ...[...el.querySelectorAll("*")].filter(e => seen(e, under))], rects = all.map(e => over ? e.getBoundingClientRect() : shown(e, el)).filter(r => r.right - r.left > 1 && r.bottom - r.top > 1), W = whole ? 1e9 : innerWidth, H = whole ? 1e9 : innerHeight, zero = whole ? -1e9 : 0;
  if (!rects.length) { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }
  const x = Math.max(zero, Math.min(...rects.map(r => r.left))), y = Math.max(zero, Math.min(...rects.map(r => r.top))), right = Math.min(W, Math.max(...rects.map(r => r.right))), low = Math.min(H, Math.max(...rects.map(r => r.bottom)));
  return over && getComputedStyle(over).position === "fixed" && (low - y >= H - 1 || right - x >= W - 1) ? { x: 0, y: 0, w: W, h: H } : { x, y, w: right - x, h: low - y };
};
/** One component. In a tile it is made smaller when it doesn't fit */
function One({ ask, tile, say, done }) {
  const [Example, load] = React.useState(null), [fit, setFit] = React.useState({ scale: 1, wide: false, x: 0, y: 0 });
  const at = React.useRef(null), w = tile && tile.w, tall = tile && tile.h;
  React.useEffect(() => {
    let on = true;
    if (closed && Object.hasOwn(made, ask.name)) { if (ask.v && ask.v !== options.versions[ask.name.replace(/~\\d+$/, "")]) say({ missing: true }); else made[ask.name]().then(m => { if (on) load(() => m.default) }, error => say({ failed: why(error) })) } else say({ missing: true });
    return () => { on = false };
  }, [ask.name, ask.v]);
  React.useEffect(() => {
    if (!Example) return;
    const size = () => {
      const el = at.current; if (!el) return;
      const width = el.offsetWidth, height = el.offsetHeight, box = el.getBoundingClientRect();
      // Something that only stretches (a line, a progress bar) gets a width to stretch over
      if (width < 8) setFit(had => had.wide ? had : { ...had, wide: true });
      // Words that run out of the box they're in were squeezed by the narrow tile: they get the room of a page's column
      if (tile && [...el.querySelectorAll("*")].some(spills)) setFit(had => had.roomy ? had : { ...had, roomy: true });
      // A tile shows what is drawn, all of it and in its middle; one too tall for that shows its start
      if (tile) {
        const outer = el.parentElement.getBoundingClientRect(), now = outer.width / el.parentElement.offsetWidth || 1, r = spot(null, el, true), wide = r.w / now, high = r.h / now;
        const scale = Math.max(.35, Math.min(tile.max || 1, (w - 24) / Math.max(1, wide), (tall - 24) / Math.max(1, high)));
        const x = (outer.x + outer.width / 2 - r.x) / now - wide / 2 + Math.max(0, wide - (w - 24) / scale) / 2, y = (outer.y + outer.height / 2 - r.y) / now - high / 2 + Math.max(0, high - (tall - 24) / scale) / 2;
        setFit(had => Math.abs(had.scale - scale) < .01 && Math.abs(had.x - x) < 1 && Math.abs(had.y - y) < 1 ? had : { ...had, scale, x, y });
      }
      // On its own page the room it needs counts what it draws past its own box, on either side of its middle
      const all = spot(null, el, true), middle = box.y + box.height / 2;
      say({ drawn: { width, height: tile ? height : Math.max(height, 2 * (all.y + all.h - middle), 2 * (middle - all.y)), empty: blank(el) } });
    };
    const watch = new ResizeObserver(size); watch.observe(at.current); size();
    let on = true;
    frames().then(() => { if (on && done) done() });
    const look = () => {
      if (!on || !at.current) return;
      size();
      say({ states: statesOf(at.current), ...(at.current.querySelector(opener) ? { opens: true } : {}) });
      if (tile) return;
      // What it opened over the page is what there is to see: its place, so Declar can put that in the middle
      const over = [...document.querySelectorAll(popped)].find(el => !at.current.contains(el) && el.getBoundingClientRect().height > 1), r = spot(over, at.current);
      if (over && ask.held) at.current.style.visibility = "hidden";
      const box = r, key = Object.values(box).map(Math.round).join();
      if (key !== last) { last = key; say({ box, color: getComputedStyle(document.body).backgroundColor }) }
    };
    // What opens settles after a moment, and may move once more when its pictures and fonts are in
    let last = ""; const later = [300, 700, 1500, 3000].map(ms => setTimeout(look, ms));
    // Empty for a moment is not empty: some fade in, some wait for a call or until they are on screen. Judged once, after 3 s in sight
    const judge = async () => { if (on && at.current && blank(at.current)) { settled(at.current); await frames(); if (on && at.current) { const { offsetWidth: width, offsetHeight: height } = at.current; if (blank(at.current)) say({ drawn: { width, height, empty: true, settled: true } }); else size() } } };
    const near = new IntersectionObserver(all => { if (all.some(e => e.isIntersecting)) { near.disconnect(); later.push(setTimeout(judge, 3000)) } }); near.observe(tile ? at.current.closest("[data-declar-tile]") : document.documentElement);
    return () => { on = false; later.forEach(clearTimeout); watch.disconnect(); near.disconnect() };
  }, [Example, w, tall]);
  React.useEffect(() => {
    if (!ask.force || !Example) return;
    let el; const put = () => {
      el = ask.part ? document.querySelector('[data-declar-part="' + String(ask.part).replace(/\\W/g, "") + '"]') : main(at.current); if (!el) return;
      hold(); el.classList.add("declar-" + ask.force);
      if (ask.part) el.setAttribute("data-highlighted", "")
    };
    // What a menu holds is there a moment after the menu opens
    put(); const later = ask.part ? [50, 250, 700, 1500].map(ms => setTimeout(put, ms)) : [];
    return () => { later.forEach(clearTimeout); el?.classList.remove("declar-" + ask.force) };
  });
  // One part on its own: what lies beside it steps aside
  React.useEffect(() => {
    if (!ask.part || !ask.held || !Example) return;
    const alone = () => { for (let el = document.querySelector('[data-declar-part="' + String(ask.part).replace(/\\W/g, "") + '"]'), top = el && el.closest(popped); el && top && el !== top; el = el.parentElement) for (const beside of el.parentElement.children) if (beside !== el) beside.style.display = "none" };
    const soon = [0, 100, 250].map(ms => setTimeout(alone, ms)); return () => soon.forEach(clearTimeout);
  }, [Example]);
  const room = tile ? Math.max(w - 32, fit.roomy ? 640 : 352) + "px" : "calc(100vw - 48px)";
  return h("div", { style: { width: room, display: "grid", justifyItems: "center", flex: "none", transform: tile ? "scale(" + fit.scale + ") translate(" + fit.x + "px," + fit.y + "px)" : undefined } },
    h("div", { ref: at, "data-declar-live": "", style: { width: ask.full ? "100%" : fit.wide ? "min(320px, 100%)" : "fit-content", ...(ask.full ? { display: "grid", justifyItems: "center" } : {}), maxWidth: "100%", boxSizing: "border-box" } }, Example && h(Edge, { say }, h(Example, taken(ask)))));
}
/** Many in one frame, drawn one after another: one that opens over the whole page (a dialog held open) is told apart and gets a frame of its own */
function Board({ tiles, color }) {
  const [step, next] = React.useState(0), [own, leave] = React.useState([]), shown = React.useRef(new Set());
  const order = React.useRef([]); for (const t of tiles) if (!order.current.includes(t.id)) { order.current.push(t.id); if (closed && Object.hasOwn(made, t.name)) made[t.name]().catch(() => 0) }
  const now = order.current[step], here = now !== undefined && tiles.some(t => t.id === now);
  React.useEffect(() => {
    if (now === undefined) return;
    if (!here) { next(step + 1); return }
    tell({ drawing: now }); before.current = new Set(document.body.children);
    const slow = setTimeout(() => next(n => n === step ? step + 1 : n), 4000);
    return () => clearTimeout(slow);
  }, [now, here]);
  const before = React.useRef(new Set(document.body.children)), over = el => { const r = el.getBoundingClientRect(), seen = e => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.right > 0 && b.bottom > 0 && getComputedStyle(e).visibility !== "hidden" }; return !/^(SCRIPT|STYLE|LINK|NEXTJS-PORTAL|NEXT-ROUTE-ANNOUNCER)$/.test(el.tagName) && (seen(el) || [...el.querySelectorAll("*")].some(seen)) };
  const finish = id => {
    if (id !== order.current[step]) return;
    if ([...document.body.children].some(el => !before.current.has(el) && over(el))) { leave(had => [...had, id]); tell({ own: id }) }
    next(step + 1);
  };
  return tiles.filter(t => !own.includes(t.id) && order.current.indexOf(t.id) <= step).map(t => h("div", { key: t.id, "data-declar-tile": "", style: { position: "absolute", left: t.x, top: t.y, width: t.w, height: t.h, borderRadius: t.r, overflow: "hidden", contain: "strict", contentVisibility: "auto", background: color, display: "flex", alignItems: "center", justifyContent: "center" } },
    h(One, { ask: t, tile: t, say: said => { tell({ ...said, id: t.id }); if (said.failed || said.missing) finish(t.id) }, done: () => finish(t.id) })));
}
export default function Stage() {
  const [now, set] = React.useState(asked), [color, paint] = React.useState(undefined), at = React.useRef(null);
  React.useLayoutEffect(() => {
    if (options.hide) for (const el of document.body.children) if (!el.contains(at.current)) el.style.setProperty("display", "none", "important");
    mode(now.dark); paint(pageColor(!!now.tiles));
    if (now.tiles) document.body.style.setProperty("overflow", "hidden", "important");
    // The space around it is the page's it stands on: without it, the component itself is in the middle
    // First on the page: what the app's own stylesheets say wins
    if (options.names && !document.getElementById("declar-names")) { const names = document.createElement("style"); names.id = "declar-names"; names.textContent = options.names; document.head.prepend(names) }
    if (!document.getElementById("declar-middle")) { const bare = document.createElement("style"), first = "[data-declar-live] > :nth-child(1 of :not(style))", last = "[data-declar-live] > :nth-last-child(1 of :not(style))"; bare.id = "declar-middle"; bare.textContent = "[data-declar-live] > * { margin-left: 0 !important; margin-right: 0 !important } " + first + " { margin-top: 0 !important } " + last + " { margin-bottom: 0 !important }"; document.head.append(bare) }
    // Held open to be looked at: it's there at once
    if (now.held) { const still = document.createElement("style"); still.textContent = "*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important }"; document.head.append(still) }
  }, [now.dark]);
  React.useEffect(() => {
    if (!closed) return;
    // Nothing in the frame takes the keyboard before someone touches it
    let touched = false; const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (options) { if (touched) focus.call(this, options) };
    const touch = () => { touched = true }; for (const name of ["pointerdown", "keydown"]) window.addEventListener(name, touch, true);
    const hear = event => { if (event.source === window.parent && event.data && event.data.declar) set(had => ({ ...had, ...event.data.declar, name: had.name })) };
    window.addEventListener("message", hear);
    // What just happened, in a word: Declar's page says it under the component
    let chose = false; const text = el => (el.innerText || "").trim().split("\\n")[0].slice(0, 60);
    const press = event => { const item = event.target.closest && event.target.closest("[role^=menuitem], [role=option]"), button = event.target.closest && event.target.closest("button, a, [role=button]"); if (item) { chose = true; tell({ event: "Chose " + text(item) }) } else if (button && !button.hasAttribute("aria-expanded")) tell({ event: "Clicked" }) };
    window.addEventListener("click", press, true);
    const watch = new MutationObserver(list => { for (const m of list) if (touched && m.oldValue !== null && m.target.getAttribute("aria-expanded") !== m.oldValue) { const open = m.target.getAttribute("aria-expanded") === "true"; if (open || !chose) tell({ event: open ? "Opened" : "Closed" }); chose = false } });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-expanded"], attributeOldValue: true });
    // What the component shows stays in the middle. A menu that opens at it and doesn't fit moves it aside for as long as it's open
    const root = document.documentElement; let turn = 0;
    const room = again => {
      const live = document.querySelector("[data-declar-live]"), pop = document.querySelector("[data-radix-popper-content-wrapper] > *:not([role=tooltip])");
      if (!live || now.held || now.tiles) return;
      if (!pop) { live.style.translate = ""; return }
      const r = pop.getBoundingClientRect(), t = live.getBoundingClientRect(), more = Math.max(0, pop.scrollHeight - pop.clientHeight), H = innerHeight, had = parseFloat((live.style.translate || "0 0").split(" ")[1]) || 0, under = r.top + r.height / 2 > t.top + t.height / 2;
      const by = under ? -Math.min(Math.max(0, r.bottom + more + 44 - H), Math.max(0, t.top - 12)) : Math.min(Math.max(0, 12 + more - r.top), Math.max(0, H - 12 - t.bottom));
      if (Math.abs(by) > 1) { live.style.translate = "0 " + (had + by) + "px"; if (again) turn = setTimeout(() => room(again - 1), 60) }
    };
    const beside = new MutationObserver(() => { clearTimeout(turn); turn = setTimeout(() => room(3), 30) });
    beside.observe(document.body, { childList: true });
    // A dialog taller than this frame is made to fit while it is open
    const big = new MutationObserver(() => requestAnimationFrame(() => { const box = !now.held && !now.tiles && document.querySelector("body > [role=dialog], body > * > [role=dialog], [role=alertdialog]"); if (!box) root.style.zoom = ""; else if (!root.style.zoom && box.offsetHeight > innerHeight - 16) root.style.zoom = String(Math.max(.4, (innerHeight - 16) / box.offsetHeight)) }));
    big.observe(document.body, { childList: true, subtree: true });
    tell({ ready: true });
    return () => { big.disconnect(); beside.disconnect(); clearTimeout(turn); window.removeEventListener("message", hear); window.removeEventListener("click", press, true); for (const name of ["pointerdown", "keydown"]) window.removeEventListener(name, touch, true); HTMLElement.prototype.focus = focus; watch.disconnect() };
  }, []);
  const inside = h("div", { ref: at, style: now.tiles ? { position: "absolute", inset: 0 } : { minHeight: "100vh", padding: now.full ? 0 : "24px 0", boxSizing: "border-box", display: "grid", placeItems: now.held && !now.full ? "start center" : "center" } },
    closed && color && (now.tiles ? h(Board, { tiles: Array.isArray(now.tiles) ? now.tiles : [], color }) : h(One, { ask: now, say: said => { tell(said) } })));
  return options.wrap ? h("div", { className: options.wrap, style: { minHeight: 0, height: "auto", display: "block" } }, inside) : inside;
}
`

const startConfig = 'declar-live.vite.mjs'
/** TanStack Start in the copy: the app's own Vite settings, without what answers pages or runs the app's server code. Start's code splitter
 *  stays, because it takes the inside of server functions out of what a browser gets. Nothing of the app may load for a server at all,
 *  whatever Start or an add-on calls its parts: that stops the copy rather than run it */
const noServer = (config: string) => `import { loadConfigFromFile } from "vite";
const flat = async list => (await Promise.all([await list].flat(Infinity).map(async p => { const got = await p; return Array.isArray(got) ? flat(got) : [got]; }))).flat();
const pages = /^(tanstack-start-core:(dev-server|preview-server|dev-base-rewrite|post-build|load-env)|nitro|netlify|vite-plugin-(netlify|cloudflare|vercel)|cloudflare|vercel)/;
const known = /^tanstack-start(-core:(config|:server-fn:.*|server-fn-resolver|validate-server-fn-id|capture-server-fn-module-lookup|import-protection.*|virtual-client-entry|dev-client-entry|compiler-virtual-module|test-run-router-entry)|:(plugin-adapters|route-tree-client-plugin|start-manifest-.*))$/;
const closed = { name: "declar-no-server", enforce: "pre", load: { order: "pre", handler(id, options) { if (options?.ssr || this.environment && this.environment.name !== "client") throw new Error("Declar runs no server code of the app: " + id); } } };
export default async env => {
  const app = (await loadConfigFromFile(env, ${JSON.stringify(config)}))?.config ?? {};
  const plugins = (await flat(app.plugins ?? [])).filter(p => p && !pages.test(p.name ?? ""));
  const strange = plugins.find(p => /^tanstack-start/.test(p.name ?? "") && !known.test(p.name));
  if (strange || !plugins.some(p => /^tanstack-start-core::server-fn:/.test(p.name ?? ""))) throw new Error("Declar doesn't know this version of TanStack Start" + (strange ? ": " + strange.name : ""));
  return { ...app, appType: "spa", plugins: [closed, ...plugins], server: { ...app.server, proxy: undefined } };
};
`
type Set = { files: Map<string, string>; /** The page's address in the app */ page: string; base: string; /** Where Next puts what it makes */ dist: string; /** The file with the mark that says how new the page is: only Next has one */ marked?: string }
const mark = 'declar-turn-'
const slug = (id: string, i: number) => 'e' + i + '-' + id.replace(/[^\w-]+/g, '-')
/** The files that make the copy open on a component: written in the copy only */
export function setFor(repo: Repo, root: string, kind: Kind, examples: Record<string, Example>, /** The project's own system, as a stylesheet */ system = ''): Set {
  const files = new Map<string, string>(), folder = folderIn(repo, root), typed = existsSync(join(repo.path, root, 'tsconfig.json')), end = typed ? '.tsx' : '.jsx'
  const imports = Object.keys(examples).map((id, i) => JSON.stringify(id) + ': () => import("./' + slug(id, i) + '")').join(', ')
  Object.entries(examples).forEach(([id, e], i) => files.set(folder + '/' + slug(id, i) + end, e.code))
  const sheets = repoFiles(repo, ['*.css', '*.scss', '*.less'], 1_000_000).map(f => textAt(repo, f) ?? ''), wrap = wrapperOf(sheets), names = namesFor(sheets, system)
  const put = (options: object) => files.set(folder + '/stage' + end, (typed ? '// @ts-nocheck\n' : '') + stage(imports, { versions: versionsOf(examples), ...options, ...(wrap ? { wrap } : {}), ...(names ? { names } : {}) }))
  const from = (file: string, to: string) => { const path = posix.relative(posix.dirname(file), to); return path.startsWith('.') ? path : './' + path }
  const own = (file: string) => posix.join(root || '.', file), there = (names: string[]) => names.map(own).find(f => existsSync(join(repo.path, f)))
  const config = there(['ts', 'mts', 'js', 'mjs', 'cjs'].map(e => (kind.name === 'next' ? 'next' : 'vite') + '.config.' + e)), settings = config ? textAt(repo, config)! : ''
  const base = (kind.name === 'react-scripts' ? '' : new RegExp('(?:^|[{,])\\s*' + (kind.name === 'next' ? 'basePath' : 'base') + ':\\s*([\'"])(/[^\'"]*)\\1', 'm').exec(settings)?.[2] ?? '').replace(/\/+$/, '')
  if (kind.name === 'next') {
    const app = ['src/app', 'app'].find(f => existsSync(join(repo.path, root, f))), pages = ['src/pages', 'pages'].find(f => existsSync(join(repo.path, root, f)))
    // The layout that draws <html>: at the top, or in a group of its own, (site)/layout
    const layout = app && repoFiles(repo, ['*.tsx', '*.jsx', '*.js'], 1_000_000).filter(f => f.startsWith(own(app) + '/') && /^(\([^)]*\)\/)*layout\.\w+$/.test(f.slice(own(app).length + 1))).sort((a, b) => a.length - b.length).find(f => /<html\b/.test(textAt(repo, f) ?? ''))
    if (!layout && !pages) throw new NotLive('I couldn’t find the layout your app’s pages share', 'other')
    let page: string
    if (layout) {
      const all = repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js'], 1_000_000)
      const bare = bareLayout(textAt(repo, layout)!, name => { const found = /^[.@~#/]/.test(name) ? resolveIn(layout, name, all, endings) : []; return found.length === 1 ? sheetsFrom(repo, found[0]).map(f => f.startsWith('package:') ? f.slice(8) : from(layout, f)) : [] })
      if (bare) files.set(layout, bare)
      put(bare ? {} : { hide: true })
      page = posix.dirname(layout) + '/declar-live/page' + end
    } else {
      // The older way, a pages folder: the file every page goes through keeps its stylesheets and nothing else
      const every = there(['tsx', 'jsx', 'ts', 'js'].map(e => pages + '/_app.' + e)), at = every ?? own(pages + '/_app' + end)
      files.set(at, (/\.tsx?$/.test(at) ? '// @ts-nocheck\n' : '') + (every ? sheetsFrom(repo, every) : []).map(s => 'import ' + JSON.stringify(s.startsWith('package:') ? s.slice(8) : from(at, s)) + ';\n').join('')
        + 'import { createElement } from "react";\nexport default function App({ Component, pageProps }) { return createElement(Component, pageProps) }\n')
      put({})
      page = own(pages + '/declar-live' + end)
    }
    // Loaded in the browser alone: Next never runs an example on its server
    files.set(page, `"use client";\n${typed ? '// @ts-nocheck\n' : ''}import dynamic from "next/dynamic";\nconst Stage = dynamic(() => import(${JSON.stringify(from(page, folder + '/stage'))}), { ssr: false });\nexport default function Page() { return <><Stage /><template data-declar="${mark}0" /></> }\n`)
    // From 16 on a page in development waits for its server over a socket before it starts, and the frame has none
    if (kind.major >= 16) {
      const at = config ?? own('next.config.mjs'), kept = at.replace(/\.config\.(\w+)$/, '.config.declar.$1'), old = /\bmodule\.exports\b/.test(settings), name = './' + posix.basename(kept).replace(/\.m?ts$/, '')
      files.set(kept, settings || 'export default {}\n')
      const set = 'const set = own => ({ ...own, experimental: { ...(own && own.experimental), reactDebugChannel: false } });\n', give = 'async (...given) => set(await (typeof own === "function" ? own(...given) : own));\n'
      files.set(at, (at.endsWith('ts') ? '// @ts-nocheck\n' : '') + (old ? 'const own = require(' + JSON.stringify(name) + ');\n' + set + 'module.exports = ' + give : 'import own from ' + JSON.stringify(name) + ';\n' + set + 'export default ' + give))
    }
    return { files, page: base + '/declar-live', marked: page, base, dist: /\bdistDir:\s*(['"])([\w./-]+)\1/.exec(settings)?.[2] ?? '.next' }
  }
  const html = kind.name === 'vite' ? textAt(repo, own('index.html')) : ''
  if (kind.start) {
    const at = /\bsrcDirectory:\s*(['"])([\w./-]+)\1/.exec(settings)?.[2]?.replace(/^\.\/|\/$/g, '') ?? 'src'
    const every = there(['tsx', 'jsx'].map(e => at + '/routes/__root.' + e))
    if (!every || !config) throw new NotLive('I couldn’t find the route your app’s pages share', 'other')
    const text = textAt(repo, every) ?? '', main = folder + '/main' + end
    put({})
    files.set(main, (typed ? '// @ts-nocheck\n' : '') + sheetsFrom(repo, every).map(s => 'import ' + JSON.stringify(s.startsWith('package:') ? s.slice(8) : from(main, s)) + ';\n').join('')
      + 'import { createElement } from "react";\nimport { createRoot } from "react-dom/client";\nimport Stage from "./stage";\ncreateRoot(document.getElementById("root")).render(createElement(Stage));\n')
    // The page's own classes and language, where the root route writes them as plain words
    const words = (tag: string) => { const given = new RegExp('<' + tag + '\\b([^>]*)>').exec(text)?.[1] ?? ''; return [...given.matchAll(/(?<![\w-])(className|lang|dir|data-[\w-]+)="([^"<>]*)"/g)].map(m => ' ' + (m[1] === 'className' ? 'class' : m[1]) + '="' + m[2] + '"').join('') }
    const fonts = [...new Set(text.match(sheet) ?? [])].map(f => '<link rel="stylesheet" href="' + f + '">').join('')
    files.set(own('index.html'), `<!doctype html><html${words('html')}><head><meta charset="utf-8">${fonts}</head><body${words('body')}><div id="root"></div><script type="module" src="/${posix.relative(root || '.', main)}"></script></body></html>\n`)
    files.set(own(startConfig), noServer(posix.basename(config)))
    return { files, page: base + '/', base, dist: '' }
  }
  if (html === undefined) throw new NotLive('I couldn’t find the page your app starts from', 'other')
  const src = kind.name === 'vite' ? [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(m => m[1]).filter(s => !/^(https?:)?\/\//.test(s)).at(-1) : undefined
  const entry = src ? there([src.replace(/^\.?\//, ''), 'src/' + src.replace(/^\.?\//, '')]) : there(['src/index.tsx', 'src/index.jsx', 'src/index.ts', 'src/index.js'])
  if (!entry) throw new NotLive('I couldn’t find the file your app starts from', 'other')
  put({})
  const styles = sheetsFrom(repo, entry).map(s => 'import ' + JSON.stringify(s.startsWith('package:') ? s.slice(8) : from(entry, s)) + ';\n').join('')
  const el = 'document.getElementById("root") || document.body.appendChild(document.createElement("div"))'
  files.set(entry, `${typed ? '// @ts-nocheck\n' : ''}${styles}import * as React from "react";\n` + (kind.react >= 18 ? 'import { createRoot } from "react-dom/client";\n' : 'import ReactDOM from "react-dom";\n')
    + `import Stage from ${JSON.stringify(from(entry, folder + '/stage'))};\nconst el = ${el};\n` + (kind.react >= 18 ? 'createRoot(el).render(React.createElement(Stage));\n' : 'ReactDOM.render(React.createElement(Stage), el);\n'))
  // The app's own dev proxy to its server is app code that would see each address
  for (const proxy of ['src/setupProxy.js', 'src/setupProxy.ts'].filter(f => there([f]))) files.set(own(proxy), 'module.exports = () => undefined\n')
  return { files, page: base + '/', base, dist: '' }
}

// ---------- The door
/** Runs first in the frame. A closed frame has no storage, cookies or connections: a component that asks for them gets empty ones, so
 *  it still draws. WebRTC would get past the page's rules, so it isn't there, and a frame inside runs no code that could bring it back. A link goes nowhere. A picture from another address can't come, and a
 *  plain gray one of its size stands in its place, once the component's own answer to that has had its turn. A page can also be asked for ahead of
 *  time (rel="prerender"), which no rule of the page covers, so that word is taken out wherever it is set. This stops a component that
 *  does it the usual ways, not code written to get around it */
export const guard = `(()=>{const make=()=>{const m=new Map();return{getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}};
for(const n of['localStorage','sessionStorage'])Object.defineProperty(window,n,{value:make()});
Object.defineProperty(document,'cookie',{get:()=>'',set(){}});
for(const n of['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport'])Object.defineProperty(window,n,{value:undefined});
window.WebSocket=class extends EventTarget{static CONNECTING=0;static OPEN=1;static CLOSING=2;static CLOSED=3;readyState=0;bufferedAmount=0;binaryType='blob';constructor(url){super();this.url=String(url);setTimeout(()=>{this.readyState=1;const e=new Event('open');this.onopen?.(e);this.dispatchEvent(e)},0)}send(){}close(){this.readyState=3}};
const early=/\\bprerender\\b/gi,ahead=v=>early.test(String(v))?(early.lastIndex=0,String(v).replace(early,'')):v,E=Element.prototype,own=(o,n)=>{for(;o;o=Object.getPrototypeOf(o)){const d=Object.getOwnPropertyDescriptor(o,n);if(d)return[o,d]}return[]};
const swap=(o,n,f)=>{const was=o&&o[n];if(typeof was==='function')Object.defineProperty(o,n,{configurable:true,writable:true,value:f(was)})},give=(o,n,f)=>{const[at,d]=own(o,n);if(d&&d.set)Object.defineProperty(at,n,{...d,set(v){d.set.call(this,f(v,this))}})};
const html=t=>{if(!/<link/i.test(t))return t;const all=new DOMParser().parseFromString('<template>'+t+'</template>','text/html'),box=all.querySelector('template'),bad=[];const go=at=>{for(const l of at.querySelectorAll('link[rel],template')){if(l.localName==='template')go(l.content);else if(ahead(l.rel)!==l.rel)bad.push(l)}};go(all);if(!bad.length)return t;for(const l of bad)l.remove();return box.innerHTML},
rel=(name,v)=>/(^|:)rel$/i.test(name)?ahead(v):v;
swap(E,'setAttribute',was=>function(n,v){return was.call(this,n,/^i?frame$/.test(this.localName)&&/^sandbox$/i.test(n)?'':rel(n,v))});swap(E,'setAttributeNS',was=>function(s,n,v){return was.call(this,s,n,rel(n,v))});
for(const n of['value','nodeValue','textContent']){const[at,d]=own(Attr.prototype,n);if(d&&d.set)Object.defineProperty(Attr.prototype,n,{...d,set(v){d.set.call(this,rel(this.name,v))}})}
for(const n of['setAttributeNode','setAttributeNodeNS'])swap(E,n,was=>function(a){if(a&&a.name)a.value=a.value;return was.call(this,a)});for(const n of['setNamedItem','setNamedItemNS'])swap(NamedNodeMap.prototype,n,was=>function(a){if(a&&a.name)a.value=a.value;return was.call(this,a)});
give(HTMLLinkElement.prototype,'rel',ahead);
{const[at,d]=own(HTMLLinkElement.prototype,'relList'),lists=new WeakSet();if(d){Object.defineProperty(at,'relList',{...d,get(){const l=d.get.call(this);lists.add(l);return l}});const T=DOMTokenList.prototype,ok=(l,w)=>!lists.has(l)||ahead(w)===w;swap(T,'add',was=>function(...w){return was.apply(this,w.filter(x=>ok(this,x)))});swap(T,'toggle',was=>function(w,...r){return ok(this,w)&&was.call(this,w,...r)});swap(T,'replace',was=>function(a,b){return ok(this,b)&&was.call(this,a,b)});give(T,'value',(v,l)=>lists.has(l)?ahead(v):v)}}
for(const P of[E,ShadowRoot.prototype]){for(const n of['innerHTML','outerHTML'])if(Object.getOwnPropertyDescriptor(P,n))give(P,n,v=>v==null?v:html(String(v)));swap(P,'setHTMLUnsafe',was=>function(t,...r){return was.call(this,html(String(t)),...r)})}
swap(E,'insertAdjacentHTML',was=>function(p,t){return was.call(this,p,html(String(t)))});swap(Range.prototype,'createContextualFragment',was=>function(t){return was.call(this,html(String(t)))});for(const n of['write','writeln'])swap(Document.prototype,n,was=>function(...t){return was.call(this,html(t.join('')))});
const make2=document.createElement;document.createElement=function(name,...rest){const el=make2.call(this,name,...rest);if(String(name).toLowerCase()==='link')el.crossOrigin='anonymous';if(/^i?frame$/i.test(name))el.setAttribute('sandbox','');return el};
new MutationObserver(all=>{for(const m of all)for(const n of m.type==='attributes'?[m.target]:m.addedNodes)if(n.nodeType===1)for(const f of[n,...n.querySelectorAll('iframe,frame,object,embed')])if(/^(iframe|frame|object|embed)$/.test(f.localName)&&f.getAttribute('sandbox')!=='')f.remove()}).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['sandbox']});
addEventListener('click',e=>{if(e.target?.closest?.('a[href]'))e.preventDefault()},true);
addEventListener('submit',e=>e.preventDefault());
addEventListener('error',e=>{const i=e.target;if(i?.tagName==='IMG'&&!i.src.startsWith('data:'))setTimeout(()=>{if(i.complete&&!i.naturalWidth&&!i.src.startsWith('data:')){for(const s of i.parentElement?.localName==='picture'?i.parentElement.querySelectorAll('source'):[])s.removeAttribute('srcset');i.removeAttribute('srcset');i.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+(i.getAttribute('width')|0||320)+'" height="'+(i.getAttribute('height')|0||200)+'"><rect width="100%" height="100%" fill="#8883"/></svg>')}})},true);
addEventListener('error',e=>{if(e.target?.tagName==='SCRIPT'&&e.target.type==='module'&&e.target.src.startsWith(location.origin+'/'))parent.postMessage({declar:{failed:'Its code didn’t load.'}},'*')},true)})()`
const rules = (own: string, parent: string) => `default-src 'none'; script-src ${own} 'unsafe-inline' 'unsafe-eval'; style-src ${own} 'unsafe-inline'; font-src ${own} data:; img-src ${own} data: blob:; media-src ${own} data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors ${parent}; sandbox allow-scripts`
const parts = new Set(['script', 'style', 'font', 'image', 'video', 'audio'])
const types: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', ico: 'image/x-icon', json: 'application/json', mp4: 'video/mp4', webm: 'video/webm' }
/** What Vite itself adds to a file's address, and nothing a component could write a message in */
// Start's own (tss-serverfn-split, server-fn-module-lookup, tss-hydrate) stay out: each gives a part of a file, or all of it, as it was written
const viteWords = /^(import|url|raw|inline|react|component|used|direct|v=[\da-f]{1,16}|t=\d{1,16})=?$/
/** Server code of a TanStack Start app by its place, and any script asked for as it was written */
const closedOff = (path: string, words: string[]) => /(^|\/)[^/]*\.server(\.\w+)*$|^(?!.*\/node_modules\/).*\/server\//i.test(path) || /\.[cm]?[jt]sx?$/i.test(path) && words.some(w => /^(raw|url|inline)/.test(w))
/** A route that still has its server part, whatever let it through. One that can't be read counts as such */
export function servesRoute(text: string) {
  if (!/\bcreate\w*Route\w*\b/.test(text) || !/\bserver\b|\\u/.test(text)) return false
  let found = false
  const visit = (node: Node) => {
    if (found || !node || typeof node !== 'object') return
    if (node.type === 'CallExpression' && node.arguments.some((a: Node) => a.type === 'ObjectExpression' && a.properties.some((p: Node) => (p.key?.name ?? p.key?.value) === 'server' && !p.computed || p.computed && p.key?.value === 'server'))) { found = true; return }
    for (const key in node) if (key !== 'loc') { const kid = node[key]; if (Array.isArray(kid)) kid.forEach(visit); else if (kid && typeof kid.type === 'string') visit(kid) }
  }
  try { visit((parse(text, { sourceType: 'module', plugins: ['typescript', 'jsx'] }) as unknown as { program: Node }).program) } catch { return true }
  return found
}
/** What an address stands for: a file of the copy the door reads itself, or one the dev server has to make first. Undefined for all
 *  else. The app's own code never sees an address a component wrote: a name that ends like a file (/api/logout.svg) isn't one */
export function servedBy(kind: Kind['name'], dir: string, cwd: string, base: string, dist: string, /** Its code holds server code beside the rest: only what the dev server has taken that out of is given */ start = false) {
  const real = realpathSync(dir)
  /** A file inside the copy, never one a link leads to outside it, nor one that holds settings */
  const within = (path: string) => { try { const at = realpathSync(path); return at.startsWith(real + sep) && statSync(at).isFile() && !/^\.env/.test(basename(at)) ? at : undefined } catch { return undefined } }
  return (address: URL): { read: string } | { make: string } | undefined => {
    let path: string
    try { path = decodeURIComponent(address.pathname) } catch { return undefined }
    if (path.includes('\0') || path.split('/').includes('..')) return undefined
    if (base && path.startsWith(base + '/')) path = path.slice(base.length)
    const open = within(join(cwd, 'public', path))
    if (open) return { read: open }
    if (kind === 'next') {
      if (path === '/_next/image') { const url = address.searchParams.get('url') ?? ''; return url.startsWith('/') && !url.startsWith('/_next/image') ? servedBy(kind, dir, cwd, base, dist)(new URL(url, address.origin)) : undefined }
      if (!path.startsWith('/_next/static/')) return undefined
      const at = [join(cwd, dist, 'dev'), join(cwd, dist)].map(d => within(join(d, path.slice(6)))).find(Boolean)
      return at ? { read: at } : undefined
    }
    if (kind === 'react-scripts') return /^\/static\/(js|css|media)\/[\w.~-]+$/.test(path) ? { make: address.pathname } : undefined
    const words = address.search.slice(1).split('&').filter(Boolean)
    if (words.some(w => !viteWords.test(w))) return undefined
    if (start && closedOff(path, words)) return undefined
    // /@fs/C:/app/a.ts on Windows, /@fs/Users/me/app/a.ts elsewhere
    const file = path.startsWith('/@fs/') ? within(path.slice(process.platform === 'win32' ? 5 : 4)) : within(join(cwd, path))
    // Judged by the file it leads to as well, and only by that file's own address: page.ts/ and, on many disks, Page.TS open page.ts too,
    // and the dev server would hand those out as they were written
    const flat = (at: string) => at.split(sep).join('/')
    if (start && file && !flat(file).includes('/node_modules/') && (realpathSync.native(file) !== file || closedOff(flat(file.slice(real.length)), words) || path !== (path.startsWith('/@fs/') ? '/@fs/' + flat(file).replace(/^\//, '') : '/' + posix.relative(flat(realpathSync(cwd)), flat(file))))) return undefined
    if (start) {
      // Start puts an empty stand-in where the app's page would have brought in a server-only file
      if (/^\/@id\/__x00__tanstack-start-import-protection:[\w:=-]+$/.test(path) && !words.length) return { make: address.pathname }
      // Its tools leave a route's server code in as soon as a word follows the file's name. The two words the dev server writes there
      // itself, for a changed file and one named while the page runs, change nothing about the file: it is asked for without them
      if (file ? !flat(file).includes('/node_modules/') && /\.[cm]?[jt]sx?$/i.test(path) : path.startsWith('/@id/')) { if (!words.every(w => /^(t=\d{1,16}|import=?)$/.test(w))) return undefined; address = new URL(address.pathname, address) }
    }
    return file || /^\/@(vite\/(client|env)|react-refresh)$/.test(path) || /^\/@id\/(__x00__)?@?\w[\w.-]{0,60}([/:]@?\w[\w.-]{0,60}){0,8}$/.test(path) && !words.some(w => /^(raw|url|inline)/.test(w)) ? { make: address.pathname + address.search } : undefined
  }
}
// ---------- Google's fonts
/** Many apps load their typeface from Google as each page opens, and a closed frame can't. So the copy asks the door for it instead,
 *  and Declar fetches exactly the stylesheets the app's own files name, and the font files those name: a component can't add one */
const sheet = /https:\/\/fonts\.googleapis\.com\/(?:css2?|icon)\?[^"'\s)<>\\]+/g, browser = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
export function googleFonts(own: string) {
  const known = new Map<string, string>(), had = new Map<string, Promise<Buffer>>()
  const at = (url: string, end: string) => { const path = '/declar-fonts/' + createHash('sha256').update(url).digest('hex').slice(0, 24) + end; known.set(path, url); return own + path }
  const get = async (url: string) => { const res = await fetch(url, { headers: { 'user-agent': browser }, redirect: 'error', signal: AbortSignal.timeout(15_000) }); if (!res.ok) throw new Error('No font'); return Buffer.from(await res.arrayBuffer()) }
  return {
    /** A stylesheet or page of the app, asking the door */
    swap: (text: string) => text.replace(sheet, url => at(url.replace(/&amp;/g, '&'), '.css')),
    async read(path: string) {
      const url = known.get(path)
      if (!url) return undefined
      if (!had.has(path)) had.set(path, get(url).then(data => path.endsWith('.css') ? Buffer.from(data.toString('utf8').replace(/https:\/\/fonts\.gstatic\.com\/[\w./~-]+\.(woff2?|ttf|otf)/g, (font, end) => at(font, '.' + end))) : data))
      try { return await had.get(path) } catch { had.delete(path); return undefined }
    }
  }
}
export type Door = { /** Its name is made up anew each time Declar starts, so no other page or program that is open can guess where to read the app's code */ origin: string; to?: { port: number; page: string; serves: ReturnType<typeof servedBy>; /** A TanStack Start app */ start?: true; fonts?: ReturnType<typeof googleFonts> }; /** What it turned away, the latest last */ refused: string[]; /** Called before the page is served: the copy is brought up to date */ before?: () => Promise<void>; seen: number; close: () => void }
/** One door for as long as Declar runs, so Declar's own page can name it as the only address it may frame. `parent` is that page's */
export function openDoor(parent: () => string): Promise<Door> {
  return new Promise((done, fail) => {
    const door: Door = { origin: '', refused: [], seen: 0, close: () => { server.close(); server.closeAllConnections() } }
    const answer = async (req: IncomingMessage, res: ServerResponse) => {
      const own = door.origin, url = new URL(req.url || '/', own), kind = String(req.headers['sec-fetch-dest'] ?? ''), to = door.to
      if (to?.fonts && url.pathname.startsWith('/declar-fonts/') && req.headers.host === own.slice(7) && req.method === 'GET' && (kind === 'style' || kind === 'font')) {
        const data = await to.fonts.read(url.pathname)
        if (data) return res.writeHead(200, { 'access-control-allow-origin': 'null', 'x-content-type-options': 'nosniff', 'content-type': types[extname(url.pathname).slice(1)], 'cache-control': 'max-age=86400' }).end(data)
      }
      const page = kind === 'iframe' && url.pathname === to?.page
      const what = to && !page && parts.has(kind) ? to.serves(url) : undefined
      if (!to || req.headers.host !== own.slice(7) || req.method !== 'GET' || !page && !what) {
        door.refused = [...door.refused.slice(-99), req.method + ' ' + kind + ' ' + url.pathname]
        return res.writeHead(403).end()
      }
      door.seen = Date.now()
      if (page) await door.before?.()
      // Only for a page with no address of its own, which is what the closed frame is
      const always = { 'access-control-allow-origin': 'null', 'x-content-type-options': 'nosniff' }
      if (what && 'read' in what) { res.writeHead(200, { ...always, 'content-type': types[extname(what.read).slice(1).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); return createReadStream(what.read).on('error', () => res.destroy()).pipe(res) }
      const ask = request({ host: '127.0.0.1', port: to.port, path: what ? what.make : to.page, headers: { host: '127.0.0.1:' + to.port, accept: page ? 'text/html' : req.headers.accept ?? '*/*', 'accept-encoding': 'identity' } }, from => {
        const head: Record<string, string> = { ...always, 'content-type': from.headers['content-type'] ?? 'text/plain', 'cache-control': page ? 'no-store' : from.headers['cache-control'] ?? 'no-cache', ...(from.headers.etag ? { etag: from.headers.etag } : {}) }
        const map = to.start && /javascript/.test(head['content-type'])
        if (!page && !map) { res.writeHead(from.statusCode ?? 502, head); return from.pipe(res) }
        let text = ''
        from.setEncoding('utf8'); from.on('data', data => { text += data })
        // A script's source map holds the file as it was written, server code and all
        if (!page) return void from.on('end', () => {
          if (!url.pathname.includes('/node_modules/') && servesRoute(text)) { door.refused = [...door.refused.slice(-99), 'server code ' + url.pathname]; return res.writeHead(403).end() }
          res.writeHead(from.statusCode ?? 502, head).end(text.replace(/\bsourceMappingURL=data:[^\s"'`]*/g, ''))
        })
        from.on('end', () => {
          res.writeHead(from.statusCode ?? 502, { ...head, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': rules(own, parent()), 'referrer-policy': 'no-referrer' })
          const start = '<script>' + guard + '</script><style>nextjs-portal,vite-error-overlay{display:none!important}</style>'
          res.end((/<head[^>]*>/.test(text) ? text.replace(/<head[^>]*>/, m => m + start) : start + text).replace(/<link\b[^>]*\brel=["']?[^"'>]*\bprerender\b[^>]*>/gi, '').replace(/<link\b(?=[^>]*rel="stylesheet")(?![^>]*crossorigin)/gi, '<link crossorigin="anonymous"'))
        })
      })
      ask.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end()); ask.end()
    }
    const server = createServer((req, res) => void answer(req, res).catch(() => res.destroy()))
    server.on('upgrade', (req, socket) => { door.refused = [...door.refused.slice(-99), 'socket ' + req.url]; socket.destroy() })
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => { door.origin = 'http://' + randomBytes(16).toString('hex') + '.localhost:' + (server.address() as { port: number }).port; done(door) })
  })
}
/** Where a component is live: the frame's address. Its sandbox is allow-scripts and nothing more */
export const frameAt = (door: Door, ask: { name?: string; tiles?: true; props?: Record<string, unknown>; dark?: boolean }) => door.origin + (door.to?.page ?? '/') + '#' + encodeURIComponent(JSON.stringify(ask))

/** Vite makes an app's packages ready while the first page asks for them, and then tells the page to load again over a socket the
 *  frame doesn't have. So everything the page needs is asked for once before anyone sees it, until none of it is out of date */
const askDev = (port: number, path: string) => new Promise<{ status: number; text: string }>(done => { const ask = request({ host: '127.0.0.1', port, path, headers: { accept: '*/*' }, timeout: 30_000 }, res => { let text = ''; res.setEncoding('utf8'); res.on('data', d => { text += d }); res.on('end', () => done({ status: res.statusCode ?? 0, text })) }); ask.on('error', () => done({ status: 0, text: '' })); ask.on('timeout', () => ask.destroy()); ask.end() })
const brings = (text: string) => [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\bsrc=)["'](\/[^"'\s]+)["']/g)].map(m => m[1])
/** A browser says only that a file didn't load. Which one, and why, as the dev server has it; undefined when all of them do load */
async function unloaded(port: number, from: string, serves: (address: URL) => unknown) {
  const seen = new Set([from]), queue = [from]
  while (queue.length && seen.size < 500) {
    const path = queue.pop()!, name = path.replace(/[?#].*/, '')
    if (!serves(new URL(path, 'http://127.0.0.1'))) return 'It brings in a file that can’t be opened here: ' + name
    const got = await askDev(port, path), said = /"message":\s*"((?:\\.|[^"\\])*)"/.exec(got.text)?.[1]
    if (got.status >= 400 && got.status !== 504) return said ? (JSON.parse('"' + said + '"') as string) : name + ' can’t be built.'
    for (const next of brings(got.text)) if (!seen.has(next) && !next.includes('/node_modules/')) { seen.add(next); queue.push(next) }
  }
}
async function warm(port: number, page: string, signal: AbortSignal, /** The examples the page must know of: Vite takes a moment to see that a file changed */ wanted: string[] = []) {
  let used = new Set<string>()
  for (let round = 0, last = ''; round < 30; round++) {
    const seen = new Set<string>([page]), queue = [page], ready = new Set<string>()
    let old = false
    const work = async () => { while (queue.length && !signal.aborted && seen.size < 5000) {
      const got = await askDev(port, queue.pop()!)
      if (got.status === 504) old = true
      for (const next of brings(got.text)) { if (!seen.has(next)) { seen.add(next); queue.push(next) } if (/[?&]v=/.test(next)) ready.add(next) }
    } }
    // One after another at first: the page alone, then all it names
    await work()
    const now = [...ready].sort().join()
    const all = wanted.every(name => [...seen].some(path => path.includes(name)))
    used = new Set([...seen].map(path => path.replace(/[?#].*/, '')))
    if (signal.aborted || all && !old && now === last) break
    last = now
    await new Promise(done => setTimeout(done, 150))
  }
  return used
}

// ---------- The copy
export type Copy = { url: string; kind: Kind['name']; /** Only a Mac shuts the copy itself in */ shut: boolean; /** Which examples the page it serves was built with */ holds: () => Record<string, string>; /** Brings it up to date with the project and its examples */ fresh: () => Promise<void>; /** Why an example's files don't load: undefined when they do, and only Vite says it file by file */ unloaded?: (id: string) => Promise<string | undefined>; output: () => string; stop: () => void }
/** Runs a copy of the app that opens on its components. It has none of the app's secrets and nothing of the person's account; on a
 *  Mac it is also shut in (server/box.ts). Only what the app's kind is started with runs, never a script of the app's own */
/** Says when the app's packages last changed: an install touches one of these */
function packagesStamp(repo: Repo) {
  return [1, ...packageFolders(repo).flatMap(at => ['package.json', 'node_modules', 'node_modules/.package-lock.json', 'node_modules/.modules.yaml', 'node_modules/.yarn-state.yml', 'node_modules/.yarn-integrity'].map(f => posix.join(at, f) + ' ' + stamp(join(repo.path, at, f))))].join('\n')
}
/** Copying an app's packages is most of the wait, so a fresh copy of them is laid ready for the next time. No app has ever run in it:
 *  a start takes it away for itself, and another is made from the project's own packages */
function takePackages(pack: string, repo: Repo, dir: string, now: string) {
  try {
    if (readFileSync(join(pack, 'stamp'), 'utf8') !== now) return false
    rmSync(join(pack, 'stamp'))
    for (const at of packageFolders(repo)) { mkdirSync(join(dir, at), { recursive: true }); renameSync(join(pack, at, 'node_modules'), join(dir, at, 'node_modules')) }
    return true
  } catch { for (const at of packageFolders(repo)) rmSync(join(dir, at, 'node_modules'), { recursive: true, force: true }); return false }
}
const laying = new Set<string>()
function keepPackages(pack: string, repo: Repo) {
  // Only a Mac shares the files between copies, so elsewhere this would take the space of the packages again
  if (process.platform !== 'darwin' || laying.has(pack) || existsSync(join(pack, 'stamp'))) return
  laying.add(pack)
  const making = join(pack, '..', 'parts-' + process.pid + '-' + randomUUID() + '-packages')
  void (async () => {
    const was = packagesStamp(repo)
    ownFolder(making)
    await copyPackages(repo, making)
    if (packagesStamp(repo) !== was) return
    writeFileSync(join(making, 'stamp'), was)
    await rm(pack, { recursive: true, force: true }); renameSync(making, pack)
  })().catch(() => undefined).finally(() => { laying.delete(pack); void rm(making, { recursive: true, force: true }).catch(() => undefined) })
}
/** Tools that load a program from the temporary folder refuse one that others can change from above (swc says "native binding") */
function refusedFolder(tmp: string, output: string) {
  if (process.platform === 'win32' || !/native binding/i.test(output)) return undefined
  for (let at = realpathSync(tmp); at !== dirname(at); at = dirname(at)) { const mode = statSync(at).mode; if (mode & 0o022 && !(mode & 0o1000)) return 'other people on this computer can change the folder ' + at + ', and your app’s tools refuse to run below it' }
  return undefined
}
export async function runCopy(repo: Repo, root: string, examples: () => Record<string, Example>, door: Door, signal: AbortSignal, /** The person was told that this computer can't close the copy off, and said yes */ unlocked = false, /** An example that kept the whole page from being built, left out from then on */ dropped: (id: string, why: string) => void = () => undefined, system: () => string = () => ''): Promise<Copy> {
  if (!canBox() && !unlocked) throw new NotLive('this computer can’t close the copy off')
  const kind = kindOf(repo, root), id = 'parts-' + process.pid + '-' + randomUUID(), dir = join(dataPath, 'runtime', id), home = dir + '-home', walls = dir + '-box'
  let tmp = '', child: ChildProcess | undefined, fonts: Awaited<ReturnType<typeof fontDoor>> | undefined, output = '', over = false
  const stop = () => {
    if (over) return
    over = true
    if (door.to?.port === port) { door.to = undefined; door.before = undefined }
    if (child) stopTree(child)
    fonts?.close()
    for (const at of [dir, home, walls, ...(tmp ? [tmp] : [])]) try { rmSync(at, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* taken away the next time a copy is made */ }
  }
  const port = await freePort()
  try {
    const google = googleFonts(door.origin)
    /** What the copy opens on, with the app's own stylesheets asking the door for Google's fonts */
    const without = new Map<string, { code: string; why: string }>(), kept = () => Object.fromEntries(Object.entries(examples()).filter(([id, e]) => without.get(id)?.code !== e.code))
    let given: Record<string, Example> = {}, holds: Record<string, string> = {}
    /** The agent wrote one again that couldn't be built: it isn't tried, and the reason is the same */
    const sameAgain = () => { for (const [id, e] of Object.entries(examples())) { const had = without.get(id); if (had?.code === e.code) dropped(id, had.why) } }
    const setNow = () => {
      given = kept()
      const set = setFor(repo, root, kind, given, system())
      for (const file of new Set([...repoFiles(repo, ['*.css', '*.scss', '*.less', '*.html'], 1_000_000), ...[...set.files.keys()].filter(f => f.endsWith('.html'))])) { const text = set.files.get(file) ?? (mayCopy(repo, file) ? textAt(repo, file) : undefined), swapped = text && google.swap(text); if (swapped && swapped !== text) set.files.set(file, swapped) }
      return set
    }
    const set = setNow()
    const runtime = join(dataPath, 'runtime')
    clearLeft(runtime)
    for (const at of [dataPath, runtime, dir, home, walls]) ownFolder(at)
    // The app's tools refuse a temporary folder below one that others can change, and a home folder can be such a one on Linux (umask
    // 002). The system's own is made for this. On a Mac the copy is closed off, and may write only in its own folders
    tmp = process.platform === 'darwin' ? join(home, 'tmp') : mkdtempSync(join(realpathSync.native(tmpdir()), 'declar-parts-' + process.pid + '-'))
    ownFolder(tmp)
    const pack = join(runtime, 'packages-' + repo.id), stampNow = packagesStamp(repo)
    if (takePackages(pack, repo, dir, stampNow)) await copySources(repo, dir); else await copyApp(repo, dir)
    if (signal.aborted) throw new Error('Stopped')
    let put = new Map<string, string>()
    const place = (files: Map<string, string>) => { for (const [file, text] of files) if (put.get(file) !== text) placeIn(dir, file, text); for (const file of put.keys()) if (!files.has(file)) placeIn(dir, file, mayCopy(repo, file) ? textAt(repo, file) : undefined); put = files }
    place(set.files)
    const cwd = join(dir, root), bin = (path: string) => [join(cwd, 'node_modules', path), join(dir, 'node_modules', path)].find(existsSync)
    const line = devScript({ ...repo, path: join(repo.path, root) })?.line ?? ''
    const start = kind.name === 'next' ? [bin('next/dist/bin/next'), 'dev', ...(/--(webpack|turbopack|turbo)\b/.exec(line)?.slice(0, 1) ?? []), '--port', String(port), '--hostname', '127.0.0.1']
      : kind.name === 'vite' ? [bin('vite/bin/vite.js'), ...(line.match(set.files.has(posix.join(root || '.', startConfig)) ? /--mode[ =][\w./-]+/g : /--(?:config|mode)[ =][\w./-]+/g) ?? []).flatMap(a => a.split(/[ =]/)), ...(set.files.has(posix.join(root || '.', startConfig)) ? ['--config', startConfig] : []), '--port', String(port), '--strictPort', '--host', '127.0.0.1']
        : [bin('react-scripts/bin/react-scripts.js'), 'start']
    if (!start[0]) throw new NotLive('your app’s packages aren’t installed yet', 'packages')
    fonts = await fontDoor()
    const env = { ...bareEnv(home), ...fonts.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, PORT: String(port), HOST: '127.0.0.1', BROWSER: 'none', FORCE_COLOR: '0' }
    let run = { file: process.execPath, args: start as string[] }
    if (canBox()) run = (await box(join(walls, 'live.sb'), [realpathSync(dir), realpathSync(home)], [realpathSync(repo.path)], [fonts.port, port], kind.name === 'next')).wrap(run)
    run = withKeeper(run)
    child = spawn(run.file, run.args, { cwd, env, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdin!.on('error', () => undefined)
    endsWithDeclar(child)
    const hear = (data: Buffer) => { output = (output + data).slice(-12_000) }
    child.stdout!.on('data', hear); child.stderr!.on('data', hear)
    let ended = false
    child.once('exit', () => { ended = true }); child.once('error', error => { ended = true; output += error.message })
    // Next says which file it was in the page it answers with, not always in its log
    let said = ''
    const page = () => new Promise<number>(done => { const ask = request({ host: '127.0.0.1', port, path: set.page, headers: { accept: 'text/html' }, timeout: 60_000 }, res => { let text = ''; res.setEncoding('utf8'); res.on('data', d => { if (text.length < 500_000) text += d }); res.on('end', () => { said = (res.statusCode ?? 0) >= 500 ? text : ''; done(res.statusCode ?? 0) }) }); ask.on('error', () => done(0)); ask.on('timeout', () => { ask.destroy(); done(0) }); ask.end() })
    /** One example that can't be built, or a component it brings in, keeps Next from building the page at all: the ones the error names are left out */
    const leaveOut = () => {
      const all = Object.entries(kept()), named = new Set([...(said + output).matchAll(/declar-live[\\/](e\d+-[\w-]+)/g)].map(m => m[1]))
      const out = all.filter(([id], i) => named.has(slug(id, i)))
      for (const [id, e] of out) { const why = reason(output) ?? 'It can’t be built.'; without.set(id, { code: e.code, why }); dropped(id, why) }
      if (out.length) place(setNow().files)
      return out.length > 0
    }
    let leftAt = 0
    const until = Date.now() + 90_000
    for (let status = 0; status !== 200;) {
      if (signal.aborted) throw new Error('Stopped')
      // Next takes a moment to see that a file is gone
      if (status >= 500 && !ended) { if (leaveOut()) { status = 0; leftAt = Date.now() } else if (Date.now() - leftAt < 8000) status = 0 }
      if (ended || Date.now() > until || status >= 300) throw Object.assign(new NotLive(status >= 300 && status < 400 ? 'your app sends every page somewhere else first, like a sign-in' : refusedFolder(tmp, output) ?? 'the copy of your app didn’t start', status >= 300 && status < 400 ? 'signin' : 'start'), { detail: reason(output) ?? output.slice(-1500), status })
      status = await page()
      if (!status) await new Promise(done => setTimeout(done, 200))
    }
    holds = versionsOf(given)
    const names = () => [...put.keys()].filter(f => /declar-live\/e\d+-/.test(f)).map(f => posix.basename(f))
    /** What the page brought in last time, by its address without the words after it */
    let used = kind.name === 'vite' ? await warm(port, set.page, signal, names()) : new Set<string>()
    // The person goes on working: what changed in the project since is brought over before a component is shown
    const stamps = () => new Map(repoFiles(repo, ['*'], 1_000_000).map(f => [f, stamp(join(repo.path, f))]))
    let had = stamps(), turn = 0
    /** Vite answers with a file as it was until it hears that it changed, which takes longer on a busy computer. So each changed file the page
     *  uses is asked for until its answer is another one. One that only reads the same is waited for a moment and then left */
    const answers = async (files: string[]) => {
      const at = files.flatMap(f => [set.base + '/' + posix.relative(root || '.', f), '/@fs' + posix.join('/', join(dir, f).split(sep).join('/'))]).filter(path => used.has(path))
      return new Map(await Promise.all(at.map(async path => [path, (await askDev(port, path)).text] as const)))
    }
    const noticed = async (before: Map<string, string>) => {
      for (const until = Date.now() + 5000; before.size && Date.now() < until && !over && !signal.aborted; await new Promise(done => setTimeout(done, 100))) for (const [path, was] of before) if ((await askDev(port, path)).text !== was) before.delete(path)
    }
    const update = async () => {
      if (over) return
      sameAgain()
      const now = stamps()
      const changed = [...now].filter(([f, at]) => had.get(f) !== at).map(([f]) => f), gone = [...had.keys()].filter(f => !now.has(f))
      had = now
      const next = setNow(), same = !changed.length && !gone.length && next.files.size === put.size && [...next.files].every(([f, text]) => put.get(f) === text)
      if (same) { holds = versionsOf(given); return }
      const before = await answers([...changed.filter(f => !next.files.has(f)), ...[...next.files].filter(([f, text]) => put.get(f) !== text).map(([f]) => f)])
      for (const f of changed) if (!next.files.has(f) && mayCopy(repo, f)) { const text = textAt(repo, f); if (text !== undefined && /\.(m?[jt]sx?|css|s[ac]ss|less|json|html|svg)$/.test(f)) placeIn(dir, f, text) }
      for (const f of gone) placeIn(dir, f, undefined)
      place(next.files)
      // A new example or an edit can bring in a package the copy hasn't made ready yet
      if (kind.name === 'vite') { await new Promise(done => setTimeout(done, 400)); await noticed(before); used = await warm(port, set.page, signal, names()) }
      else {
        // Next answers with the page as it was until it hears of the change. So the page's mark is changed last, and the page asked for until it has the new one
        const now = mark + ++turn + '"'
        if (next.marked) placeIn(dir, next.marked, next.files.get(next.marked)!.replace(mark + '0"', now))
        for (const until = Date.now() + 15_000; Date.now() < until && !over && !signal.aborted; await new Promise(done => setTimeout(done, 200))) {
          if (await page() >= 500) leaveOut()
          else if (!next.marked || (await askDev(port, set.page)).text.includes(now)) break
        }
      }
      holds = versionsOf(given)
    }
    // Many components open at once: they wait for the same update
    let last = Promise.resolve()
    const fresh = door.before = () => last = last.then(update, update)
    door.to = { port, page: set.page, serves: servedBy(kind.name, dir, cwd, set.base, set.dist, kind.start), ...(kind.start ? { start: true as const } : {}), fonts: google }
    keepPackages(pack, repo)
    return { url: 'http://127.0.0.1:' + port, kind: kind.name, shut: canBox(), holds: () => holds, fresh: () => fresh().catch(() => undefined), ...(kind.name === 'vite' ? { unloaded: async (id: string) => { const file = [...put.keys()].find(f => f.replace(/\.\w+$/, '').endsWith('/' + slug(id, Object.keys(given).indexOf(id)))), to = door.to; return file && to?.port === port ? unloaded(port, set.base + '/' + posix.relative(root || '.', file), to.serves) : undefined } } : {}), output: () => output, stop }
  } catch (error) { stop(); throw error }
}
