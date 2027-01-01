import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { check, checkSteps, declarations, fixAllDraft, fixFor, joinSteps, unsteppedAreas, type CheckStep, type Finding } from '../shared/check.ts'
import { cssToResolver } from '../shared/css-tokens.ts'
import { applyChanges, importTokens, validateSystem, emptySystem, type System } from '../shared/system.ts'
import { countTokens, tokensFormat, tokensStudioToDtcg } from '../shared/tokens-file.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-check-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const adopt = await import('../server/adopt.ts')
const { runCheck, runCheckLive, fixFinding, noteDecision } = await import('../server/check.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const globals = readFileSync(new URL('./fixtures/shadcn/globals.css', import.meta.url), 'utf8')
// The app's own stylesheet: what shadcn/ui's components look like written out, with a few values typed by hand
const appCss = `.card { background: var(--card); color: var(--card-foreground); border-radius: 10px; padding: 24px; }
.badge {
  background: #f5f5f5;
  color: #171717;
  border-radius: 9999px;
}
.footer { color: #737373; font-size: 10px; }
`
function shadcnSystem(): System {
  const { resolver, modes } = cssToResolver(globals)
  const result = importTokens(resolver, {}, { modes })
  return validateSystem({ ...emptySystem('shadcn'), modes, tokens: result.tokens })
}

test('reads declarations with their rule and line', () => {
  const found = declarations(appCss)
  const radius = found.find(d => d.selector === '.badge' && d.property === 'border-radius')!
  assert.equal(radius.line, 5)
  assert.equal(radius.value, '9999px')
  assert.equal(found.filter(d => d.selector === '.card').length, 4)
})

test("values written out where a shadcn/ui token fits, with file, line and the edit", () => {
  const system = shadcnSystem()
  const result = check(system, [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }])
  const radius = result.findings.find(f => f.kind === 'hard-coded' && f.token === 'radius')!
  assert.equal(radius.title, '10px written out where radius fits')
  assert.deepEqual(radius.places!.map(p => [p.file, p.line, p.selector]), [['app/app.css', 1, '.card']])
  assert.match(radius.places![0].after, /border-radius: var\(--radius\);/)
  // #171717 is oklch(0.205 0 0): primary in Light. In Dark primary is light, so the finding says the swap changes other modes.
  const ink = result.findings.find(f => f.literal === '#171717')!
  assert.equal(ink.token, 'primary')
  assert.match(ink.sub, / · it would change in other modes$/)
  assert.equal(ink.places![0].line, 4)
  // 10px in a font size isn't a radius: left alone, and counted
  assert.deepEqual(radius.left, { count: 1, why: 'not radius' })
  const draft = fixFor(system, radius)!
  assert.equal(draft.title, 'Use radius for 10px')
  assert.deepEqual(draft.changes, [{ kind: 'code', id: 'app/app.css', value: { edits: [{ line: 1, before: appCss.split('\n')[0], after: radius.places![0].after }] } }])
})

test('contrast per mode, from name pairs and the page background', () => {
  const system = shadcnSystem()
  const files = [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }]
  // shadcn/ui's own muted-foreground on muted, oklch(0.556 0 0) on oklch(0.97 0 0), is 4.33 in Light: under AA's 4.5
  const muted = check(system, files).findings.find(f => f.kind === 'contrast' && f.token === 'muted.foreground')!
  assert.deepEqual(muted.pairs, [{ fg: 'muted.foreground', bg: 'muted', mode: 'Light', ratio: 4.33, needs: 4.5 }])
  assert.equal(muted.title, 'Muted text too faint in Light')
  // By role (build questions "Contrast pairs"), shadcn's sidebar.ring is measured on its own sidebar: 2.48 in Light, under 3
  // D134 (sc-check-border): shadcn's input border, oklch(0.922 0 0) on the page, is under 3 in both modes
  assert.deepEqual(check(system, files).findings.filter(f => f.kind === 'contrast').map(f => f.token), ['sidebar.ring', 'input', 'muted.foreground'])
  const input = check(system, files).findings.find(f => f.kind === 'contrast' && f.token === 'input')!
  assert.equal(input.title, 'Input border too faint on 4 surfaces')
  assert.ok(/, input borders need 3$/.test(input.sub), input.sub)
  // Darker in Dark too: both modes fail, and the title stops naming one
  system.tokens['muted.foreground'].modes = { Dark: { colorSpace: 'oklch', components: [0.4, 0, 0] } }
  const both = check(system, files).findings.find(f => f.kind === 'contrast' && f.token === 'muted.foreground')!
  assert.deepEqual(both.pairs!.map(p => p.mode), ['Light', 'Dark'])
  assert.equal(both.title, 'Muted text too faint')
  assert.equal(both.sub, 'Contrast · muted-foreground on muted, 1.6 to 4.3, text needs 4.5')
})

test('unused and duplicate tokens, each with the change that fixes it', () => {
  const system = shadcnSystem()
  const result = check(system, [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }])
  // D118: @theme only exposes a variable to the classes, so it reads nothing by itself. A var() outside it reads (app.css's
  // card), and so does a class that names the theme variable (globals.css's @apply bg-background, border-border)
  const left = result.findings.filter(f => f.kind === 'unused').flatMap(f => f.tokens!)
  for (const read of ['card', 'card.foreground', 'background', 'foreground', 'border', 'ring']) assert.ok(!left.includes(read), read + ' is read')
  assert.ok(left.includes('chart.1'))
  const page = { path: 'app/page.tsx', text: '<div className="bg-chart-1 hover:text-chart-2/80" />' }
  const withPage = check(system, [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }, page]).findings.filter(f => f.kind === 'unused').flatMap(f => f.tokens!)
  assert.ok(!withPage.includes('chart.1') && !withPage.includes('chart.2') && withPage.includes('chart.3'))
  const unused = check(system, [{ path: 'app/app.css', text: appCss }]).findings.find(f => f.kind === 'unused' && f.area === 'Color')!
  assert.ok(unused.tokens!.includes('chart.1'))
  assert.equal(fixFor(system, unused)!.changes.find(c => c.id === 'chart.1')!.value, null)
  // card and popover hold background's values in Light and Dark
  const dup = result.findings.find(f => f.kind === 'duplicate' && f.tokens?.includes('popover'))!
  assert.ok(dup)
  const alias = fixFor(system, dup)!.changes[0]
  assert.equal(alias.kind, 'token')
  assert.match(JSON.stringify(alias.value), /"value":"\{/)
  // primary-foreground and sidebar match in both modes, but one is text and one is a surface
  assert.ok(!result.findings.some(f => f.kind === 'duplicate' && [f.token, ...f.tokens!].includes('primary.foreground') && [f.token, ...f.tokens!].includes('sidebar')))
})

// The starter's spacing is space.*; a stylesheet that reads the system's variables at runtime gets them suggested
test('Declar’s own repo: 12px written out where space.3 fits in src/styles.css', () => {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const system = JSON.parse(readFileSync(join(repoRoot, '.declar/system.json'), 'utf8'))
  const result = check(validateSystem(system), [{ path: 'src/styles.css', text: readFileSync(join(repoRoot, 'src/styles.css'), 'utf8') + '\n.uses-system { gap: var(--space-2); }\n' }])
  const twelve = result.findings.find(f => f.kind === 'hard-coded' && f.literal === '12px' && f.area === 'Spacing')!
  assert.equal(twelve.token, 'space.3')
  assert.ok(twelve.places!.some(p => p.selector === '.section-heading' && p.property === 'gap'))
})

test('Tokens Studio files become DTCG, each theme a mode', () => {
  const studio = {
    global: { color: { white: { value: '#ffffff', type: 'color' }, ink: { value: '#111111', type: 'color' } }, space: { '3': { value: '12', type: 'spacing' } } },
    light: { bg: { value: '{color.white}', type: 'color' } },
    dark: { bg: { value: '{color.ink}', type: 'color' } },
    $themes: [{ name: 'Light', selectedTokenSets: { global: 'source', light: 'enabled' } }, { name: 'Dark', selectedTokenSets: { global: 'source', dark: 'enabled' } }],
    $metadata: { tokenSetOrder: ['global', 'light', 'dark'] }
  }
  assert.equal(tokensFormat(studio), 'tokens-studio')
  assert.equal(countTokens(studio), 5)
  const { document, modes } = tokensStudioToDtcg(studio)
  assert.deepEqual(modes, ['Light', 'Dark'])
  const result = importTokens(document, {}, { modes })
  assert.deepEqual(result.issues, [])
  assert.equal(result.tokens.bg.value, '{color.white}')
  assert.deepEqual(result.tokens.bg.modes, { Dark: '{color.ink}' })
  assert.deepEqual(result.tokens['space.3'].value, { value: 12, unit: 'px' })
})

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function shadcnRepo(name: string) {
  const path = join(root, name)
  mkdirSync(join(path, 'app'), { recursive: true })
  git(path, 'init', '-b', 'main')
  copyFileSync(new URL('./fixtures/shadcn/globals.css', import.meta.url), join(path, 'app/globals.css'))
  writeFileSync(join(path, 'app/app.css'), appCss)
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name, scripts: { dev: 'vite' } }))
  return store.getRepo(path)
}

