// The deterministic half of Import from code: find the repo's stylesheet with the most custom properties and read it into
// tokens with its modes (shared/css-tokens.ts). Naming and grouping beyond that is the agent's work (build step 6).
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cssToResolver } from '../shared/css-tokens.ts'
import { importChanges, importTokens } from '../shared/system.ts'
import type { Repo } from '../shared/workspace.ts'
import { draftProposal, gitSync, readSystem } from './store.ts'

export type Scan = { file?: string; colors: number; tokens: number; modes: string[]; issues: string[] }

function stylesheets(repo: Repo) {
  let files: string[]
  try { files = gitSync(repo.path, 'ls-files', '--cached', '--others', '--exclude-standard', '*.css').split('\n').filter(Boolean) } catch { return [] }
  return files.filter(file => !/(^|\/)(node_modules|dist|build|vendor|\.next|coverage)\//.test(file)).filter(file => {
    try { return statSync(join(repo.path, file)).size < 2_000_000 } catch { return false }
  })
}

function read(repo: Repo) {
  let best: { file: string; css: string; count: number } | undefined
  for (const file of stylesheets(repo)) {
    const css = readFileSync(join(repo.path, file), 'utf8')
    const count = (css.match(/--[\w-]+\s*:/g) || []).length
    if (count && (!best || count > best.count)) best = { file, css, count }
  }
  return best
}

export function scan(repo: Repo): Scan {
  const best = read(repo)
  if (!best) return { colors: 0, tokens: 0, modes: [], issues: [] }
  const { resolver, modes, issues } = cssToResolver(best.css, { name: repo.name })
  const result = importTokens(resolver, {}, { modes: modes.length ? modes : undefined })
  const colors = Object.values(result.tokens).filter(token => token.type === 'color').length
  return { file: best.file, colors, tokens: Object.keys(result.tokens).length, modes: result.modes ?? modes, issues: [...issues, ...result.issues] }
}

// One pending change with every token the stylesheet holds. Nothing is written to the repo until it's applied.
export function adopt(repo: Repo, author: string) {
  const best = read(repo)
  if (!best) throw new Error('Declar found no colors, sizes or fonts to adopt here.')
  const { system } = readSystem(repo)
  const { resolver, modes } = cssToResolver(best.css, { name: repo.name })
  const result = importTokens(resolver, system.tokens, { modes: modes.length ? modes : undefined })
  const changes = importChanges(result, system)
  if (!changes.length) throw new Error('The system already has every token in ' + best.file + '.')
  return draftProposal(repo, { title: 'Import the styles in this repo', rationale: `Read ${best.file}: ${Object.keys(result.tokens).length} tokens${result.modes?.length ? ' in ' + result.modes.join(' and ') : ''}.`, changes }, author)
}
