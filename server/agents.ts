// Outside agents (Claude Code, Claude Desktop, Codex, Grok Build, OpenCode) that work in a project through Declar's MCP server (design flow "Outside agents").
// Connect writes the agent's own config; the config calls the `declar` command, which Declar installs once as a small script.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, relative, sep } from 'node:path'
import { inside, launch, replaceFile, which, windows } from './platform.ts'
import { fileURLToPath } from 'node:url'
import { dataPath, draftProposal, getRepo, projects, readData, readSystem, saveVersion, workspace, writeData } from './store.ts'
import { useItIn, type Repo } from '../shared/workspace.ts'

// Cursor became Grok Build on 30 Nov 2026 (D062): Grok Build stands where Cursor stood
// 4.10 (16 Dec 16:23): every app that runs a local MCP server; Claude Desktop under Claude Code, OpenCode after Grok Build
export type AgentId = 'claude-code' | 'claude-desktop' | 'codex' | 'grok' | 'opencode'
export const agentNames: Record<AgentId, string> = { 'claude-code': 'Claude Code', 'claude-desktop': 'Claude Desktop', codex: 'Codex', grok: 'Grok Build', opencode: 'OpenCode' }
export const agentIds = Object.keys(agentNames) as AgentId[]
const serverName = 'declar'
// Source runs server/cli.ts; the published package runs the bundled dist-cli/cli.js
const cliPath = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './cli.ts' : './cli.js', import.meta.url))

/** Which agent an MCP client is, from the name it announces (claude-code, claude-ai for Claude Desktop, codex-mcp-client, grok, opencode). */
export function agentOf(client?: string): AgentId | undefined {
  const name = (client || '').toLowerCase()
  return name.includes('grok') ? 'grok' : name.includes('opencode') ? 'opencode' : name === 'claude-ai' || name.includes('desktop') ? 'claude-desktop'
    : name.includes('claude') ? 'claude-code' : name.includes('codex') ? 'codex' : undefined
}

// ---------- What each agent has called, kept per computer in Declar's data folder
type Calls = { since: string; last: string; tool: string; count: number; recent: string[] }
const callsFile = () => join(dataPath, 'agents.json')
function readCalls(): Record<string, Partial<Record<AgentId, Calls>>> {
  try { return JSON.parse(readFileSync(callsFile(), 'utf8')) } catch { return {} }
}
function writeCalls(all: ReturnType<typeof readCalls>) {
  mkdirSync(dataPath, { recursive: true })
  const temp = callsFile() + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(all, null, 2) + '\n')
  replaceFile(temp, callsFile())
}
export function recordCall(repoPath: string, agent: AgentId, tool: string) {
  const all = readCalls()
  const now = new Date().toISOString()
  const mine = all[repoPath] ??= {}
  const before = mine[agent]
  mine[agent] = { since: before?.since ?? now, last: now, tool, count: (before?.count ?? 0) + 1, recent: [...(before?.recent ?? []), now].slice(-50) }
  writeCalls(all)
}
function forgetCalls(repoPath: string, agent: AgentId) {
  const all = readCalls()
  if (all[repoPath]?.[agent]) { delete all[repoPath][agent]; writeCalls(all) }
}

// ---------- The declar command: ~/.local/bin/declar runs server/cli.ts with this Node's absolute path
const binDir = () => join(homedir(), '.local', 'bin')
export const commandPath = () => join(binDir(), windows ? 'declar.cmd' : 'declar')
export function commandScript(platform: string = process.platform) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  const flags = major === 22 && minor < 18 && cliPath.endsWith('.ts') ? ' --experimental-strip-types' : ''
  // Run from npx (`npx declarapp`), the code lives in npm's cache, which npm may clear: then the same version runs through npx
  const version = (JSON.parse(readFileSync(join(dirname(cliPath), '..', 'package.json'), 'utf8')) as { version: string }).version
  const fromNpx = cliPath.includes(sep + '_npx' + sep)
  if (platform === 'win32') {
    // In a .cmd file a % in a path is written twice
    const path = (text: string) => '"' + text.replace(/%/g, '%%') + '"'
    // Folders can have names in any language: 65001 is UTF-8
    return ['@echo off', 'chcp 65001 >nul', 'rem Installed by Declar: runs it with the Node that started it',
      ...(fromNpx ? [`if not exist ${path(cliPath)} (`, `  npx -y declarapp@${version} %*`, '  exit /b', ')'] : []), `${path(process.execPath)}${flags} ${path(cliPath)} %*`, ''].join('\r\n')
  }
  const fallback = fromNpx ? `if [ ! -f "${cliPath}" ]; then exec npx -y declarapp@${version} "$@"; fi\n` : ''
  return `#!/bin/sh\n# Installed by Declar: runs it with the Node that started it\n${fallback}exec "${process.execPath}"${flags} "${cliPath}" "$@"\n`
}
export function commandState() {
  const path = commandPath()
  let current = false
  try { current = readFileSync(path, 'utf8') === commandScript() } catch { /* not installed */ }
  const onPath = (process.env.PATH || '').split(delimiter).includes(binDir())
  return { installed: current, exists: existsSync(path), path, dir: binDir(), onPath }
}
export function installCommand() {
  mkdirSync(binDir(), { recursive: true })
  writeFileSync(commandPath(), commandScript())
  chmodSync(commandPath(), 0o755)
  return commandState()
}

