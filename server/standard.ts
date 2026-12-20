// D118: an app read into the standard's parts (shared/standard.ts), from its own files: its markup and stylesheets, its own
// installed Tailwind's theme.css, next/font, and its components where components.json puts them (shadcn's ui alias).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { fontsOf, readStandard, type Standard } from '../shared/standard.ts'
import { sources } from './adopt.ts'
import { draftProposal, proposalsOf, readSystem, reviseProposal } from './store.ts'
import { colorRolesDraft, type ColorQuestion } from '../shared/color-roles.ts'

export type FoundComponent = { name: string; file: string; parts: number; variants?: number; sizes?: number; importedIn: number }
export type StandardRead = Standard & { components: FoundComponent[]; componentsFrom?: string }

/** The installed Tailwind's own theme, or nothing when the app doesn't have Tailwind 4 installed */
export function themeCssOf(repo: Repo) {
  const file = join(repo.path, 'node_modules', 'tailwindcss', 'theme.css')
  try { return existsSync(file) ? readFileSync(file, 'utf8') : '' } catch { return '' }
}

/** components.json's ui alias ("@/components/ui") as a folder in the repo, when the folder is there */
export function uiFolderOf(repo: Repo) {
  try {
    const config = JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { aliases?: { ui?: string; components?: string } }
    const alias = config.aliases?.ui ?? (config.aliases?.components ? config.aliases.components + '/ui' : undefined)
    if (!alias) return undefined
    const folder = alias.replace(/^[@~]\//, '')
    return existsSync(join(repo.path, folder)) ? folder : undefined
  } catch { return undefined }
}

const pascal = (file: string) => file.replace(/\.[jt]sx?$/, '').split(/[-_]/).map(w => w[0]?.toUpperCase() + w.slice(1)).join('')

/** The components in components.json's ui folder: one per file, its exported parts, its cva variants and sizes, and how many files import it */
export function componentsOf(repo: Repo, files: { path: string; text: string }[]): FoundComponent[] {
  const folder = uiFolderOf(repo)
  if (!folder) return []
  const out: FoundComponent[] = []
  for (const name of readdirSync(join(repo.path, folder)).filter(f => /\.[jt]sx$/.test(f)).sort()) {
    const file = folder + '/' + name
    const text = readFileSync(join(repo.path, file), 'utf8')
    const exported = text.match(/export\s*\{([^}]*)\}/)?.[1].split(',').map(s => s.trim()).filter(s => /^[A-Z]/.test(s)) ?? [...text.matchAll(/export\s+(?:function|const)\s+([A-Z]\w*)/g)].map(m => m[1])
    const keysOf = (group: string) => { const m = new RegExp(group + ':\\s*\\{([\\s\\S]*?)\\n\\s{6}\\}').exec(text); return m ? [...m[1].matchAll(/^\s{8}["']?([\w-]+)["']?\s*:/gm)].length : 0 }
    const variants = keysOf('variant'), sizes = keysOf('size')
    // A file name is the repo's text, not a pattern: escaped before it joins one
    const base = name.replace(/\.[jt]sx$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const importedIn = files.filter(f => f.path !== file && new RegExp(`from\\s+["'][^"']*(?:ui|components)/${base}["']`).test(f.text)).length
    out.push({ name: pascal(name), file, parts: Math.max(1, exported.length), ...(variants ? { variants } : {}), ...(sizes ? { sizes } : {}), importedIn })
  }
  return out
}

export function standardOf(repo: Repo): StandardRead {
  const files = sources(repo)
  const css = files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n')
  const folder = uiFolderOf(repo)
  return { ...readStandard(files, themeCssOf(repo), css, fontsOf(files)), components: componentsOf(repo, files), ...(folder ? { componentsFrom: folder } : {}) }
}

/** The stylesheet a new token's lines go in: components.json's tailwind.css, or the one with @theme inline, or the one with :root */
export function stylesheetOf(repo: Repo, files: { path: string; text: string }[]) {
  let named: string | undefined
  try { named = (JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { tailwind?: { css?: string } }).tailwind?.css } catch { /* no components.json */ }
  const css = files.filter(f => f.path.endsWith('.css'))
  return css.find(f => f.path === named) ?? css.find(f => /@theme\s+inline/.test(f.text)) ?? css.find(f => /:root\s*\{/.test(f.text))
}

/** "Make tokens from them" (sc-std-change): the agent's role names as one change, or that change revised (same id) */
export function makeColorTokens(repo: Repo, input: { names: { value: string; name: string }[]; questions: ColorQuestion[]; id?: string; keep?: string[]; title?: string; why?: string }, author: string, calls?: string[]) {
  const files = sources(repo)
  const read = standardOf(repo)
  const colors = read.parts.find(p => p.part === 'Color')!.groups.flatMap(g => g.values)
  const stylesheet = stylesheetOf(repo, files)
  if (!stylesheet) throw new Error('The app has no stylesheet with :root to add tokens to.')
  const { system, revision } = readSystem(repo)
  const { draft, origin } = colorRolesDraft(input, colors, files, stylesheet, system.modes ?? [], name => !!system.tokens[name])
  const kept = [...new Set(input.keep ?? [])]
  // An outside agent's draft keeps the calls it made, as every agent draft does (sc-agent-draft)
  const full = { ...origin, ...(kept.length ? { kept } : {}), ...(calls ? { agent: author, calls } : {}) }
  if (input.id) {
    const was = proposalsOf(repo).find(p => p.id === input.id)
    if (!was || was.origin?.kind !== 'color-roles') throw new Error('That isn’t a colors change waiting for review.')
    // Only the agent that drafted it revises it, as revise_change (security review of c944c4a)
    if (was.status !== 'pending' || was.author !== author) throw new Error('Only the agent that drafted this change can revise it, while it waits for review.')
    return reviseProposal(repo, input.id, draft, full)
  }
  return draftProposal(repo, draft, author, revision, full)
}
