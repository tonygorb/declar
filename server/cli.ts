#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { exportSystem } from '../shared/system.ts'
import { getRepo, readSystem } from './store.ts'

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    repo: { type: 'string' }, dev: { type: 'boolean' }, 'no-browser': { type: 'boolean' },
    port: { type: 'string' }, author: { type: 'string' }, revision: { type: 'string' }
  } })
  const [action = 'open', format] = positionals
  if (action === 'help') {
    process.stdout.write('Usage: declar open [--repo PATH] [--port PORT] | declar mcp [--repo PATH] | declar export <json|css|md>\n')
  } else {
    const repo = getRepo(values.repo || process.cwd())
    if (action === 'mcp') {
      await (await import('./tools.ts')).startMcp(repo, { author: values.author || 'External agent', base: values.revision })
    } else if (action === 'export' && format && Object.hasOwn(exportSystem, format)) {
      const state = readSystem(repo)
      if (!state.initialized) throw new Error('Create a design system first.')
      process.stdout.write(exportSystem[format as keyof typeof exportSystem](state.system))
    } else if (action === 'open') {
      if (!values.dev && !existsSync(new URL('../dist-local/index.html', import.meta.url))) throw new Error('Run npm run build:local before opening Declar.')
      const port = Number(values.port ?? 4370)
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Enter a valid port.')
      const { url } = await (await import('./http.ts')).serve(repo, port, Boolean(values.dev))
      console.log('Declar is running at ' + url)
      if (!values['no-browser']) {
        const browser = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open'
        const opener = spawn(browser, [url], { stdio: 'ignore', detached: true })
        opener.on('error', () => {})
        opener.unref()
      }
    } else throw new Error('Run declar help for supported commands.')
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