// ---------- Each agent's config, written the way its own tool writes it
// A pasted command's argument, quoted for the terminal it is pasted in
const shell = (text: string) => (windows ? /^[\w@%+=:,.\/\\-]+$/ : /^[\w@%+=:,.\/-]+$/).test(text) ? text : windows ? '"' + text + '"' : "'" + text.replace(/'/g, "'\\''") + "'"
const have = (tool: string) => !!which(tool)
/** What an agent runs to start Declar's tools: the script's full path. A bare `declar` is found only where ~/.local/bin is on PATH,
 *  which a new Mac's isn't, and Claude Code and Codex then start without Declar and say nothing. On Windows a program can't start
 *  a .cmd by its name, so it is cmd's to run (with call, or cmd drops the quotes around a path with a space). */
export const declarCommand = (platform: string = process.platform, path = commandPath()) => platform === 'win32' ? ['cmd', '/c', 'call', path] : [path]
const declar = declarCommand()
const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')
// A path for a command someone pastes: ~/… when it needs no quoting, so it reads as the design draws it; quoted in full otherwise
const homeArg = (path: string) => { const short = tilde(path); return short.startsWith('~/') && /^[\w@%+=:,./-]+$/.test(short.slice(1)) ? short : shell(path) }
const tilde = (path: string) => inside(path, homedir()) ? '~' + path.slice(homedir().length) : path
// The same command as a person pastes it: ~/.local/bin/declar, which their shell opens up
const typed = windows ? declar.map(part => shell(part)).join(' ') : homeArg(commandPath())

type Parsed = { mcpServers?: Record<string, unknown> } & Record<string, unknown>
function readJson(path: string): Parsed | undefined {
  if (!existsSync(path)) return undefined
  try { const value = JSON.parse(readFileSync(path, 'utf8')); if (value && typeof value === 'object' && !Array.isArray(value)) return value } catch { /* below */ }
  throw new Error(tilde(path) + ' isn’t valid JSON, so Declar won’t change it. Fix or remove the file, then try again.')
}
const claudeEntry = { type: 'stdio', command: declar[0], args: [...declar.slice(1), 'mcp', '--repo', '.'], env: {} }
// Two-space JSON with short lists of values on one line, as the design draws the file
const pretty = (value: unknown) => JSON.stringify(value, null, 2).replace(/\[\s+((?:"(?:[^"\\]|\\.)*"|[-\w.]+)(?:,\s+(?:"(?:[^"\\]|\\.)*"|[-\w.]+))*)\s+\]/g, (_all, list: string) => '[' + list.replace(/,\s+/g, ', ') + ']') + '\n'
const jsonWith = (existing: Parsed | undefined, entry: unknown) => pretty({ ...existing, mcpServers: { ...existing?.mcpServers, [serverName]: entry } })
/** The text of a JSON file with one member of its `mcpServers` object (or the object at `path`, as OpenCode's mcp.servers) cut
 *  out, and nothing else touched (byte for byte): the member, and the comma and space that separated it. Comments (JSONC) are
 *  skipped as space. Undefined when the file has no such member. */
export function withoutMember(text: string, name: string, path: string[] = ['mcpServers']) {
  // Scans one JSON value from i; returns where it ends. Strings are skipped whole, so braces inside them don't count.
  const skipString = (i: number) => { for (i++; i < text.length; i++) { if (text[i] === '\\') i++; else if (text[i] === '"') return i + 1 } return i }
  const skipValue = (i: number): number => {
    if (text[i] === '"') return skipString(i)
    if (text[i] !== '{' && text[i] !== '[') { while (i < text.length && !/[,}\]\s]/.test(text[i])) i++; return i }
    let depth = 0
    for (; i < text.length; i++) {
      if (text[i] === '"') { i = skipString(i) - 1; continue }
      if (text[i] === '{' || text[i] === '[') depth++
      else if ((text[i] === '}' || text[i] === ']') && --depth === 0) return i + 1
    }
    return i
  }
  const ws = (i: number) => {
    for (;;) {
      while (/\s/.test(text[i] ?? '')) i++
      if (text.startsWith('//', i)) { while (i < text.length && text[i] !== '\n') i++ }
      else if (text.startsWith('/*', i)) { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2 }
      else return i
    }
  }
  // Members of the object that opens at `open`: [key, start of key, end of value]
  const members = (open: number) => {
    const out: [string, number, number][] = []
    let i = ws(open + 1)
    while (text[i] === '"') {
      const keyEnd = skipString(i), key = JSON.parse(text.slice(i, keyEnd)) as string
      const valueStart = ws(ws(keyEnd) + 1), valueEnd = skipValue(valueStart)
      out.push([key, i, valueEnd])
      i = ws(valueEnd); if (text[i] === ',') i = ws(i + 1)
    }
    return out
  }
  let open = ws(0)
  if (text[open] !== '{') return undefined
  for (const step of path) {
    const member = members(open).find(([key]) => key === step)
    if (!member) return undefined
    open = ws(ws(skipString(member[1])) + 1)
    if (text[open] !== '{') return undefined
  }
  const list = members(open), at = list.findIndex(([key]) => key === name)
  if (at < 0) return undefined
  const [, start, end] = list[at]
  // Cut from the end of the member before to this one's end (a comma that led into it goes too), or, for the first, up to the next
  if (at > 0) return text.slice(0, list[at - 1][2]) + text.slice(end)
  if (list.length > 1) return text.slice(0, start) + text.slice(list[1][1])
  return text.slice(0, open + 1) + text.slice(ws(end))
}
/** The table of [mcp_servers.declar] in a config.toml, if there is one: its text and the repo it points at. */
function codexTable(text: string) {
  const start = text.search(/^\[mcp_servers\.declar\]\s*$/m)
  if (start < 0) return undefined
  const rest = text.slice(start)
  // The table runs to the next header that isn't one of its own subtables ([mcp_servers.declar.env])
  const end = rest.slice(1).search(/^\[(?!mcp_servers\.declar\.)/m)
  const table = end < 0 ? rest : rest.slice(0, end + 1)
  // args may span lines (grok writes one value a line)
  const repo = table.match(/^args\s*=\s*\[[^\]]*"--repo"\s*,\s*"((?:[^"\\]|\\.)*)"/m)?.[1]
  return { start, length: table.length, repo: repo === undefined ? undefined : JSON.parse('"' + repo + '"') as string }
}