test('Import from code reads globals.css, drafts one change and asks before it runs the dev script', () => {
  const repo = shadcnRepo('import')
  store.rememberRepo(repo)
  const found = adopt.scan(repo)
  assert.deepEqual({ ...found, issues: undefined, summary: undefined, findings: undefined, colorValues: undefined }, { file: 'app/globals.css', kind: 'css', colors: 31, tokens: 32, modes: ['Light', 'Dark'], issues: undefined, dev: 'npm run dev', summary: undefined, findings: undefined, colorValues: undefined })
  // The first run's result line (sc-first-run-done): what Check finds once the import is applied, from the app's own code
  assert.equal(found.findings, check(adopt.codeSystem(repo)!.system, adopt.sources(repo)).findings.length)
  assert.ok(found.findings! > 0)
  // Every color value it writes, Dark's too, as the project then holds them (sc-first-run-way, -done: "holds 39 colors")
  const made = adopt.codeSystem(repo)!.system
  assert.equal(found.colorValues, Object.values(made.tokens).filter(t => t.type === 'color').reduce((n, t) => n + 1 + Object.keys(t.modes ?? {}).filter(m => m === 'Dark').length, 0))
  assert.ok(found.colorValues! > found.colors)
  // The dialog's one sentence: the colors the file writes, and where its Dark theme lives
  assert.match(found.summary!, /^app\/globals\.css holds \d+ tokens, with a Dark theme under \.dark\.$/)
  const run = adopt.startImport(repo)
  assert.equal(run.status, 'asking')
  assert.equal(run.ask, 'run')
  assert.equal(run.command, 'npm run dev')
  // One token has no Dark value: it is listed, and uses its Light value there (an import only adds modes)
  assert.deepEqual(run.steps.map(s => s.text), ['Read app/globals.css', 'Found a Dark theme in the CSS', 'No Dark value for 1 token; it uses Light'])
  // The app's stylesheet writes out a font size and the system has no type tokens: the one question asked
  assert.deepEqual(run.questions.map(q => [q.id, q.kind, q.values]), [['fontsize', 'fontsize', 1]])
  assert.match(run.questions[0].text, /^Your CSS writes out 1 font size, 10px, and the system has no type token for it\.$/)
  const ws = store.workspace(repo)
  assert.equal(ws.proposals[0].title, 'Import the styles in this repo')
  assert.equal(store.threads(repo)[0].messages[0].text, 'Import the styles already in this repo.')
  const detail = adopt.importDetail(repo)!
  assert.equal(detail.counts.colors, 31)
  assert.deepEqual(detail.areas.map(a => [a.area, a.rows.length]), [['Color', 31], ['Radius', 1]])
  // Each color reads as the Color page writes it, a translucent one with its alpha; the source's own value stays beside it
  const border = detail.areas[0].rows.find(r => r.key === 'border')!
  assert.deepEqual([border.values, border.hex], [['oklch(0.922 0 0)', 'oklch(1 0 0 / 0.1)'], ['#E5E5E5', '#FFFFFF1A']])
  const skipped = adopt.answerImport(repo, { choice: 'skip' })
  assert.equal(skipped.status, 'done')
  assert.match(store.threads(repo)[0].messages[1].text, /^Your CSS defines 31 colors and 1 other token, in Light and Dark\./)
})

// sc-check-working: Check runs area by area, and the steps put together say exactly what one run says
function stepped(system: System, files: { path: string; text: string }[]) {
  return joinSteps(system, files, [...checkSteps(system).map(step => check(system, files, { only: { areas: step.areas, mode: step.mode } })), check(system, files, { only: { areas: unsteppedAreas } })])
}
test('Check’s steps: contrast in each mode, then Color, Typography, Spacing, Radius and borders', () => {
  assert.deepEqual(checkSteps(shadcnSystem()).map(step => step.label), ['Contrast in Light', 'Contrast in Dark', 'Color', 'Typography', 'Spacing', 'Radius and borders'])
  assert.deepEqual(checkSteps(emptySystem('one')).map(step => step.label), ['Contrast', 'Color', 'Typography', 'Spacing', 'Radius and borders'])
})

test('the steps together find what one run finds, contrast across modes included', () => {
  const files = [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }]
  const system = shadcnSystem()
  assert.deepEqual(stepped(system, files), check(system, files))
  assert.deepEqual(stepped(system, [files[1]]), check(system, [files[1]]))
  system.tokens['muted.foreground'].modes = { Dark: { colorSpace: 'oklch', components: [0.4, 0, 0] } }
  const joined = stepped(system, files)
  assert.deepEqual(joined, check(system, files))
  assert.equal(joined.findings.find(f => f.token === 'muted.foreground')!.title, 'Muted text too faint')
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const own = validateSystem(JSON.parse(readFileSync(join(repoRoot, '.declar/system.json'), 'utf8')))
  const css = [{ path: 'src/styles.css', text: readFileSync(join(repoRoot, 'src/styles.css'), 'utf8') }]
  assert.deepEqual(stepped(own, css), check(own, css))
})

test('an area that fails is never reported clean', () => {
  const files = [{ path: 'app/app.css', text: '.a { color: var(--foreground); }' }]
  const system = shadcnSystem()
  const parts = checkSteps(system).filter(step => step.label !== 'Spacing').map(step => check(system, files, { only: { areas: step.areas, mode: step.mode } }))
  assert.ok(joinSteps(system, files, parts).clean.includes('Spacing'))
  assert.ok(!joinSteps(system, files, parts, ['Spacing']).clean.includes('Spacing'))
})

test('Check tells each step as it starts and ends, in order, then the run', async () => {
  const repo = shadcnRepo('live')
  store.rememberRepo(repo)
  store.decideProposal(repo, adopt.adopt(repo, 'Declar').id, 'apply')
  const events: string[] = []
  const run = await runCheckLive(repo, {}, event => events.push(event.type === 'step' ? event.label + ':' + event.state : event.type))
  const labels = checkSteps(store.readSystem(repo).system).map(step => step.label)
  assert.deepEqual(events, [...labels.flatMap(label => [label + ':n', label + ':d']), 'done'])
  assert.deepEqual(run.findings, runCheck(repo).findings)
})

test('a step that fails: its pill errs, Check goes on, Declar names it with Try again, and Try again re-runs only it', async () => {
  const repo = shadcnRepo('failing')
  store.rememberRepo(repo)
  store.decideProposal(repo, adopt.adopt(repo, 'Declar').id, 'apply')
  const whole = runCheck(repo)
  const system = store.readSystem(repo).system
  const code = adopt.sources(repo)
  const breaking = (label: string) => (step: CheckStep) => {
    if (step.label === label) throw new Error('the stylesheet could not be read')
    return check(system, code, { only: { areas: step.areas, mode: step.mode } })
  }
  const events: string[] = []
  const run = await runCheckLive(repo, { thread: true, checkStep: breaking('Spacing') }, event => events.push(event.type === 'step' ? event.label + ':' + event.state : event.type))
  assert.ok(events.includes('Spacing:e') && events.includes('Radius and borders:d'))
  assert.deepEqual(run.failed, [{ label: 'Spacing', areas: ['Spacing'], reason: 'the stylesheet could not be read' }])
  assert.ok(!run.clean.includes('Spacing'))
  assert.ok(!run.findings.some(f => f.area === 'Spacing'))
  const reply = store.threads(repo).find(t => t.id === run.thread)!.messages[1]
  assert.match(reply.text, / I couldn’t check Spacing: the stylesheet could not be read\.$/)
  assert.deepEqual(reply.next, [{ icon: 'arrows-clockwise', label: 'Try again', action: 'check-retry' }])
  // Try again runs Spacing alone and puts its findings back; the rest stands as it was
  const again: string[] = []
  const fixed = await runCheckLive(repo, { retry: true }, event => again.push(event.type === 'step' ? event.label + ':' + event.state : event.type))
  assert.deepEqual(again, ['Spacing:n', 'Spacing:d', 'done'])
  assert.equal(fixed.failed, undefined)
  assert.deepEqual(fixed.findings, whole.findings)
  assert.deepEqual(fixed.clean, whole.clean)
  const thread = store.threads(repo).find(t => t.id === run.thread)!
  assert.deepEqual(thread.messages.slice(2).map(m => m.role), ['user', 'assistant'])
  assert.ok(!thread.messages[3].text.includes('couldn’t'))
})

test('Try again for contrast in one mode keeps the other mode’s pairs', async () => {
  const repo = shadcnRepo('failing-dark')
  store.rememberRepo(repo)
  store.decideProposal(repo, adopt.adopt(repo, 'Declar').id, 'apply')
  const system = store.readSystem(repo).system
  const code = adopt.sources(repo)
  const whole = runCheck(repo)
  await runCheckLive(repo, { checkStep: step => { if (step.label === 'Contrast in Dark') throw new Error('no'); return check(system, code, { only: { areas: step.areas, mode: step.mode } }) } }, () => undefined)
  const fixed = await runCheckLive(repo, { retry: true }, () => undefined)
  assert.deepEqual(fixed.findings, whole.findings)
})

test('Check’s fix edits the code when applied, and refuses a line that changed', () => {
  const repo = shadcnRepo('fix')
  store.rememberRepo(repo)
  const proposal = adopt.adopt(repo, 'Declar')
  store.decideProposal(repo, proposal.id, 'apply')
  const run = runCheck(repo, { thread: true })
  const radius = run.findings.find(f => f.kind === 'hard-coded' && f.token === 'radius')!
  const fix = fixFinding(repo, radius.id)
  assert.equal(fix.changes[0].kind, 'code')
  const thread = store.threads(repo).find(t => t.id === run.thread)!
  assert.equal(thread.messages.length, 4)
  assert.deepEqual(thread.messages[3].proposals, [fix.id])
  const system = readFileSync(join(repo.path, '.declar/system.json'), 'utf8')
  store.decideProposal(repo, fix.id, 'apply')
  assert.match(readFileSync(join(repo.path, 'app/app.css'), 'utf8').split('\n')[0], /border-radius: var\(--radius\)/)
  assert.equal(readFileSync(join(repo.path, '.declar/system.json'), 'utf8'), system)
  assert.equal(runCheck(repo).findings.some(f => f.id === radius.id), false)
  // A second fix drafted, then the line edited by hand: applying refuses
  const badge = runCheck(repo).findings.find(f => f.literal === '#f5f5f5')!
  const next = fixFinding(repo, badge.id)
  writeFileSync(join(repo.path, 'app/app.css'), readFileSync(join(repo.path, 'app/app.css'), 'utf8').replace('#f5f5f5', '#eeeeee'))
  assert.throws(() => store.decideProposal(repo, next.id, 'apply'), /changed since this was drafted/)
})

test('a Dark theme the system does not have yet becomes a question that says where it lives and how many values it holds', () => {
  const repo = shadcnRepo('import-mode')
  mkdirSync(join(repo.path, '.declar'), { recursive: true })
  const color = (v: number) => ({ type: 'color', value: { colorSpace: 'srgb', components: [v, v, v] } })
  writeFileSync(join(repo.path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'import-mode', description: '', modes: ['Light'], tokens: { background: color(1) }, components: {}, guidelines: {} }))
  store.rememberRepo(repo)
  const run = adopt.startImport(repo)
  const question = run.questions.find(q => q.kind === 'mode')!
  assert.equal(question.where, '.dark')
  assert.ok(question.values! > 0)
  assert.deepEqual(run.questions.map(q => q.kind), ['mode', 'fontsize'])
})

