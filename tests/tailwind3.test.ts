// An app on Tailwind 3 (22 Dec, two real shadcn apps and one with RGB variables: 0 or 1 color read). Its stylesheet holds bare
// channels, "--primary: 240 5.9% 10%", and tailwind.config makes them colors: hsl(var(--primary)). The config is read, never run.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Change } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-tailwind3-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { codeSystem, scan } = await import('../server/adopt.ts')
const { runCheck } = await import('../server/check.ts')
const { draftMoveIn, pickMoveIn } = await import('../server/merge.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const css = (dark = '0 0% 98%') => `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n:root {\n  --background: 0 0% 100%;\n  --primary: 240 5.9% 10%; /* ink */\n  --muted-foreground: 240 3.8% 46.1%;\n  --radius: 0.5rem;\n  --loose: 1 2% 3%;\n}\n.dark {\n  --background: 240 10% 3.9%;\n  --primary: ${dark};\n  --muted-foreground: 240 5% 64.9%;\n}\n.link { color: #18181b; }\n`
const config = (wrap: (name: string) => string, marker = '') => `${marker}export default { theme: { extend: { colors: {\n  background: '${wrap('background')}',\n  primary: '${wrap('primary')}',\n  muted: { foreground: '${wrap('muted-foreground')}' }\n}, borderRadius: { lg: 'var(--radius)' } } } }\n`
function app(name: string, files: Record<string, string>) {
  const path = join(root, name)
  for (const [file, text] of Object.entries({ 'app/layout.tsx': "import './globals.css'\n", ...files })) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-b', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  return store.getRepo(path)
}
const imported = (repo: ReturnType<typeof app>) => {
  store.initSystem(repo, { mode: 'blank' })
  const made = codeSystem(repo)!
  store.decideProposal(repo, store.draftProposal(repo, { title: 'Import', rationale: 'x', changes: made.changes }, 'Declar').id, 'apply')
  return store.readSystem(repo).system
}
const purple = (alpha?: number) => ({ colorSpace: 'srgb', components: [124 / 255, 58 / 255, 237 / 255], ...(alpha ? { alpha } : {}) })
const recolor = (repo: ReturnType<typeof app>, id: string, value: unknown, modes?: Record<string, unknown>) =>
  store.draftProposal(repo, { title: 'Purple', rationale: 'x', changes: [{ kind: 'token', id, value: { type: 'color', value, ...(modes ? { modes } : {}), description: '' } }] }, 'Declar')
const sheet = (repo: ReturnType<typeof app>) => readFileSync(join(repo.path, 'app/globals.css'), 'utf8')

test('colors tailwind.config wraps come in with both themes, one nothing wraps doesn’t, and the config never runs', () => {
  const ran = join(root, 'ran')
  const repo = app('shadcn', { 'app/globals.css': css(), 'tailwind.config.ts': config(name => `hsl(var(--${name}))`, `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '')\n`), 'app/page.tsx': '<i className="bg-primary/50" />' })
  const found = scan(repo)
  assert.deepEqual([found.colors, found.modes, found.issues.length], [3, ['Light', 'Dark'], 1])
  assert.match(found.issues[0], /^--loose /)
  const system = imported(repo)
  assert.equal(existsSync(ran), false)
  // Written back as the file writes it, comment kept
  store.decideProposal(repo, recolor(repo, 'primary', purple(), { Dark: system.tokens.primary.modes!.Dark }).id, 'apply')
  assert.equal(sheet(repo), css().replace('240 5.9% 10%', '262.1 83.3% 57.8%'))
  // The radius only the config reads is used, and a typed color is offered as a color the browser can read
  const run = runCheck(repo)
  assert.equal(run.findings.some(f => f.kind === 'unused'), false)
})

test('a typed-out color becomes hsl(var(--primary)), not a bare variable that paints nothing', () => {
  const repo = app('typed', { 'app/globals.css': css(), 'tailwind.config.js': config(name => `hsl(var(--${name}))`) })
  imported(repo)
  const finding = runCheck(repo).findings.find(f => f.kind === 'hard-coded')
  assert.ok(finding)
  assert.match(JSON.stringify(finding), /hsl\(var\(--primary\)\)/)
})

test('RGB channels are read and written back the same way', () => {
  const repo = app('rgb', { 'app/globals.css': '@tailwind base;\n:root {\n  --accent: 59 130 246;\n  --steps: 1 2 3;\n}\n', 'tailwind.config.js': "module.exports = { theme: { colors: { accent: 'rgb(var(--accent) / <alpha-value>)' } } }\n" })
  assert.equal(scan(repo).colors, 1)
  imported(repo)
  store.decideProposal(repo, recolor(repo, 'accent', purple()).id, 'apply')
  assert.match(sheet(repo), /--accent: 124 58 237;\n  --steps: 1 2 3;/)
  assert.throws(() => recolor(repo, 'accent', purple(0.5)), /^Error: accent can’t be see-through in this app\./)
})

test('a color of its own transparency is refused only where the app adds one too', () => {
  const three = app('fade3', { 'app/globals.css': css(), 'tailwind.config.js': config(name => `hsl(var(--${name}))`) })
  imported(three)
  assert.throws(() => recolor(three, 'primary', purple(0.5)), /primary can’t be see-through/)
  assert.equal(sheet(three), css())
  // One that already has it stays as the app wrote it, and another change of the page goes on
  const has = app('has', { 'app/globals.css': css('0 0% 98% / 0.9'), 'tailwind.config.js': config(name => `hsl(var(--${name}))`) })
  const system = imported(has)
  recolor(has, 'primary', purple(), { Dark: system.tokens.primary.modes!.Dark })
  // Tailwind 4 mixes the color, so a see-through one shows
  const four = app('fade4', { 'app/globals.css': '@import "tailwindcss";\n:root {\n  --primary: 240 5.9% 10%;\n}\n@theme inline {\n  --color-primary: hsl(var(--primary));\n}\n' })
  imported(four)
  store.decideProposal(four, recolor(four, 'primary', purple(0.5)).id, 'apply')
  assert.match(sheet(four), /--primary: 262\.1 83\.3% 57\.8% \/ 0\.5;/)
})

test('taking a Library name renames the variable in tailwind.config too, and the classes keep the names the config gives them', () => {
  const page = '<p className="text-muted-foreground bg-primary" />\n'
  const repo = app('rename', { 'app/globals.css': css(), 'tailwind.config.mjs': config(name => `hsl(var(--${name}))`), 'app/page.tsx': page })
  const system = imported(repo)
  const incoming = { ...system, name: 'Look', tokens: { 'fg-muted': system.tokens['muted.foreground'] ?? system.tokens['muted-foreground'], 'fill-ink': system.tokens.primary, extra: { ...system.tokens.primary, value: purple() as never, modes: {} } } as typeof system.tokens }
  const change = draftMoveIn(repo, incoming, 'Look', { library: 'look' })
  const picked = pickMoveIn(repo, incoming, change.id, { pick: 'use' })
  store.decideProposal(repo, picked.id, 'apply')
  const now = readFileSync(join(repo.path, 'tailwind.config.mjs'), 'utf8')
  assert.match(now, /primary: 'hsl\(var\(--fill-ink\)\)'/)
  assert.match(now, /foreground: 'hsl\(var\(--fg-muted\)\)'/)
  assert.match(sheet(repo), /--fill-ink: 240 5\.9% 10%;/)
  assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), page)
})
