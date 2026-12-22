import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { addAgentFolders, inside, launch, replaceFile, shimTarget, startAside, terminalFor, which } from '../server/platform.ts'
import { gitCommand, withGh } from '../server/process.ts'
import { folderPicker, projectsFolder } from '../server/folders.ts'
import { commandScript, declarCommand, desktopConfig } from '../server/agents.ts'
import { fontFolders } from '../server/fonts.ts'
import { keyName, keys, lastPart, shortPath } from '../shared/platform.ts'
import { terminalCommand } from '../shared/workspace.ts'

// Declar on Mac, Windows and Linux (22 Dec). What Windows and Linux get is checked here on any system.
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-platform-')))
const path = process.env.PATH
after(() => { process.env.PATH = path })

// npm's own shims, as cmd-shim and npm write them
const codexShim = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
const npmShim = ':: Created by npm\r\n@ECHO OFF\r\nSETLOCAL\r\nSET "NODE_EXE=%~dp0\\node.exe"\r\nSET "NPM_PREFIX_JS=%~dp0\\node_modules\\npm\\bin\\npm-prefix.js"\r\nSET "NPM_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npm-cli.js"\r\nFOR /F "delims=" %%F IN (\'CALL "%NODE_EXE%" "%NPM_PREFIX_JS%"\') DO (\r\n  SET "NPM_PREFIX_NPM_CLI_JS=%%F\\node_modules\\npm\\bin\\npm-cli.js"\r\n)\r\n"%NODE_EXE%" "%NPM_CLI_JS%" %*\r\n'

test('on Windows an npm command runs its script with Node, so nothing a person writes reaches a shell', () => {
  assert.equal(shimTarget(codexShim), 'node_modules\\@openai\\codex\\bin\\codex.js')
  assert.equal(shimTarget(npmShim), 'node_modules\\npm\\bin\\npm-cli.js')
  assert.equal(shimTarget('"%dp0%\\node_modules\\opencode\\bin\\opencode.exe"   %*'), 'node_modules\\opencode\\bin\\opencode.exe')
  const bin = join(dir, 'npm'); mkdirSync(bin)
  writeFileSync(join(bin, 'codex.cmd'), codexShim); writeFileSync(join(bin, 'odd.cmd'), '@echo off\r\nsomething %*\r\n')
  process.env.PATH = bin
  const words = 'make it “calm” & del *.* | more\nsecond line'
  assert.deepEqual(launch('codex', ['exec', words], 'win32'), { file: process.execPath, args: [join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), 'exec', words], options: { windowsHide: true } })
  assert.throws(() => launch('odd', [words], 'win32'), /can’t start odd/, 'a command file it can’t read never gets those words')
  assert.deepEqual(launch('odd', ['install'], 'win32'), { file: '"' + join(bin, 'odd.cmd') + '" install', args: [], options: { shell: true, windowsHide: true } })
  assert.equal(launch('gone', [], 'win32').file, 'gone', 'a command that isn’t there fails as one that isn’t there')
  process.env.PATH = path
  assert.deepEqual(launch('codex', ['exec', words], 'linux'), { file: 'codex', args: ['exec', words], options: {} })
})

test('a command is found on PATH: only a file that runs counts, and on Windows by its ending', () => {
  const bin = join(dir, 'bin'); mkdirSync(join(bin, 'folder'), { recursive: true })
  writeFileSync(join(bin, 'plain'), ''); writeFileSync(join(bin, 'runs'), '#!/bin/sh\n'); chmodSync(join(bin, 'runs'), 0o755)
  writeFileSync(join(bin, 'claude.exe'), ''); writeFileSync(join(bin, 'claude.cmd'), '')
  assert.equal(which('runs', 'linux', bin), join(bin, 'runs'))
  if (process.platform !== 'win32') assert.equal(which('plain', 'linux', bin), undefined)
  assert.equal(which('folder', 'linux', bin), undefined)
  assert.equal(which('claude', 'win32', bin), join(bin, 'claude.exe'))
  assert.equal(which('runs', 'win32', bin), undefined)
})

test('a program that isn’t there never stops Declar (a Linux without xdg-open)', async () => {
  startAside('declar-no-such-program', [])
  await new Promise(done => setTimeout(done, 100))
})

test('sign-in opens a terminal on each system, and says so when there is none', () => {
  const none = () => undefined
  assert.equal(terminalFor('codex login', 'darwin')!.file, 'osascript')
  assert.equal(terminalFor('codex login', 'win32')!.args[0], '/d /s /c "start "Declar" powershell -NoExit -ExecutionPolicy RemoteSigned -Command "codex login""')
  assert.deepEqual(terminalFor('codex login', 'linux', tool => tool === 'gnome-terminal' ? '/usr/bin/gnome-terminal' : undefined, { WAYLAND_DISPLAY: 'wayland-0' }), { file: 'gnome-terminal', args: ['--', 'bash', '-lc', 'codex login; exec bash'] })
  assert.equal(terminalFor('codex login', 'linux', none, { DISPLAY: ':0' }), undefined, 'no terminal it knows')
  assert.equal(terminalFor('codex login', 'linux', tool => tool, {}), undefined, 'no desktop')
})