/** Declar's tools that only read (card 17 Dec 11:52, "Auto-approve read-only"): Codex asks before every MCP call, so
 *  Connect approves these in its config; proposing a change still asks, and still waits for review in Declar. */
export const readOnlyTools = ['search_system', 'read_code_only', 'read_entry', 'export_system', 'measure_contrast', 'read_source', 'read_styles', 'list_changes', 'run_check', 'read_hand_written', 'read_repeated_parts']
const approvalHeader = (tool: string) => '[mcp_servers.declar.tools.' + tool + ']'
/** Codex's config with an approval table for each read-only tool, added after Declar's own entry; tables already there stay */
export function withReadOnlyApproved(text: string) {
  const missing = readOnlyTools.filter(tool => !text.includes(approvalHeader(tool)))
  if (!missing.length || !codexTable(text)) return text
  const table = codexTable(text)!, at = table.start + table.length
  const block = missing.map(tool => approvalHeader(tool) + '\napproval_mode = "approve"\n').join('\n')
  const before = text.slice(0, at)
  return before + (before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n') + block + (text.slice(at) ? '\n' + text.slice(at) : '')
}
/** Every [mcp_servers.declar…] table cut out (Disconnect): its tool approvals go with the entry, every other line stays */
export function withoutDeclarTables(text: string) {
  const header = /^\s*\[\[?\s*([A-Za-z0-9_.\-"]+)\s*\]\]?\s*(#.*)?$/
  let dropping = false
  const kept = text.split('\n').filter(line => {
    const match = line.match(header)
    if (match) dropping = /^mcp_servers\.declar(\.|$)/.test(match[1])
    return !dropping
  })
  return kept.join('\n').replace(/\n{3,}/g, '\n\n')
}
function approveReadOnly(file: string) {
  let text: string
  try { text = readFileSync(file, 'utf8') } catch { return }
  const next = withReadOnlyApproved(text)
  if (next !== text) write(file, next)
}

type Step = { kind: 'install'; file: string; text: string } | { kind: 'write'; file: string; text: string } | { kind: 'run'; command: string; file: string }
export type AgentStatus = {
  id: AgentId; name: string; installed: boolean; configured: boolean; state: 'off' | 'waiting' | 'connected'
  how: string; manual: string; steps: Step[]; other?: string; error?: string
  /** The hand setup when it isn't a command (Claude Desktop: the JSON for its config file) */ lang?: 'json'; label?: string
  last?: { at: string; tool: string }; since?: string; recent: number
}
// Agents read AGENTS.md; Declar offers one line that points them to it, as a change you review (never written directly).
// 'offer': AGENTS.md exists and doesn't mention Declar; 'drafted': that change is waiting; 'has': it already does; 'none': no AGENTS.md.
export type AgentsMd = { state: 'none' | 'offer' | 'drafted' | 'has'; proposal?: string }
export type AgentsStatus = { repo: string; command: ReturnType<typeof commandState>; agents: AgentStatus[]; tools: string[]; agentsMd: AgentsMd; apps: ConnectedApp[]
  app?: { path: string; name: string; shown: string; ownSystem: boolean } }
const agentsLine = 'Use Declar’s MCP server (the declar command) to look up design tokens, components and guidelines before changing UI, and propose changes through it instead of editing .declar/system.json.'
function agentsFile(repo: Repo) {
  let text: string
  try { text = readFileSync(join(repo.path, 'AGENTS.md'), 'utf8') } catch { return undefined }
  return text
}
function agentsMd(repo: Repo): AgentsMd {
  const text = agentsFile(repo)
  if (text === undefined) return { state: 'none' }
  let waiting: string | undefined
  try { waiting = workspace(repo).proposals.find(item => item.status === 'pending' && item.changes.some(change => change.kind === 'code' && change.id === 'AGENTS.md'))?.id } catch { /* an unreadable system file shows on its own */ }
  if (waiting) return { state: 'drafted', proposal: waiting }
  return { state: /declar/i.test(text) ? 'has' : 'offer' }
}
export function draftAgentsLine(repo: Repo) {
  const current = agentsMd(repo)
  if (current.state === 'drafted') return { id: current.proposal! }
  if (current.state !== 'offer') throw new Error(current.state === 'none' ? 'This repo has no AGENTS.md, and Declar only edits one that exists.' : 'AGENTS.md already mentions Declar.')
  const lines = agentsFile(repo)!.split(/\r?\n/)
  // The line goes where the file ends: onto its empty last line when it ends with a newline (so the table shows one added line)
  const last = lines.length - 1
  const lastText = lines.slice(0, last).reverse().find(line => line.trim()) ?? ''
  const bullet = lastText.startsWith('- ') ? '- ' : ''
  const edit = lines[last] === '' ? { line: last + 1, before: '', after: bullet + agentsLine + '\n' } : { line: last + 1, before: lines[last], after: lines[last] + '\n' + bullet + agentsLine }
  const proposal = draftProposal(repo, { title: 'Tell agents about Declar', rationale: 'Agents read AGENTS.md first. One line points them to the design system through Declar, so they look tokens up instead of guessing and send changes for review.',
    changes: [{ kind: 'code', id: 'AGENTS.md', value: { edits: [edit] } }] }, 'Declar')
  return { id: proposal.id }
}

// With an app (Start blank, D056) the agent's settings go in the app's folder and point at the system's folder; without one they
// go in the system's own repo, as before.
const pointsAt = (entry: unknown, path: string) => Array.isArray((entry as { args?: unknown })?.args) && ((entry as { args: unknown[] }).args).includes(path)
// D106: with no app, Connect sets Declar up once per agent, for every project on this Mac, in the agent's own user settings;
// Declar writes nothing into repos. The entry has no --repo, so it serves the system of the folder the agent works in (servedFrom).
// Claude Desktop (16 Dec 16:35, modelcontextprotocol.io/docs/develop/connect-local-servers): mcpServers in its own config file,
// with the declar script's absolute path, because the Dock app has no shell PATH. It reads the file only at launch.
// The file's place on each system is the one that page gives
export const desktopConfig = (platform: string = process.platform) => join(...(platform === 'darwin' ? [homedir(), 'Library', 'Application Support']
  : platform === 'win32' ? [process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')] : [process.env.XDG_CONFIG_HOME || join(homedir(), '.config')]), 'Claude', 'claude_desktop_config.json')
const desktopInstalled = () => [...(process.platform === 'darwin' ? ['/Applications/Claude.app', join(homedir(), 'Applications', 'Claude.app')] : []), dirname(desktopConfig())].some(path => existsSync(path))
const desktopEntry = () => windows ? { command: declar[0], args: [...declar.slice(1), 'mcp'] } : { command: commandPath(), args: ['mcp'] }
// OpenCode (opencode.ai/docs/config, /docs/mcp-servers): every project's settings are ~/.config/opencode/opencode.json(c), its
// servers under mcp.servers; `opencode mcp add <name> --global -- <command>` adds a local one there. It has no remove command:
// "delete its entry from the configuration", so Disconnect cuts Declar's entry out of the file.
export const opencodeConfig = () => { const dir = join(homedir(), '.config', 'opencode'); return existsSync(join(dir, 'opencode.jsonc')) ? join(dir, 'opencode.jsonc') : join(dir, 'opencode.json') }
/** JSONC as JSON: comments and trailing commas dropped, strings kept whole */
const jsonc = (text: string) => JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith('"') ? m : '').replace(/,(\s*[}\]])/g, '$1'))
function opencodePath(): string[] | undefined {
  const file = opencodeConfig()
  if (!existsSync(file)) return undefined
  let value: { mcp?: { servers?: Record<string, unknown> } & Record<string, unknown> }
  try { value = jsonc(readFileSync(file, 'utf8')) } catch { throw new Error(tilde(file) + ' isn’t valid JSON, so Declar won’t change it. Fix or remove the file, then try again.') }
  // V2 keeps servers under mcp.servers; older settings had them right under mcp
  return value?.mcp?.servers?.[serverName] ? ['mcp', 'servers'] : (value?.mcp?.[serverName] as { type?: string })?.type ? ['mcp'] : undefined
}
function globalSpec(id: AgentId) {
  const how = 'Adds Declar to ' + agentNames[id] + ', for every project'
  if (id === 'claude-desktop') {
    const file = desktopConfig()
    const configured = !!readJson(file)?.mcpServers?.[serverName]
    return { file, shown: tilde(file), installed: desktopInstalled(), configured, other: undefined as string | undefined,
      // Waiting: it reads the file only at launch (sc-connect-claude-desktop)
      how: configured ? 'Quit and reopen Claude Desktop, then ask it about your system' : 'Adds Declar to Claude Desktop, for every chat',
      manual: pretty({ mcpServers: { [serverName]: desktopEntry() } }), lang: 'json' as const, label: 'Or add this to ' + tilde(file),
      step: { kind: 'write', file: tilde(file), text: pretty({ mcpServers: { [serverName]: desktopEntry() } }) } as Step }
  }
  if (id === 'opencode') {
    const command = 'opencode mcp add declar --global \\\n  -- ' + typed + ' mcp'
    return { file: opencodeConfig(), shown: tilde(opencodeConfig()), installed: have('opencode'), configured: !!opencodePath(), other: undefined as string | undefined, how, manual: command,
      step: { kind: 'run', command: 'opencode mcp add declar --global -- ' + typed + ' mcp', file: tilde(opencodeConfig()) } as Step }
  }
  if (id === 'claude-code') {
    const file = join(homedir(), '.claude.json')
    let configured = false
    try { configured = !!readJson(file)?.mcpServers?.[serverName] } catch { /* an unreadable file shows as not set up */ }
    const command = 'claude mcp add declar --scope user \\\n  -- ' + typed + ' mcp'
    return { file, shown: '~/.claude.json', installed: have('claude'), configured, other: undefined as string | undefined, how, manual: command,
      step: { kind: 'run', command: 'claude mcp add declar --scope user -- ' + typed + ' mcp', file: '~/.claude.json' } as Step }
  }
  if (id === 'grok') {
    const file = join(homedir(), '.grok', 'config.toml')
    let text = ''
    try { text = readFileSync(file, 'utf8') } catch { /* none yet */ }
    const command = 'grok mcp add declar \\\n  -- ' + typed + ' mcp'
    return { file, shown: '~/.grok/config.toml', installed: have('grok'), configured: !!codexTable(text), other: undefined as string | undefined, how, manual: command,
      step: { kind: 'run', command: 'grok mcp add declar -- ' + typed + ' mcp', file: '~/.grok/config.toml' } as Step }
  }
  const file = join(codexHome(), 'config.toml')
  let text = ''
  try { text = readFileSync(file, 'utf8') } catch { /* none yet */ }
  const table = codexTable(text)
  const command = 'codex mcp add declar \\\n  -- ' + typed + ' mcp'
  return { file, shown: '~/.codex/config.toml', installed: have('codex'), configured: !!table && table.repo === undefined,
    other: table && table.repo !== undefined ? 'Set up for ' + tilde(table.repo) + ' only. Set it up again so it reads the folder Codex works in.' : undefined,
    how, manual: command, step: { kind: 'run', command: 'codex mcp add declar -- ' + typed + ' mcp', file: '~/.codex/config.toml' } as Step }
}
function specOf(repo: Repo | undefined, id: AgentId, app?: string) {
  if (!app || !repo || id === 'claude-desktop' || id === 'opencode') return globalSpec(id)
  const dir = app ?? repo.path, where = app ? basename(app) : 'the repo'
  const grokFile = join(dir, '.grok', 'config.toml'), claudeFile = join(dir, '.mcp.json'), codexFile = join(codexHome(), 'config.toml')
  const claudeMine = app ? { ...claudeEntry, args: [...declar.slice(1), 'mcp', '--repo', repo.path] } : claudeEntry
  const isMine = (entry: unknown) => !!entry && (!app || pointsAt(entry, repo.path))
  const target = app ? homeArg(repo.path) : '.'
  if (id === 'grok') {
    // docs.grok.com/build/features/mcp-servers: --scope project writes .grok/config.toml in the folder it runs in
    let text = ''
    try { text = readFileSync(grokFile, 'utf8') } catch { /* none yet */ }
    const table = codexTable(text)
    const command = 'grok mcp add declar --scope project \\\n  -- ' + typed + ' mcp --repo ' + target
    return { file: grokFile, shown: '.grok/config.toml', installed: have('grok'), configured: !!table && (!app || table.repo === repo.path), other: undefined as string | undefined,
      how: 'Adds .grok/config.toml to ' + where, manual: command, step: { kind: 'run', command: command.replace(' \\\n ', ''), file: '.grok/config.toml' } as Step }
  }
  if (id === 'claude-code') {
    const existing = readJson(claudeFile)
    const command = 'claude mcp add declar --scope project \\\n  -- ' + typed + ' mcp --repo ' + target
    return { file: claudeFile, shown: '.mcp.json', installed: have('claude'), configured: isMine(existing?.mcpServers?.[serverName]), other: undefined,
      how: 'Adds .mcp.json to ' + where, manual: command,
      step: have('claude') ? { kind: 'run', command: command.replace(' \\\n ', ''), file: '.mcp.json' } as Step : { kind: 'write', file: '.mcp.json', text: jsonWith(existing, claudeMine) } as Step }
  }
  let text = ''
  try { text = readFileSync(codexFile, 'utf8') } catch { /* none yet */ }
  const table = codexTable(text)
  // Codex has only a global config (D083): one entry with no --repo, which serves the system of whatever folder Codex works in
  // (servedFrom below), so the same entry reads each project, and an app that pins a version reads that version
  const command = 'codex mcp add declar \\\n  -- ' + typed + ' mcp'
  return { file: codexFile, shown: '~/.codex/config.toml', installed: have('codex'), configured: !!table && table.repo === undefined,
    other: table && table.repo !== undefined ? 'Set up for ' + tilde(table.repo) + ' only. Set it up again so it reads the folder Codex works in.' : undefined,
    how: 'Adds Declar to ~/.codex/config.toml', manual: command, step: { kind: 'run', command: 'codex mcp add declar -- ' + typed + ' mcp', file: '~/.codex/config.toml' } as Step }
}

/** Whether any outside agent is set up on this computer */
export const anyOutside = () => agentIds.some(id => { try { return specOf(undefined, id).configured } catch { return false } })
/** D136 (sc-clean-report-connect), decided overnight 22 Dec: after the first import, the reply's last step sets Declar up in the agent
 *  the person already codes with. Never again once any outside agent is set up */
export function useItStep(provider: string) {
  const name = ({ claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', grok: 'Grok Build' } as Record<string, string>)[provider]
  return name && !anyOutside() ? [useItIn(name)] : []
}
export function agentsStatus(repo: Repo | undefined, toolNames: string[], app?: string): AgentsStatus {
  const command = commandState()
  // Global (D106): an agent's last call in any project on this Mac; Connect an app: this system's own calls
  const all = readCalls()
  const mine: Partial<Record<AgentId, Calls>> = repo && app ? all[repo.path] ?? {} : Object.fromEntries(agentIds.flatMap(id => {
    const calls = Object.values(all).map(item => item[id]).filter((c): c is Calls => !!c).sort((a, b) => b.last.localeCompare(a.last))
    return calls.length ? [[id, { ...calls[0], recent: calls.flatMap(c => c.recent) }]] : []
  }))
  const now = Date.now()
  const agents = agentIds.map((id): AgentStatus => {
    let spec: ReturnType<typeof specOf>
    try { spec = specOf(repo, id, app) } catch (error) {
      return { id, name: agentNames[id], installed: true, configured: false, state: 'off', how: '', manual: '', steps: [], error: (error as Error).message, recent: 0 }
    }
    const calls = mine[id]
    const state = spec.configured && calls ? 'connected' : spec.configured ? 'waiting' : 'off'
    const install: Step[] = command.installed ? [] : [{ kind: 'install', file: tilde(command.path), text: commandScript() }]
    const hand = spec as { lang?: 'json'; label?: string }
    return { id, name: agentNames[id], installed: spec.installed, configured: spec.configured, state,
      // Waiting: an agent reads its settings when a chat starts, so an open one never calls Declar (sc-connect-claude-code)
      how: !app && state === 'waiting' && id !== 'claude-desktop' ? 'Start a new chat in ' + agentNames[id] + ', then ask it about your system' : spec.how,
      manual: windows ? spec.manual.replace(' \\\n ', '') : spec.manual, other: spec.other,
      ...(hand.lang ? { lang: hand.lang, label: hand.label } : {}),
      steps: [...install, spec.step], ...(calls ? { last: { at: calls.last, tool: calls.tool }, since: calls.since } : {}),
      recent: (calls?.recent ?? []).filter(at => now - Date.parse(at) < 120_000).length }
  })
  if (!repo) return { repo: '', command, agents, tools: toolNames, agentsMd: { state: 'none' }, apps: [] }
  return { repo: repo.id, command, agents, tools: toolNames, agentsMd: agentsMd(repo), apps: connectedApps(repo),
    ...(app ? { app: { path: app, name: basename(app), shown: tilde(app), ownSystem: existsSync(join(app, '.declar', 'system.json')) } } : {}) }
}

// ---------- Connected apps (sc-connect-app-cases): the apps whose agents read this system, kept in Declar's data for it
// Keep it separate links an app with no agent (16 Dec 16:25: agents are global since D106); older links name the agent that connected
type AppLink = { path: string; agent?: AgentId; since: string }
// pinned: the version the app's .declar/link.json names (D080); its agent reads only that version
export type ConnectedApp = AppLink & { name: string; shown: string; found: boolean; pinned?: number; last?: { at: string; tool: string } }

// ---------- The pin (D080): .declar/link.json in the app, beside its agent's settings, names the system and the version it reads
export const linkFile = '.declar/link.json'
export type AppPin = { system: string; version: number }
const expand = (path: string) => /^~[\\/]/.test(path) ? join(homedir(), path.slice(2)) : path
export function pinOf(app: string, systemPath?: string): AppPin | undefined {
  const pin = readJson(join(app, linkFile)) as AppPin | undefined
  if (!pin || typeof pin.version !== 'number' || typeof pin.system !== 'string') return undefined
  return !systemPath || expand(pin.system) === systemPath ? pin : undefined
}
const manifests = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'composer.json', 'Gemfile']
/** A folder Git must never start in: the home folder or one above it, a folder that keeps projects (Desktop, Projects and the
 *  like), one that holds another project, or one inside another project. When it can't be read, it counts as shared */
export function sharedFolder(folder: string, home = realpathSync(homedir())) {
  if (folder === home || inside(home, folder) || dirname(folder) === folder || (dirname(folder) === home && keepers.has(basename(folder).toLowerCase()))) return true
  const holds = (at: string, names: string[]) => names.some(name => existsSync(join(at, name)))
  try {
    const own = holds(folder, manifests)
    if (readdirSync(folder, { withFileTypes: true }).some(item => item.isDirectory() && item.name !== 'node_modules' && holds(join(folder, item.name), own ? ['.git'] : ['.git', ...manifests]))) return true
  } catch { return true }
  for (let at = dirname(folder); at !== home && dirname(at) !== at; at = dirname(at)) if (holds(at, manifests)) return true
  return false
}
const keepers = new Set(['desktop', 'documents', 'downloads', 'projects', 'developer', 'code', 'repos', 'sites', 'src', 'dev', 'work', 'github', 'library'])
/** What `declar mcp` with no --repo serves (D083): the system of the folder the agent works in, found from that folder up to its
 *  repo's root. A folder whose .declar/link.json pins a system reads that system at the pinned version (D080). A repo with no
 *  system yet is served too, so the agent can draft its first one (D155, server/tools.ts). Otherwise the reason, in words that
 *  name the folder. */
export type NotServed = { reason: string; /** The folder has no Git; may Git start in it? */ noGit?: 'own' | 'shared' }
export function servedFrom(folder: string): { repo: Repo; pin?: number } | NotServed {
  let root: Repo
  // A folder with a .git that Git can't read isn't one to start Git in: that is said as before, with nothing offered
  try { root = getRepo(folder) } catch { return { reason: 'Declar has nothing to read in ' + tilde(folder) + ': it isn’t in a Git repo.', ...(existsSync(join(folder, '.git')) ? {} : { noGit: sharedFolder(folder) ? 'shared' as const : 'own' as const }) } }
  for (let at = folder; ; at = dirname(at)) {
    const pin = pinOf(at)
    if (pin) {
      try {
        const system = getRepo(expand(pin.system))
        // A link.json is a file in the repo, so anyone's clone can carry one: it counts only when that system connected this
        // folder itself (its apps.json, in Declar's own data, outside every repo)
        const mine = (path: string) => { try { return realpathSync(path) === realpathSync(at) } catch { return false } }
        if (!links(system).some(link => mine(link.path))) return { reason: tilde(at) + ' names the system in ' + pin.system + ', which hasn’t connected this folder. Connect it from that system in Declar.' }
        if (readSystem(system).initialized) return { repo: system, pin: pin.version }
      } catch { /* said below */ }
      return { reason: tilde(at) + ' reads the system in ' + pin.system + ', and Declar can’t find it there.' }
    }
    if (at === root.path || dirname(at) === at) break
  }
  return { repo: root }
}
export const pinText = (repo: Repo, version: number) => pretty({ system: tilde(repo.path), version })
function pin(repo: Repo, app: string) {
  if (pinOf(app, repo.path)) return
  const version = saveVersion(repo) ?? 1
  write(join(app, linkFile), pinText(repo, version))
}
function unpin(repo: Repo, app: string) {
  if (!pinOf(app, repo.path)) return
  rmSync(join(app, linkFile))
  try { rmdirSync(join(app, '.declar')) } catch { /* the folder holds more */ }
}
const links = (repo: Repo) => readData<AppLink[]>(repo, 'apps.json', [])
export function connectedApps(repo: Repo): ConnectedApp[] {
  const calls = readCalls()[repo.path] ?? {}
  // Each app once (sc-connect-app-cases), keyed by its path
  return links(repo).filter((link, i, all) => all.findIndex(other => other.path === link.path) === i).map(link => ({ ...link, name: basename(link.path), shown: tilde(link.path), found: existsSync(link.path), ...(existsSync(link.path) && pinOf(link.path, repo.path) ? { pinned: pinOf(link.path, repo.path)!.version } : {}),
    ...(link.agent && calls[link.agent] ? { last: { at: calls[link.agent]!.last, tool: calls[link.agent]!.tool } } : {}) }))
}
const link = (repo: Repo, path: string, agent: AgentId) => writeData(repo, 'apps.json', [...links(repo).filter(l => !(l.path === path && l.agent === agent)), { path, agent, since: new Date().toISOString() }])
const unlink = (repo: Repo, path: string, agent?: AgentId) => writeData(repo, 'apps.json', links(repo).filter(l => !(l.path === path && (!agent || l.agent === agent))))
/** Keep it separate (16 Dec 16:25): the app's .declar/link.json names this system at its version, and the system remembers
 *  the app. No agent is set up here; agents are global (D106). */
export function linkApp(repo: Repo, app: string) {
  writeData(repo, 'apps.json', [...links(repo).filter(l => l.path !== app), { path: app, since: new Date().toISOString() }])
  pin(repo, app)
  return pinOf(app, repo.path)!.version
}
/** Disconnect: removes the app's .declar/link.json and nothing else (sc-connect-app-cases) */
export function unlinkApp(repo: Repo, app: string) {
  const path = existsSync(app) ? realpathSync.native(app) : app
  if (existsSync(path)) unpin(repo, path)
  unlink(repo, path)
}
/** A connected app that moved: Find it points the link at the folder the person picks; Remove forgets it. */
export function moveApp(repo: Repo, from: string, to: string | undefined, toolNames: string[]) {
  const list = links(repo)
  if (to) writeData(repo, 'apps.json', list.map(l => l.path === from ? { ...l, path: to } : l)); else unlink(repo, from)
  return agentsStatus(repo, toolNames)
}

function run(command: string, args: string[], cwd: string) {
  const start = launch(command, args)
  const result = spawnSync(start.file, start.args, { ...start.options, cwd, encoding: 'utf8', timeout: 20_000 }) as SpawnSyncReturns<string>
  if (result.error) throw new Error(command + ' couldn’t run: ' + result.error.message)
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || command + ' failed.').trim().split('\n').slice(-2).join(' '))
}
const write = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }

export function connectAgent(repo: Repo | undefined, id: AgentId, toolNames: string[], app?: string) {
  if (app && !existsSync(app)) throw new Error('Declar can’t find ' + tilde(app) + '.')
  const spec = specOf(repo, id, app)
  const dir = app && repo ? app : homedir()
  if (!spec.installed) throw new Error(agentNames[id] + ' isn’t installed on this computer.')
  // A settings file Declar can't write fails before anything is written, in the words sc-connect-agent-cases draws
  const shown = !app || !repo ? spec.shown : spec.file.startsWith(dir + sep) ? relative(dir, spec.file) : tilde(spec.file)
  const fail = (why: string): never => { throw new Error('Couldn’t add Declar to ' + shown + ': ' + why + '.') }
  if (!existsSync(dir)) fail('the folder moved')
  if (existsSync(spec.file)) { try { accessSync(spec.file, constants.W_OK) } catch { fail('the file is read-only') } }
  try { connectSteps(repo, id, spec, dir, app) } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') fail('the file is read-only')
    if (code === 'ENOENT') fail('the folder moved')
    throw error
  }
  if (app && repo) { link(repo, app, id); pin(repo, app) }
  return agentsStatus(repo, toolNames, app)
}
function connectSteps(repo: Repo | undefined, id: AgentId, spec: ReturnType<typeof specOf>, dir: string, app?: string) {
  if (!commandState().installed) installCommand()
  // Global (D106): the agent's own command, in its user scope. The script's full path, as Claude Desktop's entry has: an agent opened from
  // the Dock, or a shell without ~/.local/bin in its PATH, can't find a bare `declar` and Declar's tools never start
  if (!app || !repo) {
    if (spec.configured) { if (id === 'codex') approveReadOnly(spec.file); return }
    if (id === 'claude-code') run('claude', ['mcp', 'add', serverName, '--scope', 'user', '--', ...declar, 'mcp'], dir)
    // Merged into its config: every other server and setting stays
    else if (id === 'claude-desktop') write(spec.file, jsonWith(readJson(spec.file), desktopEntry()))
    else if (id === 'opencode') run('opencode', ['mcp', 'add', serverName, '--global', '--', ...declar, 'mcp'], dir)
    else if (id === 'grok') run('grok', ['mcp', 'add', serverName, '--', ...declar, 'mcp'], dir)
    else { if (spec.other) { try { run('codex', ['mcp', 'remove', serverName], dir) } catch { /* add replaces it */ } } run('codex', ['mcp', 'add', serverName, '--', ...declar, 'mcp'], dir); approveReadOnly(spec.file) }
    return
  }
  if (id === 'grok') {
    if (!spec.configured) {
      if (app && existsSync(spec.file) && codexTable(readFileSync(spec.file, 'utf8'))) run('grok', ['mcp', 'remove', serverName, '--scope', 'project'], dir)
      run('grok', ['mcp', 'add', serverName, '--scope', 'project', '--', ...declar, 'mcp', '--repo', app ? repo.path : '.'], dir)
    }
  } else if (id === 'claude-code') {
    if (!spec.configured) {
      if (spec.step.kind === 'run') {
        // Another declar entry in the app (an older system) is replaced, as Connect says
        if (app && readJson(spec.file)?.mcpServers?.[serverName]) run('claude', ['mcp', 'remove', '--scope', 'project', serverName], dir)
        run('claude', ['mcp', 'add', '--scope', 'project', serverName, '--', ...declar, 'mcp', '--repo', app ? repo.path : '.'], dir)
      }
      else write(spec.file, (spec.step as { text: string }).text)
    }
  } else {
    if (spec.other) { try { run('codex', ['mcp', 'remove', serverName], repo.path) } catch { /* a stale entry; add replaces it */ } }
    if (!spec.configured) run('codex', ['mcp', 'add', serverName, '--', ...declar, 'mcp'], dir)
    approveReadOnly(spec.file)
  }
}

export function disconnectAgent(repo: Repo | undefined, id: AgentId, toolNames: string[], app?: string) {
  // Global (D106): Declar removes only its own entry from the agent's user settings; drafts already in Changes stay
  if (!app || !repo) {
    const spec = globalSpec(id)
    if (spec.configured) {
      if (id === 'claude-code') run('claude', ['mcp', 'remove', '--scope', 'user', serverName], homedir())
      // Only Declar's entry is cut out of the file; every other byte stays
      else if (id === 'claude-desktop') { const text = readFileSync(spec.file, 'utf8'); write(spec.file, withoutMember(text, serverName) ?? text) }
      else if (id === 'opencode') { const path = opencodePath(), text = readFileSync(spec.file, 'utf8'); if (path) write(spec.file, withoutMember(text, serverName, path) ?? text) }
      else if (id === 'grok') run('grok', ['mcp', 'remove', serverName], homedir())
      else run('codex', ['mcp', 'remove', serverName], homedir())
    }
    if (id === 'codex') { try { const text = readFileSync(spec.file, 'utf8'), next = withoutDeclarTables(text); if (next !== text) write(spec.file, next) } catch { /* no config */ } }
    const all = readCalls(); let changed = false
    for (const item of Object.values(all)) if (item[id]) { delete item[id]; changed = true }
    if (changed) writeCalls(all)
    return agentsStatus(undefined, toolNames)
  }
  if (app && !existsSync(app)) { unlink(repo, app, id); return agentsStatus(repo, toolNames) }
  const spec = specOf(repo, id, app)
  if (id === 'grok') {
    if (existsSync(spec.file) && codexTable(readFileSync(spec.file, 'utf8'))) {
      // Declar cuts out only its own table, so every other line of the file stays as it was, byte for byte
      const text = readFileSync(spec.file, 'utf8'), table = codexTable(text)!; write(spec.file, text.slice(0, table.start) + text.slice(table.start + table.length))
      // The file only held Declar: remove it (and its folder) rather than leave an empty config in the repo
      if (!readFileSync(spec.file, 'utf8').trim()) { rmSync(spec.file); try { rmdirSync(dirname(spec.file)) } catch { /* the folder holds more */ } }
    }
  } else if (id === 'codex') {
    if (spec.configured) {
      if (have('codex')) run('codex', ['mcp', 'remove', serverName], app ?? repo.path)
      else { const text = readFileSync(spec.file, 'utf8'), table = codexTable(text)!; write(spec.file, text.slice(0, table.start) + text.slice(table.start + table.length)) }
    }
    try { const text = readFileSync(spec.file, 'utf8'), next = withoutDeclarTables(text); if (next !== text) write(spec.file, next) } catch { /* no config */ }
  } else {
    const existing = readJson(spec.file)
    if (existing?.mcpServers?.[serverName]) {
      const { [serverName]: _gone, ...rest } = existing.mcpServers
      const { mcpServers: _servers, ...others } = existing
      // The file only held Declar: remove it rather than leave an empty config in the repo. Otherwise only Declar's entry
      // is cut out of the text, and every other entry stays byte for byte.
      if (!Object.keys(rest).length && !Object.keys(others).length) rmSync(spec.file)
      else write(spec.file, withoutMember(readFileSync(spec.file, 'utf8'), serverName) ?? pretty({ ...others, mcpServers: rest }))
    }
  }
  if (app) { unlink(repo, app, id); if (!links(repo).some(l => l.path === app)) unpin(repo, app) }
  // The system's calls stay while another app's same agent still reads it
  if (!links(repo).some(l => l.agent === id)) forgetCalls(repo.path, id)
  return agentsStatus(repo, toolNames, app)
}

/** Settings: every agent that works in any project Declar knows, with the projects it works in. */
export function agentsOverview(toolNames: string[]) {
  const rows = new Map<AgentId, { name: string; projects: { id: string; title: string; state: 'waiting' | 'connected'; last?: string }[] }>()
  for (const project of projects()) {
    let status: AgentsStatus
    try { status = agentsStatus(project, toolNames) } catch { continue }
    for (const agent of status.agents) {
      if (agent.state === 'off') continue
      const row = rows.get(agent.id) ?? { name: agent.name, projects: [] }
      row.projects.push({ id: project.id, title: project.title || project.name, state: agent.state, last: agent.last?.at })
      rows.set(agent.id, row)
    }
  }
  return agentIds.filter(id => rows.has(id)).map(id => ({ id, ...rows.get(id)! }))
}

/** Calls an agent made in the last two minutes, for the "agent at work" notice. */
export function agentsActivity(repo: Repo) {
  const mine = readCalls()[repo.path] ?? {}
  const now = Date.now()
  return agentIds.flatMap(id => {
    const calls = mine[id]
    const recent = (calls?.recent ?? []).filter(at => now - Date.parse(at) < 120_000).length
    return calls && recent ? [{ id, name: agentNames[id], recent, tool: calls.tool }] : []
  })
}