test('Check names the font sizes written out where no type token exists, and a type scale clears them', () => {
  const sources = [{ path: 'app.css', text: ':root { --ink: #111; }\nh1 { font-size: 32px; }\np { font-size: 14px; }\nsmall { font-size: 14px; }\n' }]
  const system = emptySystem('t')
  const found = check(system, sources)
  const finding = found.findings.find(f => f.kind === 'type-scale')!
  assert.equal(finding.title, '2 font sizes written out where no type token exists')
  assert.equal(finding.area, 'Typography')
  assert.equal(finding.action, 'Make a type scale')
  assert.equal(finding.places!.length, 3)
  assert.ok(!found.clean.includes('Typography'))
  // The size tokens are held by the system once the draft is applied: Typography is clean again
  const held = { ...system, tokens: { 'font.size.1': { type: 'dimension', value: { value: 14, unit: 'px' } }, 'font.size.2': { type: 'dimension', value: { value: 32, unit: 'px' } } } } as unknown as System
  const again = check(held, sources)
  assert.ok(!again.findings.some(f => f.kind === 'type-scale'))
  assert.ok(again.clean.includes('Typography'))
})

test('"Make a type scale now" drafts a second pending change once the import is applied, and the sizes become tokens in Typography', () => {
  const repo = shadcnRepo('import-scale')
  store.rememberRepo(repo)
  const run = adopt.startImport(repo)
  assert.deepEqual(run.questions[0].options.map(o => o.label), ['Make a type scale now', 'Keep the font sizes for now'])
  adopt.answerQuestion(repo, 'fontsize', 'scale')
  adopt.answerImport(repo, { choice: 'skip' })
  assert.equal(store.workspace(repo).proposals.length, 1)
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  const second = store.workspace(repo).proposals.find(p => p.id !== run.proposal)!
  assert.equal(second.status, 'pending')
  assert.equal(second.title, 'Make a type scale of 1 font size')
  assert.deepEqual(second.changes.filter(c => c.kind === 'token').map(c => c.id), ['font.size.1'])
  assert.equal(adopt.importRun(repo)!.typeScale, second.id)
  store.decideProposal(repo, second.id, 'apply')
  assert.match(readFileSync(join(repo.path, 'app/app.css'), 'utf8'), /font-size: var\(--font-size-1\)/)
  assert.equal(runCheck(repo).findings.some(f => f.kind === 'type-scale'), false)
})

test('Import from code into a system says which tokens it replaces, leads with them, and asks before it replaces a token of another type', () => {
  const repo = shadcnRepo('replaces')
  store.rememberRepo(repo)
  const { resolver, modes } = cssToResolver(globals)
  const incoming = importTokens(resolver, {}, { modes }).tokens
  const [same, other, clash] = Object.keys(incoming).filter(key => incoming[key].type === 'color' && typeof incoming[key].value !== 'string')
  const system = validateSystem({ ...emptySystem('replaces'), modes, tokens: { [same]: incoming[same], [other]: { ...incoming[other], value: { colorSpace: 'srgb', components: [0.1, 0.2, 0.3] } }, [clash]: { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } } })
  mkdirSync(join(repo.path, '.declar'), { recursive: true })
  writeFileSync(join(repo.path, '.declar/system.json'), JSON.stringify(system, null, 2) + '\n')
  const run = adopt.startImport(repo)
  assert.match(run.summary, /3 of them are already tokens: 1 matches, 1 gets a new value. 1 is another type, so I’ll ask before replacing it. It adds \d+./)
  // The replaced token leads the change; the matching one and the other type are not in it
  const proposal = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
  assert.deepEqual(proposal.changes.filter(c => c.kind === 'token').map(c => c.id)[0], other)
  assert.ok(!proposal.changes.some(c => c.id === same || c.id === clash))
  // The other type is a question; keeping the system's leaves it out, replacing adds it to the change
  const question = run.questions.find(q => q.kind === 'type')!
  assert.match(question.text, new RegExp('^Your CSS has ' + clash.replace(/\./g, '\\.') + ' as a color, but in the system it’s a dimension\\. Replace it\\?$'))
  assert.deepEqual(question.options.map(o => [o.id, !!o.recommended]), [['keep', true], ['replace', false]])
  adopt.answerQuestion(repo, question.id, 'replace')
  const replaced = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
  assert.equal((replaced.changes.find(c => c.id === clash) as { value: { type: string } }).value.type, 'color')
  adopt.stopImport(repo)
})

// An applied import keeps its own numbers: a clean-up after it made "27 color tokens" read "35", "8 already tokens"
test('an applied import counts against the system it was applied to, whatever later versions add, change or remove', async () => {
  const { totalsAfter } = await import('../src/app/model.ts')
  const { systemAt } = await import('../shared/changes.ts')
  const repo = shadcnRepo('kept-counts')
  store.rememberRepo(repo)
  const run = adopt.startImport(repo)
  adopt.answerImport(repo, { choice: 'skip' })
  store.decideProposal(repo, run.proposal!, 'apply')
  const read = () => { const ws = store.workspace(repo), item = ws.proposals.find(p => p.id === run.proposal)!, detail = adopt.importDetail(repo)!; return { counts: detail.counts, newModes: detail.newModes, rows: detail.areas.map(a => [a.area, a.rows.map(r => [r.key, r.status, r.values])]), totals: totalsAfter(ws.system, item, ws.proposals) } }
  const first = read()
  assert.deepEqual([first.counts.newColors, first.counts.keptColors, first.totals.colors], [31, 0, 31])
  const css = readFileSync(join(repo.path, 'app/globals.css'), 'utf8').split('\n'), line = css.findIndex(text => text.includes('--background:'))
  const color = (components: number[]) => ({ type: 'color' as const, value: { colorSpace: 'srgb', components } })
  const later = store.draftProposal(repo, { title: 'Later', rationale: 'Test.', changes: [
    { kind: 'token', id: 'brand', value: color([0.6, 0.9, 0.1]) }, { kind: 'token', id: 'primary', value: color([1, 0, 0]) }, { kind: 'token', id: 'chart.1', value: null },
    { kind: 'code', id: 'app/globals.css', value: { edits: [{ line: line + 1, before: css[line], after: css[line] + '\n  --brand: #99e61a;' }] } }
  ] } as Parameters<typeof store.draftProposal>[1], 'T')
  store.decideProposal(repo, later.id, 'apply')
  assert.deepEqual(read(), first)
  // The later change starts from the system the import left, and its own page keeps its own total
  const ws = store.workspace(repo), item = ws.proposals.find(p => p.id === later.id)!
  assert.equal('brand' in systemAt(ws.system, ws.proposals, item).tokens, false)
  assert.equal('brand' in systemAt(ws.system, ws.proposals, item, true).tokens, true)
})

test('Import from code reads every stylesheet, keeps the leading file’s value for a token two files define, and remembers each token’s file', () => {
  const repo = shadcnRepo('files')
  writeFileSync(join(repo.path, 'app/brand.css'), ':root { --brand: #ff5500; --background: #000000; }\n')
  store.rememberRepo(repo)
  const found = adopt.scan(repo)
  assert.equal(found.file, 'app/globals.css')
  // The other files read are the dialog's folded row, not a list in the sentence (build questions, 13 Dec 16:57)
  assert.deepEqual(found.files, ['app/brand.css'])
  assert.doesNotMatch(found.summary!, /brand\.css/)
  const run = adopt.startImport(repo)
  assert.deepEqual(run.steps.filter(s => s.text.startsWith('Read ')).map(s => [s.text, s.value]), [['Read app/globals.css', '31 colors'], ['Read app/brand.css', '1 color']])
  assert.deepEqual(run.source.files, ['app/globals.css', 'app/brand.css'])
  assert.equal(run.source.from!.brand, 'app/brand.css')
  assert.equal(run.source.from!.background, 'app/globals.css')
  const proposal = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
  const background = proposal.changes.find(c => c.id === 'background') as { value: { value: unknown } }
  assert.notDeepEqual(background.value.value, { colorSpace: 'srgb', components: [0, 0, 0] })
  const detail = adopt.importDetail(repo)!
  assert.equal(detail.areas.flatMap(a => a.rows).find(r => r.key === 'brand')!.file, 'app/brand.css')
  adopt.stopImport(repo)
})

test('a tokens file leads over a stylesheet made from it: its values win', () => {
  const repo = shadcnRepo('source')
  writeFileSync(join(repo.path, 'tokens.json'), JSON.stringify({ color: { $type: 'color', brand: { $value: '#ff5500' } } }))
  writeFileSync(join(repo.path, 'app/generated.css'), ':root { --color-brand: #000000; --color-extra: #00ff00; }\n')
  store.rememberRepo(repo)
  const run = adopt.startImport(repo)
  assert.equal(run.source.file, 'tokens.json')
  assert.equal(run.source.from!['color.brand'], 'tokens.json')
  assert.equal(run.source.from!['color.extra'], 'app/generated.css')
  adopt.stopImport(repo)
})

