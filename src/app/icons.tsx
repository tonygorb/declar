// Icons and marks exactly as the design draws them (tools/components.py ic, brand, agent_mark; tools/screens.py FT).
// Phosphor Regular (MIT) in hub/icons, Phosphor Fill in hub/icons-fill, product marks (LobeHub MIT, Simple Icons CC0) in hub/brands.
import { logoPath, wordPath } from './hub/logo.ts'

const load = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, svg]) => {
  const name = path.split('/').pop()!.replace('.svg', '')
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 256 256'
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>[\s\S]*?<\/title>/, '')
    // 21 design icons carry a C2PA manifest (base64) in <metadata>: drawn as text, it reached the menu's accessible name (founder recheck 9ca4a63)
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
  const fillRule = svg.match(/<svg[^>]*fill-rule="([^"]+)"/)?.[1]
  return [name, { viewBox, inner, fillRule }]
}))
const icons = load(import.meta.glob('./hub/icons/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)
const fills = load(import.meta.glob('./hub/icons-fill/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)
const brands = load(import.meta.glob('./hub/brands/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)

export type IconName = string
export function Icon({ name, size = 16, style, title }: { name: IconName; size?: 16 | 14 | 12 | 20 | 18 | 13 | 22 | 28; style?: React.CSSProperties; title?: string }) {
  if (name === 'logo') return <Logo size={size} />
  const icon = icons[name]
  if (!icon) throw new Error('Missing icon ' + name)
  const cls = 'i i-' + name + (size === 14 ? ' s14' : size === 12 ? ' s12' : '')
  const box = size === 16 || size === 14 || size === 12 ? undefined : size
  return <svg className={cls} aria-hidden={title ? undefined : true} viewBox={icon.viewBox} fill="currentColor" width={box} height={box} style={box ? { ...style, width: box, height: box } : style}
    dangerouslySetInnerHTML={{ __html: (title ? `<title>${title}</title>` : '') + icon.inner }} />
}

export function Logo({ size = 14 }: { size?: number }) {
  return <svg className="i logo" width={size} height={+(size * 124 / 140).toFixed(1)} viewBox="0 0 140 124" fill="currentColor" aria-hidden="true"><path d={logoPath} /></svg>
}

export function Brand({ name, size = 20 }: { name: string; size?: number }) {
  const mark = brands[name]
  if (!mark) throw new Error('Missing mark ' + name)
  return <svg className="brand" aria-hidden="true" width={size} height={size} viewBox={mark.viewBox} fill="currentColor" fillRule={mark.fillRule as 'evenodd' | undefined}
    style={{ flex: 'none', lineHeight: 1 }} dangerouslySetInnerHTML={{ __html: mark.inner }} />
}

// The row-mark convention (12 Dec): a solid tile in the row's color with a white Phosphor Fill glyph.
export const tileColor = { repo: '#52525B', blank: '#52525B', code: '#2563EB', library: '#EA580C', references: '#9333EA', check: '#16A34A', tokens: '#0891B2' } as const
export function Tile({ icon, color, size = 18 }: { icon: string; color: string; size?: number }) {
  const glyph = fills[icon]
  if (!glyph) throw new Error('Missing fill icon ' + icon)
  return <span className="ft2" style={{ background: color }}>
    <svg width={size} height={size} style={{ color: '#fff' }} viewBox={glyph.viewBox} fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: glyph.inner }} />
  </span>
}
export const RepoTile = () => <Tile icon="folder" color={tileColor.repo} />

export const agents = { 'Claude Code': 'claude-color', 'Claude Desktop': 'claude-color', Codex: 'codex-color', Cursor: 'cursor', OpenCode: 'opencode', 'Grok Build': 'grok', Ollama: 'ollama' } as const
export type AgentName = keyof typeof agents
/** An agent Declar has no mark for (any MCP client can draft a change, under its own name) shows its name alone */
export const AgentMark = ({ name, size = 20 }: { name: string; size?: number }) => Object.hasOwn(agents, name) ? <Brand name={agents[name as AgentName]} size={size} /> : null
/** The wordmark as drawn (D013 final), sized by CSS: .d-side .brand svg.word */
export function Wordmark() {
  return <svg className="word" viewBox="170.4 14.84 343.82 93.7" fill="currentColor" role="img" aria-label="Declar"><path d={wordPath} /></svg>
}
