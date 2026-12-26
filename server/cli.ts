#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { exportSystem } from '../shared/system.ts'
import { addAgentFolders, startAside } from './platform.ts'
import { closeData, getRepo, readSystem, systemFile } from './store.ts'

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    repo: { type: 'string' }, dev: { type: 'boolean' }, 'no-browser': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    port: { type: 'string' }, author: { type: 'string' }, revision: { type: 'string' }, guard: { type: 'string' }, main: { type: 'string' }, pending: { type: 'string' }, cleanup: { type: 'boolean' }, 'not-cleanup': { type: 'boolean' }
  } })
  const [action = 'open', format] = positionals
  // --help and --version, as every command-line tool answers them (beta sweep, 21 Dec: --help printed a parser error)
  if (values.version || action === 'version') {
    process.stdout.write((JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version + '\n')
  } else if (values.help || action === 'help') {
    process.stdout.write(['Usage: npx declarapp                        Open Declar for the Git repo in this folder',
      '       npx declarapp export <json|css|md>   Print the system as DTCG JSON, CSS variables or Markdown',
      '       npx declarapp mcp                    The agent tools (your agent starts this, not you)',
      '', 'Options: --port PORT (4370 unless given), --repo PATH, --no-browser, --version, --help', ''].join('\n'))
  } else {
    // Opening outside a Git repo still opens Declar, which says why on Home; the other commands need the repo
    const folder = values.repo || process.cwd()
    if (action === 'open' || action === 'mcp') closeData()
    let repo: ReturnType<typeof getRepo> | undefined
    try { repo = getRepo(folder) } catch (error) {
      // A Library system's read-only copy lives in Declar's data folder, not a Git repo: its agent's tools serve it as it is
      const library = action === 'mcp' && values.repo ? await import('./library.ts') : undefined
      const id = library && resolve(values.repo!).startsWith(library.libraryRoot + sep) ? resolve(values.repo!).slice(library.libraryRoot.length + 1) : undefined
      repo = id ? library!.libraryRepo(library!.libraryWorkspaceId(id)) : undefined
      if (!repo && action !== 'open' && !(action === 'mcp' && !values.repo)) throw error
    }
    if (action === 'mcp' && !values.repo) {
      // Codex's one global entry (D083): serve the system of the folder the agent works in, or say plainly that there is none
      const served = (await import('./agents.ts')).servedFrom(realpathSync(process.cwd()))
      const tools = await import('./tools.ts')
      if ('reason' in served) await tools.startMcpWithout(served.reason)
      else await tools.startMcp(served.repo, { author: values.author, base: values.revision, ...(served.pin ? { pin: served.pin } : {}) })
    } else if (action === 'mcp') {
      if (!repo) throw new Error('This folder isn’t a Git repo.')
      // Run for a kept-separate app (its agent starts it in the app's folder): only the version the app pins (D080)
      const pinned = values.repo ? (await import('./agents.ts')).pinOf(process.cwd(), repo.path)?.version : undefined
      await (await import('./tools.ts')).startMcp(repo, { author: values.author, base: values.revision, ...(pinned ? { pin: pinned } : {}), ...(values.guard ? { guard: values.guard } : {}), ...(values.main ? { main: values.main } : {}), ...(values.pending ? { pending: values.pending } : {}), ...(values.cleanup ? { cleanup: true } : {}), ...(values['not-cleanup'] ? { notCleanup: true } : {}) })
    } else if (action === 'export' && format && Object.hasOwn(exportSystem, format)) {
      if (!repo) throw new Error('This folder isn’t a Git repo.')
      const state = readSystem(repo)
      if (!state.initialized) throw new Error('Create a design system first.')
      process.stdout.write(exportSystem[format as keyof typeof exportSystem](state.system))
    } else if (action === 'open') {
      if (!values.dev && !existsSync(new URL('../dist-local/index.html', import.meta.url))) throw new Error('Run npm run build:local before opening Declar.')
      const port = Number(values.port ?? 4370)
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Enter a valid port.')
      addAgentFolders()
      const { url } = await (await import('./http.ts')).serve(repo, port, Boolean(values.dev), folder)
      // What it prints at start (beta kit, frame b-beta-kit, terminal.txt): version, the system it found, where it opened, how to stop
      const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
      const system = repo && existsSync(join(repo.path, systemFile)) ? systemFile : 'none yet'
      console.log(['Declar ' + version + ' · beta', 'System   ' + system, 'Open     ' + url, 'Stop     Ctrl+C'].join('\n'))
      // DECLAR_OPEN_LOG takes the page instead of a browser, as in gh.ts
      if (!values['no-browser'] && process.env.DECLAR_OPEN_LOG) appendFileSync(process.env.DECLAR_OPEN_LOG, url + '\n')
      else if (!values['no-browser']) {
        const browser = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open'
        startAside(browser, [url])
      }
    } else throw new Error('Unknown command. Run npx declarapp --help for the commands.')
  }
} catch (error) {
  // Plain words for the two mistakes a first run makes: a flag the parser doesn't know, a port already taken (beta sweep, 21 Dec)
  const { code, message, port } = error as { code?: string; message: string; port?: number }
  console.error(code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? 'Unknown option ' + (/'([^']+)'/.exec(message)?.[1] ?? '') + '. Run npx declarapp --help for the options.'
    : code === 'EADDRINUSE' ? 'Port ' + port + ' is in use, so Declar may already be open at http://127.0.0.1:' + port + '. Stop the other one, or pick another port with --port.'
    : message)
  process.exitCode = 1
}