test('Windows installs agents with PowerShell’s own commands', () => {
  assert.equal(terminalCommand('claude', true, 'win32'), 'irm https://claude.ai/install.ps1 | iex; claude auth login')
  assert.equal(terminalCommand('codex', true, 'win32'), 'npm install -g @openai/codex; codex login')
  assert.equal(terminalCommand('grok', true, 'win32'), 'irm https://x.ai/cli/unified/install.ps1 | iex; grok login')
  assert.equal(terminalCommand('claude', true, 'linux'), terminalCommand('claude', true, 'darwin'))
})

test('the folder window: Windows’ own, zenity or kdialog on Linux, and none is said, not ignored', () => {
  const [file, args] = folderPicker('Choose your app’s folder', 'win32')!
  assert.equal(file, 'powershell.exe'); assert.match(args.at(-1)!, /Description = 'Choose your app’’s folder'/)
  assert.equal(folderPicker('x', 'linux', tool => tool === 'zenity' ? tool : undefined)![0], 'zenity')
  assert.equal(folderPicker('x', 'linux', tool => tool === 'kdialog' ? tool : undefined)![0], 'kdialog')
  assert.equal(folderPicker('x', 'linux', () => undefined), undefined)
})

test('agents on Windows start Declar through cmd, from its full path', () => {
  assert.deepEqual(declarCommand('win32', 'C:\\Users\\maya\\.local\\bin\\declar.cmd'), ['cmd', '/c', 'call', 'C:\\Users\\maya\\.local\\bin\\declar.cmd'])
  assert.deepEqual(declarCommand('linux', '/home/maya/.local/bin/declar', '/usr/bin:/home/maya/.local/bin'), ['declar'])
  assert.deepEqual(declarCommand('linux', '/home/maya/.local/bin/declar', '/usr/bin'), ['/home/maya/.local/bin/declar'], 'a Linux without ~/.local/bin on PATH')
  const script = commandScript('win32')
  assert.match(script, /^@echo off\r\n/); assert.ok(script.endsWith(' %*\r\n')); assert.ok(script.includes('"' + process.execPath + '"'))
  assert.equal(desktopConfig('linux'), join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Claude', 'claude_desktop_config.json'))
  assert.match(desktopConfig('win32'), /Claude.claude_desktop_config\.json$/)
  assert.ok(fontFolders('linux').includes('/usr/share/fonts'))
})

test('an agent installed after Declar started is found: its installer’s folder is on PATH, once', () => {
  process.env.PATH = join(dir, 'bin')
  addAgentFolders(); const first = process.env.PATH; addAgentFolders()
  assert.equal(process.env.PATH, first); assert.ok(first.includes(join(homedir(), '.local', 'bin')))
  process.env.PATH = path
})

test('publishing can sign in with gh when Git holds no sign-in of its own', () => {
  assert.deepEqual(withGh('gh'), ['-c', 'credential.https://github.com.helper=!"gh" auth git-credential'])
  assert.equal(withGh('C:\\Declar data\\gh.exe')[1], 'credential.https://github.com.helper=!"C:/Declar data/gh.exe" auth git-credential')
  assert.equal(gitCommand(['-c', 'core.hooksPath=/dev/null', 'push', 'origin']), 'push'); assert.equal(gitCommand(['stash', 'push']), 'stash')
  // Git itself asks the helper, last, and only for GitHub
  const bin = join(dir, 'helper'); writeFileSync(bin, '#!/bin/sh\necho username=maya\necho password=from-gh\n'); chmodSync(bin, 0o755)
  const fill = (host: string) => spawnSync('git', [...withGh(bin), 'credential', 'fill'], { input: 'protocol=https\nhost=' + host + '\n\n', encoding: 'utf8', env: { PATH: path, HOME: dir, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } })
  assert.match(fill('github.com').stdout, /password=from-gh/)
  assert.doesNotMatch(fill('example.com').stdout, /from-gh/)
})

test('repos are found in ~/projects too, and new ones go beside them', () => {
  const home = join(dir, 'linux-home'); mkdirSync(join(home, 'projects'), { recursive: true })
  assert.equal(projectsFolder(home), join(home, 'projects'))
  assert.equal(projectsFolder(join(dir, 'gone')), join(dir, 'gone', 'Projects'))
})

test('on Windows a file another program is reading is replaced a moment later; elsewhere an error is an error at once', () => {
  let tries = 0
  const busy = () => { if (++tries < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' }) }
  replaceFile('a', 'b', 'win32', busy); assert.equal(tries, 3)
  tries = 0; assert.throws(() => replaceFile('a', 'b', 'linux', busy), /busy/); assert.equal(tries, 1)
})

test('paths and shortcuts read as each system writes them', () => {
  assert.equal(shortPath('/Users/maya/code/site'), '~/code/site'); assert.equal(shortPath('/home/maya'), '~')
  assert.equal(shortPath('C:\\Users\\maya\\code\\site'), '~\\code\\site'); assert.equal(shortPath('/srv/site'), '/srv/site')
  assert.equal(lastPart('C:\\code\\site\\'), 'site'); assert.equal(lastPart('/code/site'), 'site')
  assert.equal(keys('K', true), '⌘K'); assert.equal(keys('K', false), 'Ctrl+K'); assert.equal(keyName('⌘', false), 'Ctrl')
  assert.equal(inside(join(dir, 'a'), dir), true); assert.equal(inside(dir + 'a', dir), false)
})
