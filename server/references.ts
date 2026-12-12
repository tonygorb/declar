// Start from references: what Declar can measure from a link before the agent drafts a system. The agent has no browser and
// no eyes (it runs with Declar's tools only), so Declar reads the page's own colors, fonts and corner radii and hands them over as data.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Reference } from '../shared/workspace.ts'

export type LinkFacts = {
  url: string; title?: string; themeColor?: string
  colors: { hex: string; uses: number }[]
  variables: Record<string, string>
  fonts: { name: string; uses: number }[]
  radii: { value: string; uses: number }[]
  /** box-shadow values the page writes out: the references' elevation */
  shadows?: { value: string; uses: number }[]
  note?: string
}

const hex6 = (hex: string) => '#' + (hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1, 7)).toLowerCase()
const channel = (n: string) => Math.max(0, Math.min(255, Math.round(parseFloat(n)))).toString(16).padStart(2, '0')
const top = <T extends string>(counts: Map<T, number>, n: number) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, n)
const bump = <T extends string>(counts: Map<T, number>, key: T) => counts.set(key, (counts.get(key) ?? 0) + 1)

/** The colors, custom properties, fonts and radii a page's HTML and stylesheets write out. Pure, so it is tested without a network. */
export function extractFacts(url: string, html: string, sheets: string[]): LinkFacts {
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).concat(sheets, [...html.matchAll(/style="([^"]*)"/gi)].map(m => m[1])).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  const colors = new Map<string, number>(), fonts = new Map<string, number>(), radii = new Map<string, number>(), shadows = new Map<string, number>()
  for (const m of css.matchAll(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) bump(colors, hex6(m[0]))
  for (const m of css.matchAll(/rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*([\d.]+%?))?\s*\)/gi)) {
    if (m[4] !== undefined && parseFloat(m[4]) < 1) continue
    bump(colors, '#' + channel(m[1]) + channel(m[2]) + channel(m[3]))
  }
  const variables: Record<string, string> = {}
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\))\s*[;}]/gi)) {
    if (Object.keys(variables).length < 40 && !(m[1] in variables)) variables[m[1]] = m[2]
  }
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    const first = m[1].split(',')[0].trim().replace(/^["']|["']$/g, '')
    if (first && !/^(inherit|initial|var\(|-apple-system|system-ui|ui-|sans-serif|serif|monospace)/i.test(first)) bump(fonts, first)
  }
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^&"'>]+)/gi)) {
    for (const family of decodeURIComponent(m[1]).split('|')) bump(fonts, family.split(':')[0].replace(/\+/g, ' '))
  }
  for (const m of css.matchAll(/(?<![\w-])box-shadow\s*:\s*([^;}]+)/gi)) { const value = m[1].replace(/\s*!important\s*$/i, '').replace(/\s+/g, ' ').trim(); if (value && !/^(none|inherit|initial|unset|revert)$/i.test(value) && !/^var\(/i.test(value)) bump(shadows, value) }
  for (const m of css.matchAll(/border-radius\s*:\s*(\d+(?:\.\d+)?(?:px|rem))/gi)) bump(radii, m[1])
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1].replace(/\s+/g, ' ').trim().slice(0, 120)
  const themeColor = /<meta[^>]+name=["']theme-color["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
  return {
    url, ...(title ? { title } : {}), ...(themeColor ? { themeColor } : {}),
    colors: top(colors, 16).map(([hex, uses]) => ({ hex, uses })), variables,
    fonts: top(fonts, 5).map(([name, uses]) => ({ name, uses })), radii: top(radii, 5).map(([value, uses]) => ({ value, uses })), shadows: top(shadows, 5).map(([value, uses]) => ({ value, uses }))
  }
}

const privateAddress = (address: string) => {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  const v = address.toLowerCase()
  if (v.startsWith('::ffff:')) return privateAddress(v.slice(7))
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')
}

/** A link is read only if it is a public web address: Declar runs on the person's computer, so it never reaches into their network. */
export async function publicUrl(text: string) {
  const url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : 'https://' + text.trim())
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https links can be read.')
  if (url.username || url.password) throw new Error('Remove the sign-in from this link.')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map(entry => entry.address)
  if (!addresses.length || addresses.some(privateAddress)) throw new Error('Declar reads public web pages only.')
  return url
}

async function get(text: string, limit: number, signal: AbortSignal, hops = 0): Promise<{ url: URL; body: string }> {
  const url = await publicUrl(text)
  const res = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'Declar (design system drafts)', Accept: 'text/html,text/css,*/*' } })
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (hops >= 3) throw new Error('This link redirects too many times.')
    return get(new URL(res.headers.get('location')!, url).href, limit, signal, hops + 1)
  }
  if (!res.ok) throw new Error('The page answered ' + res.status + '.')
  const reader = res.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (reader) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.length
    if (size > limit) { await reader.cancel(); break }
    chunks.push(part.value)
  }
  return { url, body: Buffer.concat(chunks).toString('utf8') }
}

/** Reads one link: the page, then up to three of its stylesheets. Failing to read a stylesheet is not a failure; the page's own styles still count. */
export async function readLink(link: string, signal: AbortSignal): Promise<LinkFacts> {
  const page = await get(link, 1_500_000, signal)
  const hrefs = [...page.body.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(tag => /rel=["']?stylesheet/i.test(tag)).map(tag => /href=["']([^"']+)["']/i.exec(tag)?.[1]).filter((href): href is string => !!href).slice(0, 3)
  const sheets: string[] = []
  for (const href of hrefs) {
    try { sheets.push((await get(new URL(href, page.url).href, 1_000_000, signal)).body) } catch { /* This stylesheet could not be read; the others still count. */ }
  }
  const facts = extractFacts(page.url.href, page.body, sheets)
  if (!facts.colors.length && !Object.keys(facts.variables).length) facts.note = 'No colors were written out in this page’s HTML or stylesheets (it may draw them with scripts).'
  return facts
}

export const label = (reference: Reference) => reference.kind === 'link' ? reference.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : reference.name
