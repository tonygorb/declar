// `<agent> mcp add|remove` for the stand-in claude, grok, codex and opencode CLIs: writes the agent's user settings the way the real tool does
// (Claude Code: ~/.claude.json mcpServers; Grok Build: ~/.grok/config.toml; Codex: ~/.codex/config.toml), always under $HOME. A stand-in run with the real
// home folder refuses, so a test can never touch a person's own agent settings.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join, sep } from 'node:path'

export async function mcpConfig(agent, args) {
  const [, action, ...rest] = args
  // --scope project writes in the folder it runs in (.mcp.json, .grok/config.toml); otherwise the user's settings under $HOME
  const project = rest[rest.indexOf('--scope') + 1] === 'project' && rest.includes('--scope')
  const home = project ? process.cwd() : process.env.HOME
  if (!home || (!project && home === userInfo().homedir)) { console.error('stand-in ' + agent + ': refusing to write settings in the real home folder'); process.exit(1) }
  const dash = rest.indexOf('--')
  const name = rest.filter((arg, i) => (dash < 0 || i < dash) && !arg.startsWith('--') && rest[i - 1] !== '--scope')[0]
  const command = dash < 0 ? [] : rest.slice(dash + 1)
  // OpenCode (opencode.ai/docs/mcp-servers): `mcp add <name> [--global] -- <command>` writes a local server under mcp.servers,
  // in ~/.config/opencode/opencode.json with --global, else the folder's opencode.json. It has no remove command.
  if (agent === 'opencode') {
    if (action !== 'add') { console.error('stand-in opencode: only mcp add'); process.exit(1) }
    const global = rest.includes('--global')
    if (!global && process.cwd() === userInfo().homedir) { console.error('stand-in opencode: refusing to write settings in the real home folder'); process.exit(1) }
    const dir = global ? join(process.env.HOME, '.config', 'opencode') : process.cwd()
    const file = existsSync(join(dir, 'opencode.jsonc')) ? join(dir, 'opencode.jsonc') : join(dir, 'opencode.json')
    const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith('"') ? m : '').replace(/,(\s*[}\]])/g, '$1')) : {}
    json.mcp ??= {}; json.mcp.servers ??= {}
    json.mcp.servers[rest.filter((arg, i) => (dash < 0 || i < dash) && !arg.startsWith('--'))[0]] = { type: 'local', command }
    mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify(json, null, 2) + '\n')
    return
  }
  if (agent === 'claude') {
    const file = join(home, project ? '.mcp.json' : '.claude.json')
    const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    json.mcpServers ??= {}
    if (action === 'add') json.mcpServers[name] = { type: 'stdio', command: command[0], args: command.slice(1), env: {} }
    if (action === 'remove') delete json.mcpServers[name]
    if (project && !Object.keys(json.mcpServers).length) { try { (await import('node:fs')).rmSync(file) } catch { /* none */ } return }
    writeFileSync(file, JSON.stringify(json, null, 2) + '\n')
    return
  }
  // Codex keeps its servers in $CODEX_HOME/config.toml (~/.codex by default), as Grok Build's, and has no project scope
  const codexHome = process.env.CODEX_HOME || join(home, '.codex')
  if (agent === 'codex' && !codexHome.startsWith(home + sep)) { console.error('stand-in codex: refusing to write settings outside the scratch home'); process.exit(1) }
  const file = agent === 'codex' ? join(codexHome, 'config.toml') : join(home, '.grok', 'config.toml')
  mkdirSync(dirname(file), { recursive: true })
  let text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const start = text.search(new RegExp('^\\[mcp_servers\\.' + name + '\\]', 'm'))
  if (start >= 0) { const next = text.slice(start + 1).search(/^\[(?!mcp_servers\.[^\]]*\.)/m); text = text.slice(0, start) + (next < 0 ? '' : text.slice(start + 1 + next)) }
  if (action === 'add') text += `[mcp_servers.${name}]\ncommand = ${JSON.stringify(command[0])}\nargs = [\n${command.slice(1).map(arg => '    ' + JSON.stringify(arg) + ',\n').join('')}]\nenabled = true\n`
  writeFileSync(file, text)
}