test('Import from code: packages not installed are installed first, after asking; a dev script that fails keeps its output', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, async () => {
  const { managerOf } = await import('../server/capture.ts')
  // A stand-in package manager: install makes node_modules (or fails when asked to); run prints what a missing vite prints
  const bin = join(root, 'bin-pnpm')
  mkdirSync(bin)
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh
if [ "$1" = "install" ]; then
  if [ -f fail-install ]; then echo "ERR_PNPM_FETCH_404 GET https://registry.npmjs.org/nope: Not Found - 404" >&2; exit 1; fi
  mkdir -p node_modules; echo "Done in 1s"; exit 0
fi
echo "> sds@0.1.0 app:dev"; echo "sh: vite: command not found" >&2; exit 127
`, { mode: 0o755 })
  const path = process.env.PATH
  process.env.PATH = bin + delimiter + path
  try {
    const dir = join(root, 'sds-install')
    mkdirSync(join(dir, 'app'), { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
    copyFileSync(new URL('./fixtures/shadcn/globals.css', import.meta.url), join(dir, 'app/globals.css'))
    // package.json's packageManager wins over a lockfile
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'sds', packageManager: 'pnpm@9.15.0', scripts: { 'app:dev': 'vite' } }))
    writeFileSync(join(dir, 'yarn.lock'), '')
    const repo = store.getRepo(dir)
    assert.equal(managerOf(repo, { packageManager: 'pnpm@9.15.0' }), 'pnpm')
    assert.equal(managerOf(repo, {}), 'yarn')
    const wait = async (status: string) => { for (let i = 0; i < 600 && adopt.importRun(repo)?.status !== status; i++) await new Promise(done => setTimeout(done, 50)); return adopt.importRun(repo)! }
    // The same ask-before-running card names the install first, even for a project that said don't ask again
    const asked = adopt.startImport(repo)
    assert.equal(asked.status, 'asking')
    // The time beside Declar's name stops where it stopped to ask, not while the person decides (sc-adopt-permission: "9s")
    assert.ok(asked.finished)
    assert.equal(asked.install, 'pnpm install')
    assert.equal(asked.command, 'pnpm run app:dev')
    // The install fails: the run line is the install and its last error line
    writeFileSync(join(dir, 'fail-install'), '')
    adopt.answerImport(repo, { choice: 'run', script: 'app:dev', remember: true })
    let run = await wait('wont-start')
    assert.deepEqual(run.steps.at(-1), { text: 'pnpm install', value: 'ERR_PNPM_FETCH_404 GET https://registry.npmjs.org/nope: Not Found - 404', bad: true })
    assert.equal(run.install, 'pnpm install')
    assert.match(run.output!, /ERR_PNPM_FETCH_404/)
    // Try again: the install works, then the dev script fails as a missing vite does
    rmSync(join(dir, 'fail-install'))
    adopt.answerImport(repo, { choice: 'run', script: 'app:dev' })
    run = await wait('wont-start')
    assert.deepEqual(run.steps.slice(-2), [{ text: 'Installed the app’s packages', value: 'pnpm install' }, { text: 'pnpm run app:dev', value: 'sh: vite: command not found', bad: true }])
    assert.equal(run.install, undefined)
    assert.match(run.output!, /> sds@0\.1\.0 app:dev\nsh: vite: command not found/)
    assert.ok(run.finished && Date.parse(run.finished) >= Date.parse(run.started))  // sc-adopt-wont-start: "22s", fixed
    adopt.answerImport(repo, { choice: 'skip' })
  } finally { process.env.PATH = path }
})

// ---------- Usability capture-9879839: install, capture files, merge questions, Figma names, Capture again
test('Packages that go missing after the ask are never installed without the install card', () => {
  const repo = shadcnRepo('install-late')
  mkdirSync(join(repo.path, 'node_modules'))
  const asked = adopt.startImport(repo)
  // Installed when the card was made: it offers only the run
  assert.equal(asked.install, undefined)
  rmSync(join(repo.path, 'node_modules'), { recursive: true })
  // Run, with the packages gone now: Declar asks again with the install named, and installs nothing
  const run = adopt.answerImport(repo, { choice: 'run' })
  assert.equal(run.status, 'asking')
  assert.equal(run.ask, 'run')
  assert.equal(run.install, 'npm install')
  assert.ok(!run.steps.some(step => step.text === 'Installed the app’s packages'))
  adopt.answerImport(repo, { choice: 'skip' })
})

test('Capture files are named with a safe slug of the mode, which the capture route accepts', () => {
  for (const [mode, slug] of [['sds_light', 'sds-light'], ['SDS Light', 'sds-light'], ['Dark', 'dark'], ['../x', 'x']]) {
    assert.equal(adopt.modeSlug(mode), slug)
    assert.match('p0-' + adopt.modeSlug(mode) + '.png', /^[a-z0-9-]+\.png$/)
  }
})

test('An import never asks to merge near-identical colors: both stay (D072)', () => {
  const repo = shadcnRepo('near')
  writeFileSync(join(repo.path, 'app/globals.css'), ':root { --slate-100: #f3f3f3; --brand-100: #f5f5f5; --ink: #111111; }\n')
  const run = adopt.startImport(repo)
  assert.ok(!run.questions.some(q => q.id.startsWith('merge:')))
  const ids = run.changes.filter(c => c.kind === 'token').map(c => c.id)
  assert.ok(ids.includes('slate.100') && ids.includes('brand.100'))
  adopt.answerImport(repo, { choice: 'skip' })
})

test('Import from code onto a system from the .fig reads the code in the system’s names (D089): modes and Figma ids', () => {
  const fixtures = new URL('./fixtures/figma/', import.meta.url)
  const path = join(root, 'sds-code')
  mkdirSync(join(path, 'scripts/tokens'), { recursive: true })
  git(path, 'init', '-b', 'main')
  copyFileSync(new URL('sds/tokens.json', fixtures), join(path, 'scripts/tokens/tokens.json'))
  writeFileSync(join(path, 'package.json'), '{"name":"sds"}')
  const repo = store.getRepo(path)
  const sds = readFileSync(new URL('sds-fig/simple-design-system-community.fig', fixtures)).toString('base64')
  return import('../server/figma.ts').then(async ({ startUpload, answerUpload }) => {
    const fig = startUpload(repo, [{ name: 'sds.fig', path: 'sds.fig', data: sds }], 'claude', 'T').proposal
    for (const ask of fig.origin?.kind === 'figma' ? fig.origin.asks : []) answerUpload(repo, fig.id, ask, ask === 'modes' ? 'all' : 'keep')
    const system = store.decideProposal(repo, fig.id, 'apply').system
    // It used to stop on "Two modes share the name sds_light"
    const run = adopt.startImport(repo)
    const modes = run.changes.find(c => c.kind === 'modes')?.value as string[] | undefined
    assert.deepEqual(modes?.slice(0, 2), ['SDS Light', 'SDS Dark'])
    const tokens = run.changes.filter(c => c.kind === 'token')
    assert.ok(tokens.length > 300)
    assert.equal(tokens.filter(c => !(c.id in system.tokens)).length, 0)
    // D091 rule 4 on this path too (usability modeclash-6304973): of the 326 tokens the system has, 6 change value, 129 only
    // gain a brand_b_light value, and the rest only gain metadata (a Figma id), which is no change at all
    assert.ok(run.summary.includes(' 326 of them are already tokens: 191 match, 6 get new values, 129 get a brand_b_light value. '), run.summary)
    assert.doesNotMatch(run.summary, /unread|mode list/)
    const detail = adopt.importDetail(repo)!
    assert.deepEqual([detail.counts.changedColors, detail.counts.modeColors, detail.newModes], [6, 129, ['brand_b_light']])
    // Rows: only the 6 real changes say "changes"; metadata-only tokens are no row (this repo has no CSS, so nothing is new)
    const rows = detail.areas.flatMap(area => area.rows)
    assert.deepEqual([rows.filter(row => row.status === 'changed').length, rows.filter(row => row.status === 'mode').length, rows.filter(row => row.status === 'new').length], [6, 129, 0])
    adopt.answerImport(repo, { choice: 'skip' })
    // The version line and totals cards state the system after apply (sc-adopt-proposal-ready), not the 135 colors touched
    const { totalsAfter } = await import('../src/app/model.ts')
    const proposal = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
    assert.deepEqual(totalsAfter(store.readSystem(repo).system, proposal, store.workspace(repo).proposals), { colors: 236, typography: 38, radius: 6 })
    // Declar's message is written from its facts each time it is read: a run and a thread saved in earlier words read in today's
    const { summaryText } = await import('../shared/changes.ts')
    const today = summaryText(adopt.importRun(repo)!.facts!)
    assert.equal(adopt.importRun(repo)!.summary, today)
    const file = join(store.dataDir(repo), 'import.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), summary: 'The change replaces 6 with new values.' }))
    assert.equal(adopt.importRun(repo)!.summary, today)
    const thread = store.threads(repo).find(t => t.id === run.thread)!
    assert.equal(thread.messages.find(m => m.role === 'assistant')!.text, today)
  })
})

test('Capture again only recaptures: the import’s conversation stays as it was, and one line goes to the open conversation', async () => {
  const { createServer } = await import('node:http')
  let about = 'About'
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url === '/about' ? `<h1>${about}</h1>` : '<h1>Home</h1><a href="/about">About</a>')
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const url = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/'
  try {
    const repo = shadcnRepo('again')
    const wait = async () => { for (let i = 0; i < 2400 && !['done', 'stopped', 'wont-start', 'asking'].includes(adopt.importRun(repo)!.status); i++) await new Promise(done => setTimeout(done, 50)); return adopt.importRun(repo)! }
    adopt.startImport(repo)
    adopt.answerImport(repo, { choice: 'url', url })
    const first = await wait()
    assert.equal(first.status, 'done')
    // Every page in both modes; Screens lists each page once and the first page's Dark, so the counts below stay 3
    assert.deepEqual(first.captures.map(c => [c.id, c.status, !!c.beside]), [['p0-light', 'done', false], ['p1-light', 'done', false], ['p0-dark', 'done', false], ['p1-dark', 'done', true]])
    assert.deepEqual([first.captures[3].mode, first.captures[3].path, first.captures[3].name], ['Dark', '/about', 'About, Dark'])
    // Two pages: Home in Dark is Home (24 Dec)
    assert.equal(first.steps.find(step => step.text.startsWith('Captured '))!.text, 'Captured 2 pages')
    // A page's Dark beside its Light is never reviewed on its own
    const { reviewOf, approveAll } = await import('../server/review.ts')
    approveAll(repo, first.captures)
    assert.deepEqual(Object.keys(reviewOf(repo, first.captures).states).sort(), ['p0-dark', 'p0-light', 'p1-light'])
    assert.deepEqual(reviewOf(repo, first.captures).gone, [])
    // One page captured again takes its Dark again too, and nothing else
    const was = (id: string, run: typeof first) => run.captures.find(c => c.id === id)!.at
    adopt.retryCapture(repo, 'p1-light')
    const once = await wait()
    assert.deepEqual(['p0-light', 'p1-light', 'p0-dark', 'p1-dark'].map(id => was(id, once) !== was(id, first)), [false, true, false, true])
    writeFileSync(join(repo.path, '.declar', 'review.json'), JSON.stringify({ version: 1, screens: [] }))
    const importThread = store.threads(repo).find(t => t.id === first.thread)!
    const other = { id: crypto.randomUUID(), title: 'Colors', provider: 'claude' as const, created: new Date().toISOString(), messages: [{ role: 'user' as const, text: 'Hi.' }] }
    store.saveThread(repo, other)
    // The About page changes; Capture again from the open conversation
    about = 'About us'
    adopt.captureAgain(repo, other.id)
    const again = await wait()
    assert.equal(again.status, 'done')
    assert.equal(again.recapture!.thread, other.id)
    assert.equal(again.recapture!.line, 'Captured 2 screens again · 1 looks different')
    assert.deepEqual(store.threads(repo).find(t => t.id === other.id)!.messages.at(-1), { role: 'assistant', text: 'Captured 2 screens again · 1 looks different', proposals: [] })
    // The import's conversation: no new message, and its run as it was
    assert.equal(store.threads(repo).find(t => t.id === first.thread)!.messages.length, importThread.messages.length)
    assert.deepEqual([again.recapture!.history.steps, again.recapture!.history.finished], [once.steps, once.finished])
    // Nothing changed: none
    adopt.captureAgain(repo, other.id)
    assert.equal((await wait()).recapture!.line, 'Captured 2 screens again · none changed')
  } finally { server.close() }
})

test('D092: an SDS import asks no merge questions on any path; near-identical values come in as they are', async () => {
  const { startUpload } = await import('../server/figma.ts')
  const fixtures = new URL('./fixtures/figma/', import.meta.url)
  const merge = /near-identical|merge|Point .+ at /i
  // Import from code: SDS's tokens file (slate.100 #F3F3F3 and brand.100 #F5F5F5 among them), on its own
  const path = join(root, 'sds-d092')
  mkdirSync(join(path, 'scripts/tokens'), { recursive: true })
  git(path, 'init', '-b', 'main')
  copyFileSync(new URL('sds/tokens.json', fixtures), join(path, 'scripts/tokens/tokens.json'))
  writeFileSync(join(path, 'package.json'), '{"name":"sds"}')
  const code = store.getRepo(path)
  const run = adopt.startImport(code)
  assert.ok(!run.questions.some(q => merge.test(q.text) || q.options.some(o => merge.test(o.label))), JSON.stringify(run.questions.map(q => q.text)))
  const ids = run.changes.filter(c => c.kind === 'token').map(c => c.id)
  assert.ok(ids.includes('color_primitives.slate.100') && ids.includes('color_primitives.brand.100'))
  adopt.answerImport(code, { choice: 'skip' })
  // Figma: the tokens file and the .fig ask only about modes and hidden variables
  for (const [name, file] of [['tokens.json', 'sds/tokens.json'], ['sds.fig', 'sds-fig/simple-design-system-community.fig']]) {
    const dir = join(root, 'sds-d092-' + name.replace('.', '-'))
    mkdirSync(dir)
    git(dir, 'init', '-b', 'main')
    const repo = store.getRepo(dir)
    const proposal = startUpload(repo, [{ name, path: name, data: readFileSync(new URL(file, fixtures)).toString('base64') }], 'claude', 'T').proposal
    const asks = proposal.origin?.kind === 'figma' ? proposal.origin.asks : []
    assert.ok(asks.every(ask => ask === 'modes' || ask === 'hidden'), name + ': ' + asks.join(', '))
  }
})

test('Capture again on phone is the icon alone, and keeps its name for assistive tech', () => {
  const source = readFileSync(new URL('../src/app/adopt.tsx', import.meta.url), 'utf8')
  const button = source.match(/<button className="d-btn" aria-label="Capture again"[^>]*>.*?<\/button>/)?.[0]
  assert.ok(button, 'the Screens toolbar button carries aria-label="Capture again"')
  // The label sits in .lt, which the phone toolbar hides (areas.css), as the other toolbar buttons
  assert.match(button!, /<span className="lt">Capture again<\/span>/)
  assert.match(readFileSync(new URL('../src/app/areas.css', import.meta.url), 'utf8'), /\.phone \.d-tbar \.d-btn \.lt \{ display: none; \}/)
})

test('One count for an import, in founder words: card, page and message agree on figma/sds (capture-6304973)', async () => {
  const { importCounts, importLine } = await import('../shared/changes.ts')
  const path = join(root, 'sds-counts')
  mkdirSync(join(path, 'scripts/tokens'), { recursive: true })
  mkdirSync(join(path, 'src'))
  git(path, 'init', '-b', 'main')
  copyFileSync(new URL('./fixtures/figma/sds/tokens.json', import.meta.url), join(path, 'scripts/tokens/tokens.json'))
  // SDS's own stylesheet writes 16px, which its type scale holds (typography_primitives.scale-03)
  writeFileSync(join(path, 'src/theme.css'), ':root { --sds-typography-scale-03: 1rem; }\n')
  writeFileSync(join(path, 'src/index.css'), 'html { font-size: 16px; }\nh1 { font-size: 13px; }\n')
  writeFileSync(join(path, 'package.json'), '{"name":"sds"}')
  const repo = store.getRepo(path)
  const run = adopt.startImport(repo)
  const proposal = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
  // 326 tokens + 11 kept whole = 337 variables; brand.default's brand_b_light kept as written is part of its token
  assert.deepEqual(importCounts(proposal.changes), { tokens: 326, kept: 11, total: 337, modes: 3, components: 0 })
  assert.equal(importLine(proposal.changes), '337 from the file · 326 tokens · 11 kept as written · 3 modes')
  // Design's words for the Add answer (design questions on 02fd62c), word for word
  const adoptSource = readFileSync(new URL('../src/app/adopt.tsx', import.meta.url), 'utf8')
  assert.ok(adoptSource.includes("'Added. ' + q.mode + ' is a new mode, with values for ' + plural(q.values!, 'token')"))
  assert.match(run.summary, / 11 values Declar can’t read yet come in as written\./)
  // Only the size no type token holds is asked about, in the singular
  const question = run.questions.find(q => q.kind === 'fontsize')!
  assert.equal(question.text, 'Your CSS writes out 1 font size, 13px, and the system has no type token for it.')
  adopt.answerImport(repo, { choice: 'skip' })
  // Check reports the 16px against the token that holds it, with the code's own variable
  const system = applyChanges(store.readSystem(repo).system, proposal.changes)
  const files = ['src/theme.css', 'src/index.css'].map(file => ({ path: file, text: readFileSync(join(path, file), 'utf8') }))
  const found = check(system, files).findings.find(f => f.kind === 'hard-coded' && f.literal === '16px')!
  assert.equal(found.title, '16px written out where typography_primitives.scale-03 fits')
  assert.equal(found.places![0].after, 'html { font-size: var(--sds-typography-scale-03); }')
})

test('The SDS code import over its own .fig system reads design’s line and summary word for word (02fd62c labels)', async () => {
  const { importLine } = await import('../shared/changes.ts')
  const path = join(root, 'sds-words')
  mkdirSync(join(path, 'scripts/tokens'), { recursive: true })
  git(path, 'init', '-b', 'main')
  copyFileSync(new URL('./fixtures/figma/sds/tokens.json', import.meta.url), join(path, 'scripts/tokens/tokens.json'))
  writeFileSync(join(path, 'package.json'), '{"name":"sds"}')
  const repo = store.getRepo(path)
  const run = adopt.startImport(repo)
  const proposal = store.workspace(repo).proposals.find(p => p.id === run.proposal)!
  assert.equal(importLine(proposal.changes), '337 from the file · 326 tokens · 11 kept as written · 3 modes')
  adopt.answerImport(repo, { choice: 'skip' })
})

test('Two states are never duplicates: a state word in the name is part of the match (PRD section 2, under D092)', async () => {
  const { stateOf } = await import('../shared/check.ts')
  assert.deepEqual(['colorBrandBackgroundHover', 'button.bg.PRESSED', 'bgColor-disabled', 'link-visited', 'colorBrandStroke2Contrast', 'restaurant.bg'].map(stateOf), ['hover', 'pressed', 'disabled', 'visited', '', ''])
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const system = validateSystem({ ...emptySystem('States'), tokens: {
    colorBrandBackgroundHover: color('#115ea3'), colorBrandBackgroundPressed: color('#115ea3'),
    colorNeutralBackground1Hover: color('#f5f5f5'), colorNeutralBackground2Hover: color('#f5f5f5'),
    colorNeutralBackground3: color('#ebebeb'), colorNeutralBackground4: color('#ebebeb') } })
  const pairs = check(system, []).findings.filter(f => f.kind === 'duplicate').map(f => [f.token, ...f.tokens!].sort().join(' '))
  assert.deepEqual(pairs.sort(), ['colorNeutralBackground1Hover colorNeutralBackground2Hover', 'colorNeutralBackground3 colorNeutralBackground4'])
})

test('Two axes are never duplicates, and in Radius and borders a radius never matches a line width (PRD section 2)', async () => {
  const { axisOf, lineKindOf } = await import('../shared/check.ts')
  assert.deepEqual(['spacingVerticalS', 'spacingHorizontalS', 'paddingX', 'space.y.2', 'margin-inline', 'blockSize', 'box', 'shadow.xy', 'yellow.500', 'gap'].map(axisOf),
    ['vertical', 'horizontal', 'horizontal', 'vertical', 'horizontal', 'vertical', '', '', '', ''])
  // The logical axes match their physical names: paddingInline is horizontal, paddingBlock vertical
  assert.equal(axisOf('paddingInline'), axisOf('spacingHorizontalM'))
  assert.equal(axisOf('paddingBlock'), axisOf('spacingVerticalM'))
  assert.notEqual(axisOf('paddingInline'), axisOf('paddingBlock'))
  assert.deepEqual(['borderRadiusSmall', 'radii.md', 'rounded-lg', 'corner.s', 'strokeWidthThick', 'borderWidth', 'outline.focus', 'border.muted', 'widthScreen'].map(key => lineKindOf(key, 'Radius and borders')),
    ['radius', 'radius', 'radius', 'radius', 'line', 'line', 'line', '', 'line'])
  assert.equal(lineKindOf('strokeWidthThick', 'Spacing'), '')
  const px = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' } })
  const system = validateSystem({ ...emptySystem('Axes'), tokens: {
    spacingVerticalS: px(8), spacingHorizontalS: px(8), paddingX: px(12), spacingHorizontalM: px(12),
    borderRadiusSmall: px(2), strokeWidthThick: px(2), borderRadiusMedium: px(4), borderRadiusLarge: px(4) } })
  const pairs = check(system, []).findings.filter(f => f.kind === 'duplicate').map(f => [f.token, ...f.tokens!].sort().join(' ')).sort()
  // Same axis (x is horizontal) and two radii still match; vertical vs horizontal and radius vs stroke width don't
  assert.deepEqual(pairs, ['borderRadiusLarge borderRadiusMedium', 'paddingX spacingHorizontalM'])
})

test('D111: a draft Declar made fixes its own contrast before it shows; a pair with no passing step stays', async () => {
  const { fixDraftContrast } = await import('../shared/check.ts')
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const alias = (to: string) => ({ type: 'color', value: '{' + to + '}' })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  // A pair at 1.05, as near the 1.0 seen on 15 Dec as Check pairs (a token at the page's own value isn't paired)
  const changes = [token('color.gray.50', color('#fafafa')), token('color.gray.100', color('#f4f4f4')), token('color.gray.500', color('#737373')), token('color.gray.900', color('#171717')),
    token('surface.page', alias('color.gray.50')), token('ink.default', alias('color.gray.900')), token('ink.muted', alias('color.gray.100'))] as Parameters<typeof fixDraftContrast>[1]
  const contrastIn = (list: typeof changes) => check(applyChanges(emptySystem('Draft'), list), []).findings.filter(f => f.kind === 'contrast')
  assert.ok(contrastIn(changes).length > 0)
  const fixed = fixDraftContrast(emptySystem('Draft'), changes)
  assert.deepEqual(contrastIn(fixed), [])
  // Still one change per token, ink.muted now at a step of its own scale that reads on the page
  assert.equal(fixed.length, changes.length)
  assert.match(JSON.stringify(fixed.find(c => c.id === 'ink.muted')!.value), /\{color\.gray\.(500|900)\}/)
  // A value written out has no step to move to: it stays, and Check reports it as today
  const written = [...changes.filter(c => c.id !== 'ink.muted'), token('ink.muted', color('#fbfbfb'))] as typeof changes
  assert.deepEqual(fixDraftContrast(emptySystem('Draft'), written), written)
  assert.ok(contrastIn(written).length > 0)
})

// card 20 Dec (round 5, Lena): one color asked for came back with seven text colors that already failed before it
test('D111: a change fixes only the pairs it makes fail; a pair that already failed stays for Check', async () => {
  const { fixDraftContrast } = await import('../shared/check.ts')
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const alias = (to: string) => ({ type: 'color', value: '{' + to + '}' })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  const base = [token('color.gray.50', color('#fafafa')), token('color.gray.100', color('#f4f4f4')), token('color.gray.500', color('#737373')), token('color.gray.900', color('#171717')),
    token('surface.page', alias('color.gray.50')), token('ink.default', alias('color.gray.900')), token('ink.muted', alias('color.gray.100'))] as Parameters<typeof fixDraftContrast>[1]
  const system = applyChanges(emptySystem('App'), base)
  assert.ok(check(system, []).findings.some(f => f.kind === 'contrast' && f.token === 'ink.muted'))
  // A change to the brand, unrelated to ink.muted on the page: it comes back as asked
  const change = [token('brand.default', color('#e4572e'))] as typeof base
  assert.deepEqual(fixDraftContrast(system, change), change)
  // A change that makes a pair fail still gets its fix: ink.default moved onto a step that no longer reads
  const breaking = [token('color.gray.900', color('#f0f0f0'))] as typeof base
  assert.ok(fixDraftContrast(system, breaking).length > 1 || JSON.stringify(fixDraftContrast(system, breaking)) !== JSON.stringify(breaking))
  // The draft writes that token's own stylesheet line too: the system keeps what the line says, and Check reports the pair
  const faint = [token('ink.default', alias('color.gray.100'))] as typeof base
  assert.notDeepEqual(fixDraftContrast(system, faint), faint)
  const both = [...faint, { kind: 'code' as const, id: 'app.css', value: { edits: [{ line: 2, before: '  --ink-default: var(--color-gray-900);', after: '  --ink-default: var(--color-gray-100);' }] } }]
  assert.deepEqual(fixDraftContrast(system, both), both)
})

// QA 17 Dec: a from-scratch draft's feedback.error-surface was paired as text on the surfaces (1.0 and 1.1 below 4.5),
// so its fix left contrast findings right after Apply. A feedback token named surface, background, fill or container is a fill.
test('D111: a feedback surface, background, fill or container is a fill, so a fresh draft leaves no contrast findings', async () => {
  const { fixDraftContrast } = await import('../shared/check.ts')
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  const changes = [token('surface.canvas', color('#ffffff')), token('surface.subtle', color('#f5f5f5')), token('ink.primary', color('#171717')),
    token('feedback.error', color('#b42318')), token('feedback.error-surface', color('#fdecea')), token('feedback.success-background', color('#eaf6ee')),
    token('feedback.warning-fill', color('#fff4e0')), token('feedback.info-container', color('#eaf1fd'))] as Parameters<typeof fixDraftContrast>[1]
  const contrastIn = (list: typeof changes) => check(applyChanges(emptySystem('Draft'), list), []).findings.filter(f => f.kind === 'contrast')
  assert.deepEqual(contrastIn(fixDraftContrast(emptySystem('Draft'), changes)).map(f => f.title), [])
})

test('D111 follow-up: muted keeps its value when its only passing step is the one primary text uses', async () => {
  const { fixDraftContrast } = await import('../shared/check.ts')
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const alias = (to: string) => ({ type: 'color', value: '{' + to + '}' })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  // gray.900 is the only step that reads on the page, and ink.default is already there
  const changes = [token('color.gray.50', color('#fafafa')), token('color.gray.100', color('#f4f4f4')), token('color.gray.900', color('#171717')),
    token('surface.page', alias('color.gray.50')), token('ink.default', alias('color.gray.900')), token('ink.muted', alias('color.gray.100'))] as Parameters<typeof fixDraftContrast>[1]
  assert.deepEqual(fixDraftContrast(emptySystem('Draft'), changes), changes)
  // Check still reports the pair, as when no step passes
  assert.ok(check(applyChanges(emptySystem('Draft'), changes), []).findings.some(f => f.kind === 'contrast' && f.token === 'ink.muted'))
})

// sc-code-import-monorepo, sc-adopt-permission-monorepo, sc-adopt-proposal-monorepo: a workspace repo's app styles sit in
// apps/web; Import from code reads them there and runs the root's dev script
test('Import from code reads a monorepo app’s styles and asks to run the root dev script', () => {
  const path = join(root, 'shop')
  mkdirSync(join(path, 'apps/web/app'), { recursive: true }); mkdirSync(join(path, 'packages/ui/src'), { recursive: true })
  git(path, 'init', '-b', 'main')
  writeFileSync(join(path, 'apps/web/app/globals.css'), globals)
  writeFileSync(join(path, 'packages/ui/src/button.tsx'), 'export const Button = () => <button className="btn" />\n')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'shop', private: true, workspaces: ['apps/*', 'packages/*'], scripts: { dev: 'turbo dev' } }))
  writeFileSync(join(path, 'apps/web/package.json'), JSON.stringify({ name: 'web', scripts: { dev: 'next dev' } }))
  const repo = store.getRepo(path)
  store.rememberRepo(repo)
  const found = adopt.scan(repo)
  assert.equal(found.file, 'apps/web/app/globals.css')
  assert.deepEqual(found.modes, ['Light', 'Dark'])
  assert.equal(found.dev, 'npm run dev')
})

test('Fix all drafts one change for every finding with one fix, grouped by area, and leaves the type scale to the person (D112)', () => {
  const system = shadcnSystem()
  const result = check(system, [{ path: 'app/globals.css', text: globals }, { path: 'app/app.css', text: appCss }])
  const one = result.findings.filter(f => f.kind !== 'type-scale' && !f.asks && fixFor(system, f))
  const all = fixAllDraft(system, result.findings, 1)
  assert.equal(all.draft.title, 'Fix ' + one.length + (one.length === 1 ? ' finding' : ' findings'))
  assert.equal(all.origin.areas.reduce((n, a) => n + a.findings.length, 0), one.length)
  assert.equal(all.left.length, result.findings.length - one.length)
  // Two fixes on one file are one code change; two on one line are one edit with both replacements
  const code = all.draft.changes.filter(c => c.kind === 'code')
  assert.equal(new Set(code.map(c => c.id)).size, code.length)
  // The areas' lines add up to the change's lines
  assert.equal(all.origin.areas.reduce((n, a) => n + a.lines, 0), all.origin.lines)
  const after = applyChanges(system, all.draft.changes)
  assert.ok(after)
  // One area: "Fix N Color findings", and only that area
  const color = fixAllDraft(system, result.findings.filter(f => f.area === 'Color'), 1, 'Color')
  assert.match(color.draft.title, /^Fix \d+ Color findings?$/)
  assert.deepEqual(color.origin.areas.map(a => a.area), color.origin.areas.length ? ['Color'] : [])
})

test('Fix all says what it does in words: what looks the same, which components leave, and what is left with its choice (sc-fix-all)', () => {
  const color = (l: string, d: string) => ({ type: 'color' as const, value: l, modes: { Dark: d } })
  const system = { version: 2, name: 'x', description: '', modes: ['Light', 'Dark'], guidelines: {}, components: { a: { name: 'Badge' }, b: { name: 'Table' } }, tokens: { 'type.code': color('#111111', '#EEEEEE'), 'type.label-strong': color('#111111', '#EEEEEE'), 'ink.4': color('#BBBBBB', '#444444') } } as unknown as System
  const findings = [
    { id: '1', kind: 'duplicate', area: 'Typography', title: 'Same value twice', sub: '', token: 'type.code', tokens: ['type.label-strong'] },
    { id: '2', kind: 'missing-source', area: 'Components', title: 'Badge has no file', sub: '', component: 'a' }, { id: '3', kind: 'missing-source', area: 'Components', title: 'Table has no file', sub: '', component: 'b' },
    { id: '4', kind: 'contrast', area: 'Contrast', title: 'Faint', sub: '', token: 'ink.4', asks: true, pairs: [{ fg: 'ink.4', bg: 'x', mode: 'Light', ratio: 2, needs: 4.5 }, { fg: 'ink.4', bg: 'x', mode: 'Dark', ratio: 2, needs: 4.5 }] }
  ] as unknown as Finding[]
  const { draft, origin } = fixAllDraft(system, findings, 1)
  assert.equal(draft.rationale, 'This fixes 3 of the 4 findings. Nothing looks different in your app.')
  assert.deepEqual(origin.areas.map(a => a.sub), ['type.label-strong follows type.code, the same value', '2 components leave the system: their file is gone'])
  assert.deepEqual([origin.tokens, origin.components, origin.lines], [1, 2, 0])
  assert.deepEqual(origin.left, [{ id: '4', area: 'Contrast', title: 'ink.4 is too faint to read', sub: 'In Light and Dark. Fine if it’s only for disabled text' }])
  assert.equal(fixFor(system, findings[0])!.rationale, 'Nothing looks different. type.label-strong and type.code hold the same value today. After this, type.label-strong follows type.code, so you change both in one place.')
  assert.equal(fixFor(system, { ...findings[0], kind: 'unused', tokens: ['ink.4', 'type.code'] })!.rationale, 'Nothing looks different. No code reads these tokens and no other token uses them, so they can go.')
})

test('Fix all on a repo: one pending change, the turn in Check’s conversation, and the rows read Review fix (D112)', async () => {
  const repo = shadcnRepo('fixall')
  store.rememberRepo(repo)
  store.decideProposal(repo, adopt.adopt(repo, 'Declar').id, 'apply')
  const run = runCheck(repo, { thread: true })
  const { fixAll } = await import('../server/check.ts')
  const { proposal } = fixAll(repo)
  assert.ok(proposal)
  assert.equal(proposal.status, 'pending')
  assert.equal(proposal.origin?.kind, 'check')
  const thread = store.threads(repo).find(t => t.id === run.thread)!
  const [ask, reply] = thread.messages.slice(-2)
  assert.equal(ask.text, 'Fix all ' + run.findings.length + (run.findings.length === 1 ? ' finding.' : ' findings.'))
  assert.deepEqual(reply.proposals, [proposal.id])
  const again = runCheck(repo)
  const fixed = proposal.origin!.kind === 'check' ? proposal.origin!.areas.flatMap(a => a.findings.map(f => f.id)) : []
  assert.ok(again.findings.filter(f => fixed.includes(f.id)).every(f => f.fixedBy === proposal.id))
})

test('Check against the last check in its conversation (build questions 16 Dec 13:05): same, fixed, new, both, clean', async () => {
  const { sinceLast, checkReply } = await import('../shared/check-run.ts')
  const f = (id: string) => ({ id, kind: 'duplicate', area: 'Color', title: id, sub: '' })
  const run = (...ids: string[]) => ({ findings: ids.map(f), clean: [], modes: [], tokens: 3, files: 1 }) as never
  assert.equal(sinceLast(run('a', 'b', 'c', 'd'), run('a', 'b', 'c', 'd'))!.same, 'Same 4 findings as the last check. Nothing changed since.')
  assert.equal(sinceLast(run('a'), run('a'))!.same, 'Same 1 finding as the last check. Nothing changed since.')
  assert.equal(sinceLast(run('a', 'b', 'c'), run('a', 'b', 'c', 'd'))!.lead, '1 fixed since the last check, 3 left.')
  assert.equal(sinceLast(run('a', 'b', 'c'), run('a'))!.lead, '2 new since the last check.')
  assert.equal(sinceLast(run('a', 'c', 'd'), run('a', 'b'))!.lead, '1 fixed and 2 new since the last check.')
  assert.equal(sinceLast(run(), run('a')), undefined)
  assert.equal(sinceLast(run('a'), undefined), undefined)
  assert.equal(checkReply(run('a', 'b', 'c', 'd'), run('a', 'b', 'c', 'd')).text, 'Same 4 findings as the last check. Nothing changed since.')
  assert.match(checkReply(run('a', 'b', 'c'), run('a')).text, /^2 new since the last check\. 3 findings/)
})

test('Projects from older builds: one-ask Check conversations fold into the Check conversation, oldest first (coordinator 16 Dec 13:01)', () => {
  const repo = shadcnRepo('fold')
  const pair = (at: string, text: string) => ({ id: crypto.randomUUID(), title: 'Check the system', provider: 'claude' as const, created: at, messages: [{ role: 'user' as const, text: 'Check the system.' }, { role: 'assistant' as const, text }] })
  const a = pair('2026-12-16T11:30:00.000Z', 'one'), b = pair('2026-12-16T11:31:00.000Z', 'two')
  const main = { ...pair('2026-12-16T11:56:00.000Z', 'three'), messages: [...pair('', 'three').messages, { role: 'user' as const, text: 'Check the system.' }, { role: 'assistant' as const, text: 'four' }] }
  const other = { id: crypto.randomUUID(), title: 'Colors', provider: 'claude' as const, created: '2026-12-16T11:40:00.000Z', messages: [{ role: 'user' as const, text: 'Hi.' }] }
  for (const t of [a, b, other, main]) store.saveThread(repo, t)
  store.foldCheckThreads(repo, main.id)
  const left = store.threads(repo)
  assert.deepEqual(left.filter(t => t.title === 'Check the system').map(t => t.id), [main.id])
  assert.deepEqual(left.find(t => t.id === main.id)!.messages.filter(m => m.role === 'assistant').map(m => m.text), ['one', 'two', 'three', 'four'])
  assert.ok(left.some(t => t.id === other.id))
  store.foldCheckThreads(repo, main.id)
  assert.equal(store.threads(repo).find(t => t.id === main.id)!.messages.length, 8)
})

test('One status line for every change (card 16 Dec 13:45): what it touches, then by who, when', async () => {
  const { changeTail } = await import('../shared/changes.ts')
  assert.equal(changeTail('9 tokens, 1,188 lines of code', 'Declar', 'just now'), '9 tokens, 1,188 lines of code · by Declar, just now')
  assert.equal(changeTail('484 tokens from @fluentui/tokens', 'Declar', 'just now'), '484 tokens from @fluentui/tokens · by Declar, just now')
  assert.equal(changeTail(undefined, 'Declar', '2 minutes ago'), 'by Declar, 2 minutes ago')
  assert.equal(changeTail('version 3', 'you', 'just now', 'not published yet'), 'version 3 · by you, just now · not published yet')
})

// card 17 Dec 09:59, "Shared values, roles point to them": a fresh type scale writes each weight and size once and its
// roles point at it, so Check (unchanged) finds no duplicates right after Apply, and every role reads as before
test('a draft shares a weight or size that two roles hold: written once, the roles point at it', async () => {
  const { shareDraftValues } = await import('../shared/check.ts')
  const { resolveToken } = await import('../shared/system.ts')
  const px = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' } })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  const changes = [token('font.weight.largeTitle', { type: 'fontWeight', value: 700 }), token('font.weight.title', { type: 'fontWeight', value: 700 }),
    token('font.weight.body', { type: 'fontWeight', value: 400 }), token('font.size.headline', px(17)), token('font.size.body', px(17)),
    token('font.size.title', px(28)), token('font.size.caption', px(12))] as Parameters<typeof shareDraftValues>[1]
  const duplicates = (list: typeof changes) => check(applyChanges(emptySystem('Draft'), list), []).findings.filter(f => f.kind === 'duplicate')
  assert.ok(duplicates(changes).length >= 2)
  const shared = shareDraftValues(emptySystem('Draft'), changes)
  assert.deepEqual(duplicates(shared).map(f => f.title), [])
  const before = applyChanges(emptySystem('Draft'), changes), after = applyChanges(emptySystem('Draft'), shared)
  for (const key of Object.keys(before.tokens)) assert.deepEqual(resolveToken(after.tokens, key).value, before.tokens[key].value, key)
  assert.deepEqual(after.tokens['font.weight.title'].value, '{font.weight.bold}')
  assert.deepEqual(after.tokens['font.weight.largeTitle'].value, '{font.weight.bold}')
  assert.deepEqual(after.tokens['font.size.body'].value, '{font.size.17}')
  assert.deepEqual(after.tokens['font.weight.bold'].value, 700)
  // A value no two roles share stays written out
  assert.deepEqual(after.tokens['font.weight.body'].value, 400)
})

// Coordinator 17 Dec 10:28 (point 11: a fresh system lands with no findings): every area Check finds duplicates in.
// Colors point at a ramp step that holds the value, never a made-up name; a pair with no step stays as written
test('a draft shares a duplicated value in every area: colors at their ramp step, dimensions by value', async () => {
  const { shareDraftValues } = await import('../shared/check.ts')
  const { resolveToken } = await import('../shared/system.ts')
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const px = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' } })
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  const changes = [token('color.gray.50', color('#fafafa')), token('color.gray.900', color('#171717')),
    token('surface.page', color('#fafafa')), token('surface.card', color('#fafafa')), token('ink.primary', color('#171717')),
    token('action.primary', color('#2563eb')), token('brand.primary', color('#1d4ed8')), token('brand.accent', color('#1d4ed8')),
    token('radius.control', px(8)), token('radius.input', px(8)), token('radius.panel', px(16))] as Parameters<typeof shareDraftValues>[1]
  const duplicates = (list: typeof changes) => check(applyChanges(emptySystem('Draft'), list), []).findings.filter(f => f.kind === 'duplicate').map(f => f.title)
  assert.ok(duplicates(changes).length >= 3)
  const shared = shareDraftValues(emptySystem('Draft'), changes)
  const before = applyChanges(emptySystem('Draft'), changes), after = applyChanges(emptySystem('Draft'), shared)
  for (const key of Object.keys(before.tokens)) assert.deepEqual(resolveToken(after.tokens, key).value, before.tokens[key].value, key)
  assert.equal(after.tokens['surface.page'].value, '{color.gray.50}')
  assert.equal(after.tokens['surface.card'].value, '{color.gray.50}')
  assert.equal(after.tokens['radius.control'].value, '{radius.8}')
  assert.deepEqual(after.tokens['radius.8'].value, { value: 8, unit: 'px' })
  // No ramp step holds #1d4ed8: no color name is made up, the pair stays and Check reports it as today
  assert.equal(Object.keys(after.tokens).filter(key => !before.tokens[key]).join(), 'radius.8')
  assert.deepEqual(duplicates(shared), duplicates(changes).filter(title => /brand\./.test(title)))
})

test("In an app with a components.json, shadcn's roles sharing a value are not duplicates; anything else still is (20 Dec)", () => {
  const color = (hex: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], alpha: 1 } })
  const system = validateSystem({ ...emptySystem('shadcn'), tokens: {
    background: color('#ffffff'), card: color('#ffffff'), popover: color('#ffffff'),
    'secondary.foreground': color('#171717'), 'accent.foreground': color('#171717'),
    brand: color('#f97316'), 'brand-copy': color('#f97316') } })
  const groups = (shadcn: boolean) => check(system, [], { shadcn }).findings.filter(f => f.kind === 'duplicate').map(f => [f.token, ...f.tokens!].sort().join(' ')).sort()
  assert.deepEqual(groups(true), ['brand brand-copy'])
  assert.deepEqual(groups(false), ['accent.foreground secondary.foreground', 'background card popover', 'brand brand-copy'])
})

test('A color only a plain .ts or .js file names in a class is used, so Check never offers to remove it', () => {
  const system = { name: 'app', tokens: { 'color.brand': { type: 'color', value: { colorSpace: 'srgb', components: [0, 0.5, 0] } }, 'color.old': { type: 'color', value: { colorSpace: 'srgb', components: [0.5, 0, 0] } }, 'color.ink': { type: 'color', value: { colorSpace: 'srgb', components: [0, 0, 0] } } } } as never
  const css = { path: 'app.css', text: '@theme {\n  --color-brand: #008000;\n  --color-old: #800000;\n  --color-ink: #000;\n}\n' }, page = { path: 'src/App.tsx', text: '<a className="text-ink" />' }
  const unused = (files: { path: string; text: string }[]) => check(system, [css, page, ...files]).findings.filter(f => f.kind === 'unused').flatMap(f => f.tokens!)
  assert.deepEqual(unused([]).sort(), ['color.brand', 'color.old'])
  for (const path of ['src/variants.ts', 'src/variants.js', 'src/variants.mjs']) assert.deepEqual(unused([{ path, text: "export const b = { button: 'p-2 hover:bg-brand' }" }]), ['color.old'], path)
})

test('An app whose stylesheet holds a look and has no system yet says so, with Import from code first (sc-import-rejected)', async () => {
  const { homeState } = await import('../server/home.ts'), { blankTurn } = await import('../shared/workspace.ts')
  const repo = shadcnRepo('no-system-yet')
  store.rememberRepo(repo)
  const { styles, unread } = homeState(repo)
  assert.equal(unread, undefined)
  assert.equal(styles?.file, 'app/globals.css')
  const turn = blankTurn('shop', true, undefined, styles)
  assert.match(turn.text, /^shop has no system yet, but app\/globals\.css holds \d+ colors and a Dark theme\. Import them, or tell me the look you want/)
  assert.deepEqual(turn.next?.map(n => n.label), ['Import from code', 'Start from references', 'Add tokens'])
  assert.match(blankTurn('shop').text, /^shop is empty\./)
})

test('a name with a half step is used by its class, which writes a dot where the variable has an underscore', () => {
  const token = (value: number) => ({ type: 'dimension' as const, value: { value, unit: 'px' as const } }), css = { path: 'a.css', text: '@import "tailwindcss";\n@theme {\n  --text-3_5xl: 34px;\n  --radius-2_5xl: 20px;\n  --text-12_5: 12.5px;\n  --text-1_5xl: 22px;\n}\n.a { color: var(--ink) }\n' }
  const system = { version: 1, tokens: { 'text.3_5xl': token(34), 'radius.2_5xl': token(20), 'text.12_5': token(12.5), 'text.1_5xl': token(22) }, components: {} } as never
  const unused = check(system, [css, { path: 'a.tsx', text: '<p className="text-3.5xl md:text-12.5"><i className="rounded-t-2.5xl" /></p>' }]).findings.filter(f => f.kind === 'unused').flatMap(f => f.tokens!)
  assert.deepEqual(unused, ['text.1_5xl'])
})

// A stylesheet that keeps whole rules on one line: the text of a short value also stands inside longer ones before it
const oneLine = { path: 'app.css', text: [
  '.avatar { width: 36px; height: 210px; border-radius: 10px; } .list { gap: 6px; padding: 6px 8px; }',
  '  .grid { /* 6px */ min-width: 18px; padding: 8px; font: 13px/18px sans-serif; } .more { margin: 8px; border-radius: 10px; }',
  '.quit {',
  '  width: 16px; gap: 6px;',
  '}',
  '.stop { background: #C8302F; }'
].join('\n') }
const px = (value: number) => ({ type: 'dimension' as const, value: { value, unit: 'px' as const } })
const oneLineSystem = (more: Record<string, unknown> = {}) => validateSystem({ ...emptySystem('one line'), tokens: { 'space.6': px(6), 'space.8': px(8), 'radius.10': px(10),
  'color.danger': { type: 'color', value: { colorSpace: 'srgb', components: [200 / 255, 48 / 255, 47 / 255] } }, 'color.old': { type: 'color', value: { colorSpace: 'srgb', components: [0, 0, 1] } }, ...more } })
const write = (text: string, draft: { changes: { kind: string; value?: unknown }[] }) => {
  const lines = text.split('\n')
  for (const change of draft.changes) if (change.kind === 'code') for (const edit of (change.value as { edits: { line: number; before: string; after: string }[] }).edits) { assert.equal(lines[edit.line - 1], edit.before); lines[edit.line - 1] = edit.after }
  return lines.join('\n')
}

test('a short value is replaced where it is written, never inside a longer one on the same line', () => {
  const reads = { path: 'b.css', text: '.x { gap: var(--space-6); }' }
  const system = oneLineSystem(), { findings } = check(system, [oneLine, reads])
  const gap = write(oneLine.text, fixFor(system, findings.find(f => f.kind === 'hard-coded' && f.token === 'space.6')!)!).split('\n')
  assert.equal(gap[0], '.avatar { width: 36px; height: 210px; border-radius: 10px; } .list { gap: var(--space-6); padding: var(--space-6) 8px; }')
  assert.equal(gap[3], '  width: 16px; gap: var(--space-6);')
  const { draft } = fixAllDraft(system, findings, 1), fixed = write(oneLine.text, draft)
  assert.deepEqual(fixed.split('\n'), [
    '.avatar { width: 36px; height: 210px; border-radius: var(--radius-10); } .list { gap: var(--space-6); padding: var(--space-6) var(--space-8); }',
    '  .grid { /* 6px */ min-width: 18px; padding: var(--space-8); font: 13px/18px sans-serif; } .more { margin: var(--space-8); border-radius: var(--radius-10); }',
    '.quit {',
    '  width: 16px; gap: var(--space-6);',
    '}',
    '.stop { background: var(--color-danger); }'])
  // Nothing of what it fixed is found again
  assert.deepEqual(check(applyChanges(system, draft.changes), [{ ...oneLine, text: fixed }, reads]).findings.filter(f => f.kind === 'hard-coded'), [])
  // The edits say only what a change holds
  for (const change of draft.changes) if (change.kind === 'code') for (const edit of change.value!.edits) assert.deepEqual(Object.keys(edit).sort(), ['after', 'before', 'line'])
})

test('a declaration says where its value starts, past comments, quotes and other rules on the line', () => {
  const css = '/* a\n b */ .a { color: red; --x : "}; 8px" ; } .b{margin:8px}\r\n.c {\r\n  padding:\r\n    8px; top: 8px;\r\n}'
  const lines = css.split(/\r?\n/)
  for (const d of declarations(css)) if (d.at >= 0) assert.ok(lines[d.line - 1].startsWith(d.value, d.at), d.property)
  assert.deepEqual(declarations(css).map(d => [d.property, d.at >= 0]), [['color', true], ['--x', true], ['margin', true], ['padding', false], ['top', true]])
})

test('Fix all never removes a token the same change points at', () => {
  const system = oneLineSystem(), { findings } = check(system, [oneLine, { path: 'b.css', text: '.x { gap: var(--space-6); }' }])
  // Check doesn't call a token unused when it is the one the code should read
  assert.deepEqual(findings.filter(f => f.kind === 'unused').flatMap(f => f.tokens), ['color.old'])
  const gone = (list: Finding[]) => fixAllDraft(system, list, 1).draft.changes.filter(c => c.kind === 'token' && !c.value).map(c => c.id)
  assert.deepEqual(gone(findings), ['color.old'])
  // A run saved before that says so: the change keeps the token all the same
  const unused = { ...findings.find(f => f.kind === 'unused')!, tokens: ['color.danger', 'color.old'] }
  assert.deepEqual(gone([...findings.filter(f => f.kind !== 'unused'), unused]), ['color.old'])
  // So does a token another one is pointed at, and the one that one follows
  const same = { id: 'd', kind: 'duplicate', area: 'Spacing', title: '', sub: '', token: 'space.8', tokens: ['space.b'] } as Finding, left = { id: 'u', kind: 'unused', area: 'Spacing', title: '', sub: '', tokens: ['space.8', 'space.9'] } as Finding
  const twin = oneLineSystem({ 'space.b': px(8), 'space.9': px(9) })
  const draft = fixAllDraft(twin, [same, left], 1).draft
  assert.deepEqual(draft.changes.filter(c => !c.value).map(c => c.id), ['space.9'])
  assert.doesNotThrow(() => validateSystem(applyChanges(twin, draft.changes)))
})

test('Fix all reads the code again when the last check was saved by an older version', async () => {
  const repo = shadcnRepo('fixall-old')
  store.rememberRepo(repo)
  store.decideProposal(repo, adopt.adopt(repo, 'Declar').id, 'apply')
  const run = runCheck(repo, { thread: true }), { fixAll } = await import('../server/check.ts')
  assert.ok(run.findings.some(f => f.kind === 'hard-coded'))
  store.writeData(repo, 'check.json', { ...run, findings: run.findings.map(f => ({ ...f, ...(f.kind === 'hard-coded' ? { places: f.places!.map(({ spans: _, ...p }) => ({ ...p, after: 'broken by an older version' })) } : {}) })) })
  const { proposal } = fixAll(repo)
  assert.ok(proposal!.changes.some(c => c.kind === 'code'))
  assert.ok(!JSON.stringify(proposal).includes('broken by an older version'))
})
