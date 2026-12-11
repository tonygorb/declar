import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { exportSystem, importTokens, proposalInput, searchSystem, type EntryKind } from '../shared/system.ts'
import type { Repo } from '../shared/workspace.ts'
import { draftProposal, readSystem } from './store.ts'

const kind = z.enum(['token', 'component', 'guideline'])
const format = z.enum(['json', 'css', 'md'])
export const toolSpecs = [
  { name: 'search_system', description: 'Search the repo’s current approved tokens, components and guidelines.', input: z.object({ query: z.string().max(500), kind: kind.optional() }) },
  { name: 'read_entry', description: 'Read an approved entry by its kind and identifier.', input: z.object({ id: z.string().max(160), kind }) },
  { name: 'export_system', description: 'Return approved DTCG tokens, CSS variables, or DESIGN.md as text.', input: z.object({ format }) },
  { name: 'propose_change', description: 'Store a design-system draft for a human to review in Declar. Does not apply or publish.', input: proposalInput },
  { name: 'propose_token_import', description: 'Validate a DTCG JSON object and draft the token import for review.', input: z.object({ tokens: z.record(z.string(), z.unknown()), rationale: z.string().max(4000) }) }
] as const

type ToolContext = { author: string; base?: string; onProposal?: (id: string) => void; onSource?: (key: string) => void }
export function systemTool(repo: Repo, name: string, data: unknown, context: ToolContext): unknown {
  const { system, revision } = readSystem(repo)
  const propose = (input: unknown) => {
    const proposal = draftProposal(repo, input, context.author, context.base)
    context.onProposal?.(proposal.id)
    return { id: proposal.id, title: proposal.title, status: proposal.status }
  }
  switch (name) {
    case 'search_system': {
      const input = toolSpecs[0].input.parse(data)
      return { system: system.name, revision, matches: searchSystem(system, input.query, input.kind).slice(0, 30).map(({ id, kind, name }) => ({ id, kind, name })) }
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
    case 'propose_token_import': {
      const input = toolSpecs[4].input.parse(data)
      const preview = importTokens(input.tokens, system.tokens)
      if (preview.issues.length) return { issues: preview.issues }
      return propose({ title: 'Import design tokens', rationale: input.rationale, changes: Object.entries(preview.tokens).map(([id, value]) => ({ id, value, kind: 'token' })) })
    }
    default: throw new Error('Unknown design-system tool.')
  }
}

export async function startMcp(repo: Repo, context: ToolContext = { author: 'External agent' }) {
  const mcp = new McpServer({ name: 'Declar', version: '0.1.0' })
  for (const tool of toolSpecs) {
    mcp.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, (data: unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(systemTool(repo, tool.name, data, context)) }] }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'The tool failed.' }] }
      }
    })
  }
  await mcp.connect(new StdioServerTransport())
}
