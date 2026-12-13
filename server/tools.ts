import { readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { cssName, exportName, hexColor, importChanges, modesOf, exportSystem, importTokens, proposalInput, resolveToken, searchSystem, tokenValue, validateSystem, type EntryKind, type System } from '../shared/system.ts'
import { contrastPairs, contrastRatio, measure, needed, ratioText, roleOf, toRgba, type Pair } from '../shared/contrast.ts'
import type { Repo, TurnStep } from '../shared/workspace.ts'
import type { Proposal } from '../shared/system.ts'
import { agentNames, agentOf, recordCall } from './agents.ts'
import { draftProposal, readSystem } from './store.ts'
import { isLibraryRepo } from './library.ts'

const kind = z.enum(['token', 'component', 'guideline'])
const format = z.enum(['json', 'resolver', 'css', 'md'])
export const toolSpecs = [
  { name: 'search_system', description: 'Search the repo’s approved tokens, components and guidelines by name or role, such as “text field”, “primary action” or “border width”. Results are ranked and include the import name, source, CSS variable and value. An empty query lists every entry of the kind. When nothing matches, the result lists every component and dimension token: check them before reporting a gap.', input: z.object({ query: z.string().max(500), kind: kind.optional() }) },
  { name: 'read_entry', description: 'Read an approved entry by its kind and identifier.', input: z.object({ id: z.string().max(160), kind }) },
  { name: 'export_system', description: 'Return the approved system as text: json is one DTCG file in the first mode, resolver is a DTCG 2025.10 resolver document with every mode, css is CSS variables per mode, md is DESIGN.md.', input: z.object({ format }) },
  { name: 'propose_change', description: 'Store a design-system draft for a human to review in Declar. Does not apply or publish. A token is { type, value, description, modes? } with DTCG 2025.10 types and value shapes; value is the first mode\u2019s value and modes maps each other mode to its value. To add, rename or remove a mode, include { kind: "modes", id: "modes", value: [every mode, first is the default] }.', input: proposalInput },
  { name: 'measure_contrast', description: 'Measure a color token against every surface token, in each mode, with WCAG 2.2 ratios: text needs 4.5; a focus ring, border, divider or icon needs 3 (non-text). Give candidate (an alias such as "{ink.primary}" or a hex color) to measure what the token would read with that value, in one mode or all. Read-only.', input: z.object({ id: z.string().max(160), candidate: z.string().max(200).optional(), mode: z.string().max(40).optional() }) },
  { name: 'read_source', description: 'Read the code of an approved component from its source file in the repo, to see which tokens and props it really uses before recommending or changing it. Read-only; only the file a component entry names.', input: z.object({ id: z.string().max(160) }) },
  { name: 'propose_token_import', description: 'Validate a DTCG JSON file, or a DTCG resolver document whose sources are inline, and draft the import for review. A resolver\u2019s modifier becomes the system\u2019s modes.', input: z.object({ tokens: z.record(z.string(), z.unknown()), rationale: z.string().max(4000) }) }
] as const

/** A compact view of an entry so agents can choose without reading each one. */
export function summarize(system: System, entry: ReturnType<typeof searchSystem>[number]) {
  const { id, kind, name, value } = entry
  if ('body' in value) return { id, kind, name, summary: value.body.slice(0, 280) }
  if ('example' in value) return { id, kind, name, import: exportName(value), source: value.source, description: value.description, example: value.example }
  const modes = modesOf(system)
  return {
    id, kind, name, type: value.type, css: 'var(' + cssName(id) + ')', value: tokenValue(resolveToken(system.tokens, id)), description: value.description,
    ...(modes.length ? { modes: Object.fromEntries(modes.map(mode => [mode, tokenValue(resolveToken(system.tokens, id, mode))])) } : {})
  }
}

type ToolContext = { author?: string; base?: string; origin?: Proposal['origin']; onProposal?: (id: string) => void; onSource?: (key: string) => void }
export function systemTool(repo: Repo, name: string, data: unknown, context: ToolContext): unknown {
  const { system, revision } = readSystem(repo)
  const propose = (input: unknown) => {
    if (isLibraryRepo(repo)) throw new Error('This is a Library system, which is read-only. Tell the person to duplicate it into their repo to change it.')
    const proposal = draftProposal(repo, input, context.author || 'External agent', context.base, context.origin)
    context.onProposal?.(proposal.id)
    return { id: proposal.id, title: proposal.title, status: proposal.status }
  }
  switch (name) {
    case 'search_system': {
      const input = toolSpecs[0].input.parse(data)
      const matches = searchSystem(system, input.query, input.kind).slice(0, 30).map(entry => summarize(system, entry))
      if (matches.length) return { system: system.name, revision, matches }
      const catalog = searchSystem(system, '').filter(entry => entry.kind === 'component' || ('type' in entry.value && entry.value.type === 'dimension'))
      return {
        system: system.name, revision, matches,
        note: 'No entry matched this query. Check these approved components and dimension tokens before reporting a gap. If none fits, propose a new entry instead of hard-coding a value.',
        catalog: catalog.map(entry => summarize(system, entry))
      }
    }
    case 'read_entry': {
      const input = toolSpecs[1].input.parse(data)
      const entry = searchSystem(system, '', input.kind as EntryKind).find(item => item.id === input.id)
      if (!entry) throw new Error('That entry does not exist in the approved system.')
      context.onSource?.(entry.kind + ':' + entry.id)
      return { ...entry, revision }
    }
    case 'export_system': return { revision, contents: exportSystem[toolSpecs[2].input.parse(data).format](system) }
    case 'propose_change': return propose(data)
    case 'measure_contrast': return measureContrast(system, toolSpecs[4].input.parse(data))
    case 'read_source': {
      const input = toolSpecs[5].input.parse(data)
      const component = system.components?.[input.id]
      if (!component) throw new Error('That component does not exist in the approved system. Search for it first.')
      return { id: input.id, ...readSource(repo, component.source, component.name), revision }
    }
    case 'propose_token_import': {
      const input = toolSpecs[6].input.parse(data)
      const preview = importTokens(input.tokens, system.tokens, { modes: modesOf(system) })
      if (preview.issues.length) return { issues: preview.issues }
      return propose({ title: 'Import design tokens', rationale: input.rationale, changes: importChanges(preview, system) })
    }
    default: throw new Error('Unknown design-system tool.')
  }
}

// ---------- A component's own code, read from the repo (never outside it, never through a link out of it)
const sourceLimit = 24_000
export function readSource(repo: Repo, source: string, name: string) {
  const file = source.split('#')[0].trim()
  if (!file || /^[a-z]+:/i.test(file)) throw new Error('This component names no file in the repo' + (file ? ' (its source is ' + file.slice(0, 120) + ')' : '') + '.')
  const root = realpathSync(repo.path)
  const path = resolve(root, file)
  let real: string
  try { real = realpathSync(path) } catch { throw new Error(file + ' isn’t in this repo.') }
  if (!real.startsWith(root + sep) || !statSync(real).isFile()) throw new Error(file + ' isn’t a file in this repo.')
  // Component code only: never a hidden file or folder (.env, .git) or anything that isn't a source file
  const inside = real.slice(root.length + 1)
  if (inside.split(sep).some(part => part.startsWith('.')) || !/\.(tsx?|jsx?|mjs|vue|svelte|astro|css|scss|less|html|mdx)$/i.test(inside)) throw new Error(file + ' isn’t a component source file Declar reads.')
  const text = readFileSync(real, 'utf8')
  if (text.length <= sourceLimit) return { file, text }
  // A long file: the part around the component's own definition
  const at = Math.max(0, text.search(new RegExp('(function|const|class)\\s+' + name.replace(/[^\w]/g, '') + '\\b')))
  const start = Math.max(0, at - 2000)
  return { file, text: text.slice(start, start + sourceLimit), truncated: true, from: text.slice(0, start).split('\n').length }
}

// ---------- Contrast, measured by Declar (the same numbers Contrast and the change page show)
function measureContrast(system: System, input: { id: string; candidate?: string; mode?: string }) {
  const token = system.tokens[input.id]
  if (!token) throw new Error('That token does not exist in the approved system.')
  const modes = modesOf(system)
  if (input.mode && !modes.includes(input.mode)) throw new Error('This system has no mode named ' + input.mode + '. Its modes: ' + (modes.join(', ') || 'one default mode') + '.')
  let measured = system
  if (input.candidate) {
    const value = /^#[0-9a-f]{6}$/i.test(input.candidate) ? hexColor(input.candidate) : input.candidate
    const next = input.mode && input.mode !== modes[0] ? { ...token, modes: { ...token.modes, [input.mode]: value } } : !input.mode ? { ...token, value, modes: undefined } : { ...token, value }
    measured = validateSystem({ ...system, tokens: { ...system.tokens, [input.id]: next } })
  }
  const role = roleOf(input.id, measured.tokens[input.id])
  if (measured.tokens[input.id].type !== 'color') throw new Error(input.id + ' is not a color, so Declar has nothing to measure.')
  if (role === 'surface') throw new Error(input.id + ' is a surface. Measure a text, line, icon or focus color on it instead.')
  // A line, border, icon or other color that isn't text: measured like a focus ring, against WCAG 1.4.11's 3 to 1 (non-text)
  const pairs = role ? contrastPairs(measured).filter(pair => pair.fg === input.id) : nonText(measured, input.id)
  const shown = (input.mode ? [input.mode] : modes.length ? modes : [''])
  return {
    id: input.id, candidate: input.candidate, need: pairs[0]?.need,
    modes: Object.fromEntries(shown.map(mode => {
      const list = pairs.flatMap(pair => pair.modes[mode] ? [{ surface: pair.bg, ratio: Number(ratioText(pair.modes[mode]!.ratio)), pass: pair.modes[mode]!.pass }] : [])
      return [mode || 'default', { surfaces: list, lowest: Math.min(...list.map(item => item.ratio)), highest: Math.max(...list.map(item => item.ratio)) }]
    }))
  }
}

/** A color that isn't text or a focus ring (a border, divider, icon) on every surface, in each mode: WCAG 1.4.11 asks 3 to 1. */
function nonText(system: System, id: string): Pair[] {
  const surfaces = Object.entries(system.tokens).filter(([key, token]) => roleOf(key, token) === 'surface').map(([key]) => key)
  const modes = modesOf(system).length ? modesOf(system) : [undefined]
  const rgba = (key: string, mode?: string) => { try { const token = resolveToken(system.tokens, key, mode); return token.type === 'color' ? toRgba(token.value as Parameters<typeof toRgba>[0]) : undefined } catch { return undefined } }
  return surfaces.flatMap(bg => {
    const modesMeasured = Object.fromEntries(modes.map(mode => { const a = rgba(id, mode), b = rgba(bg, mode); return [mode ?? '', a && b ? measure(contrastRatio(a, b), 'ring') : undefined] }))
    return Object.values(modesMeasured).some(Boolean) ? [{ fg: id, bg, kind: 'ring' as const, need: needed('ring'), modes: modesMeasured }] : []
  })
}

/** One line of "see what I did" for a tool call Declar answered: what it did, and the fact it found. */
export function stepOf(name: string, input: any, result: any): TurnStep | undefined {
  const key = name.split('__').at(-1)
  const n = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 'es')
  if (!result || result.issues) return undefined
  switch (key) {
    case 'search_system': return { label: input?.query ? 'Searched the system for “' + String(input.query).slice(0, 40) + '”' : 'Listed the system', detail: n(result.matches?.length ?? 0, 'match') }
    case 'read_entry': {
      const value = result.value
      const detail = value && 'type' in value ? (typeof value.value === 'string' && /^\{.+\}$/.test(value.value) ? 'points to ' + value.value.slice(1, -1) : undefined) : result.name
      return { label: 'Read ' + input.id, detail }
    }
    case 'measure_contrast': {
      const all = Object.entries(result.modes as Record<string, { surfaces: unknown[]; lowest: number; highest: number }>).filter(([, m]) => m.surfaces.length)
      if (!all.length) return undefined
      const [mode, m] = all.length === 1 ? all[0] : [undefined, { surfaces: all[0][1].surfaces, lowest: Math.min(...all.map(([, x]) => x.lowest)), highest: Math.max(...all.map(([, x]) => x.highest)) }]
      const range = m.lowest === m.highest ? m.lowest.toFixed(1) : m.lowest.toFixed(1) + ' to ' + m.highest.toFixed(1)
      const where = m.surfaces.length + ' ' + (mode && mode !== 'default' ? mode + ' ' : '') + 'surface' + (m.surfaces.length === 1 ? '' : 's')
      return input.candidate
        ? { label: 'Tried ' + String(input.candidate).replace(/^\{|\}$/g, '') + ' on the same ' + m.surfaces.length, detail: range, bad: m.lowest < result.need }
        : { label: 'Measured ' + input.id + ' on ' + where, detail: range, bad: m.lowest < result.need }
    }
    case 'export_system': return { label: 'Exported the system', detail: input?.format }
    case 'read_source': return { label: 'Read the code of ' + String(input?.id ?? '').slice(0, 40), detail: result.file + (result.truncated ? ', in part' : '') }
    case 'propose_change': case 'propose_token_import': return { label: 'Drafted 1 change', detail: 'pending' }
  }
  return undefined
}


/** What an outside agent did, in words, for the change it drafts next ("Cursor searched the system, read radius.panel, then proposed this"). */
function said(tool: string, data: unknown) {
  const input = (data ?? {}) as { id?: string; format?: string }
  return tool === 'search_system' ? 'searched the system' : tool === 'read_entry' && input.id ? 'read ' + input.id : tool === 'read_source' && input.id ? 'read the code of ' + input.id : tool === 'export_system' ? 'exported the system' + (input.format ? ' as ' + input.format : '') : ''
}

export async function startMcp(repo: Repo, context: ToolContext = {}) {
  const mcp = new McpServer({ name: 'Declar', version: '0.1.0' })
  const calls: string[] = []
  for (const tool of toolSpecs) {
    mcp.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, (data: unknown) => {
      try {
        // Declar's own conversation passes --author; an outside agent doesn't, so Declar names it from what it announces
        // (Cursor, Claude Code, Codex) and counts its calls, which is how Connect knows it is connected.
        const client = mcp.server.getClientVersion()?.name
        const outside = !context.author
        const agent = outside ? agentOf(client) : undefined
        const author = context.author || (agent ? agentNames[agent] : client) || 'External agent'
        if (agent) { try { recordCall(repo.path, agent, tool.name) } catch { /* a call never fails because the log can't be written */ } }
        const result = systemTool(repo, tool.name, data, { ...context, author, ...(outside ? { origin: { kind: 'agent' as const, agent: author, calls: calls.slice(-6) } } : {}), onProposal: () => { calls.length = 0 } })
        const line = said(tool.name, data)
        if (outside && line && calls.at(-1) !== line) calls.push(line)
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'The tool failed.' }] }
      }
    })
  }
  await mcp.connect(new StdioServerTransport())
}
