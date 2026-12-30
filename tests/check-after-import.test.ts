// D100: every applied import ends with a Check of the new version, in the import's own reply
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-check-after-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { startImport, stopImport } = await import('../server/adopt.ts')
const { checkAfterImport, noteDecision, lastCheck, runCheck } = await import('../server/check.ts')
const { checkedLine, checkReply } = await import('../shared/check-run.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('The line names the worst finding in one clause, or says there is nothing to fix', () => {
  const pair = (mode: string) => ({ fg: 'fg.muted', bg: 'bg', mode, ratio: 3.1, needs: 4.5 })
  const contrast = { id: 'contrast|fg.muted', kind: 'contrast' as const, area: 'Contrast' as const, title: '', sub: '', pairs: [pair('Dark dimmed'), pair('Dark dimmed'), pair('Dark dimmed'), pair('Dark dimmed')] }
  // Every "Checked it" line counts findings, as Check does (16 Dec 22:28; design's D100 one-kind words): one finding with 4 pairs
  assert.equal(checkedLine([contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 1 contrast finding in Dark dimmed.')
  assert.equal(checkedLine([contrast, { ...contrast, id: 'contrast|b' }, { ...contrast, id: 'contrast|c' }], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 3 contrast findings, all in Dark dimmed.')
  // Not all in one mode, or a system with one mode: no mode part
  assert.equal(checkedLine([contrast, { ...contrast, id: 'contrast|d', pairs: [pair('Light')] }], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 2 contrast findings.')
  assert.equal(checkedLine([contrast], ['Dark dimmed']), 'Checked it: 1 contrast finding.')
  // Other kinds read the same way, in Check's kind words (505ae46)
  const dup = (i: number) => ({ id: 'dup|' + i, kind: 'duplicate' as const, area: 'Color' as const, title: '', sub: '' })
  assert.equal(checkedLine(Array.from({ length: 10 }, (_, i) => dup(i))), 'Checked it: 10 duplicate findings.')
  assert.equal(checkedLine([{ id: 'hc', kind: 'hard-coded' as const, area: 'Color' as const, title: '', sub: '', places: [{}, {}] } as never]), 'Checked it: 1 hard-coded finding.')
  assert.equal(checkedLine([{ id: 'ts', kind: 'type-scale' as const, area: 'Typography' as const, title: '', sub: '' } as never]), 'Checked it: 1 type scale finding.')
  const unused = { id: 'unused|Color', kind: 'unused' as const, area: 'Color' as const, title: '', sub: '', tokens: ['a', 'b'] }
  assert.equal(checkedLine([unused, contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 2 findings: 1 contrast, 1 unused.')
  // Several kinds (design, 16 Dec 18:42): counts of findings, most first, 3 named then the rest; the total is Check's count
  const f = (kind: string, i: number) => ({ id: kind + i, kind, area: 'Color', title: '', sub: '', tokens: ['x', 'y'], places: [{}, {}, {}] }) as never
  const many = [contrast, contrast, ...[0, 1, 2].map(i => f('hard-coded', i)), ...[0, 1, 2, 3].map(i => f('duplicate', i)), f('unused', 0), f('type-scale', 0)]
  const line = checkedLine(many, ['Light', 'Dark', 'Dark dimmed'])
  assert.equal(line, 'Checked it: 11 findings: 4 duplicate, 3 hard-coded, 2 contrast, 2 more.')
  assert.equal(Number(/(\d+) findings/.exec(line)![1]), many.length)
  // Kinds read as words, not ids (design 16 Dec 19:10)
  assert.equal(checkedLine([f('type-scale', 0), f('missing-source', 0), f('missing-source', 1), f('hard-coded', 0)]), 'Checked it: 4 findings: 2 missing source, 1 hard-coded, 1 type scale.')
  assert.equal(checkedLine([]), 'Checked it: nothing to fix in your tokens and stylesheets.')
})

test('Applying an import from code runs Check and ends the import’s reply with the line, See findings and Publish', () => {
  const path = join(root, 'app')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; --ink-faint: #cccccc; }\n.a { color: var(--ink); background: var(--page); }\n.b { color: var(--ink-faint); background: var(--page); }\n')
  const repo = store.getRepo(path)
  const run = startImport(repo)
  stopImport(repo)
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  checkAfterImport(repo, run.proposal!)
  const checked = lastCheck(repo)!
  const said = store.threads(repo).find(thread => thread.id === run.thread)!.messages.at(-1)!
  assert.ok(said.text.endsWith('\n\n' + checkedLine(checked.findings, checked.modes)), said.text)
  // The screens question was still open, so Apply closed it and offers Capture screens
  assert.deepEqual(said.next?.map(item => item.label), [...(checked.findings.length ? ['See findings'] : []), 'Publish version 1', 'Capture screens', 'Use it in Claude Code'])
})

test('Applied while the screens question is open: Apply closes it, and the summary comes in ahead of Apply’s reply', async () => {
  const { importRun } = await import('../server/adopt.ts')
  const path = join(root, 'asking')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'asking' }))
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; }\n')
  const repo = store.getRepo(path)
  const run = startImport(repo)
  assert.equal(run.status, 'asking')
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  checkAfterImport(repo, run.proposal!)
  assert.equal(importRun(repo)!.status, 'done')
  const messages = store.threads(repo).find(thread => thread.id === run.thread)!.messages
  assert.deepEqual(messages.map(m => m.role), ['user', 'assistant', 'assistant'])
  assert.deepEqual(messages[1].proposals, [run.proposal])
  assert.match(messages[2].text, /^Applied, as version 1\.[\s\S]*\n\nChecked it: /)
})

const css = '@import "tailwindcss";\n:root { --page: #ffffff; --ink: #111111; }\n.a { color: var(--ink); background: var(--page); }\n'
const appOf = (name: string, page: string, packages = true) => {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name, devDependencies: { tailwindcss: '^4.1.0' } }))
  writeFileSync(join(path, 'app.css'), css)
  if (packages) { mkdirSync(join(path, 'node_modules/tailwindcss'), { recursive: true }); writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), '@theme default {\n  --color-green-500: oklch(72.3% 0.219 149.579);\n  --color-black: #000;\n  --color-white: #fff;\n}\n') }
  writeFileSync(join(path, 'page.tsx'), 'import "./app.css"\nexport default () => <main>\n' + page + '</main>\n')
  execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path), run = startImport(repo)
  stopImport(repo)
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  checkAfterImport(repo, run.proposal!)
  return { repo, said: store.threads(repo).find(thread => thread.id === run.thread)!.messages.at(-1)!.text }
}
test('An import with nothing to clean up says so before Check’s line, and never when a color repeats (sc-clean-report-nothing)', () => {
  const nothing = /\n\nRead quiet\. It has names for 2 colors, and nothing else repeats often enough to need a name\.\n\nChecked it: /
  assert.match(appOf('quiet', '  <p className="bg-green-500">x</p>\n').said, nothing)
  // Its packages aren't installed, so what repeats can't be read
  assert.doesNotMatch(appOf('unread', '  <p className="bg-green-500">x</p>\n'.repeat(10), false).said, /nothing else repeats/)
  // Black repeats and can't be named, so it isn't nothing
  assert.doesNotMatch(appOf('loud', '  <p className="border-black">x</p>\n'.repeat(10)).said, /nothing else repeats/)
})
test('Check says what it read, and that the app also uses Tailwind’s own colors (sc-check-clean-tailwind)', () => {
  const clean = { findings: [], clean: [], files: 3, tokens: 2, modes: ['Light', 'Dark'], at: '', seconds: 1, revision: '', version: 1, fixes: {} } as never as import('../shared/check-run.ts').CheckRun
  assert.deepEqual(checkReply(clean), { role: 'assistant', text: 'No findings in your tokens and stylesheets, in Light and Dark.' })
  assert.equal(checkReply({ ...clean, modes: ['Light'] }).text, 'No findings in your tokens and stylesheets.')
  const more = checkReply({ ...clean, palette: { count: 6, top: 'green-500' } })
  assert.equal(more.text, 'No findings in your tokens and stylesheets, in Light and Dark.\n\nYour app also uses 6 of Tailwind’s own colors, like green-500, that aren’t in your system.')
  assert.deepEqual(more.next, [{ icon: 'palette', label: 'Open Color', action: 'open:color' }])
  // Counted in the app: the one named isn't white or black when there is another
  const { repo } = appOf('uses', '  <p className="bg-green-500 text-black">x</p>\n'.repeat(2) + '  <p className="text-black">x</p>\n')
  runCheck(repo, { thread: true })
  assert.ok(store.threads(repo).find(t => t.title === 'Check the system')!.messages.at(-1)!.text.endsWith('\n\nYour app also uses 2 of Tailwind’s own colors, like green-500, that aren’t in your system.'))
})
test('Check says which colors typed by hand have no name, after the findings and never as one (sc-check-typed-colors)', async () => {
  const { countLabel } = await import('../shared/check-run.ts')
  const clean = { findings: [], clean: [], files: 3, tokens: 2, modes: ['Light', 'Dark'], at: '', seconds: 1, revision: '', version: 1, fixes: {} } as never as import('../shared/check-run.ts').CheckRun
  const many = { count: 12, top: '#191919', places: 41 }, one = { count: 1, top: '#191919', places: 41 }
  const both = checkReply({ ...clean, typed: many, palette: { count: 6, top: 'green-500' } })
  assert.equal(both.text, 'No findings in your tokens and stylesheets, in Light and Dark.\n\n12 colors in your app have no name yet. They’re typed by hand again and again, like #191919 in 41 places.\n\nYour app also uses 6 of Tailwind’s own colors, like green-500, that aren’t in your system.')
  assert.deepEqual(both.next, [{ icon: 'palette', label: 'Clean up colors', action: 'again:Clean up my colors.' }])
  assert.equal(checkReply({ ...clean, modes: ['Light'], typed: one }).text, 'No findings in your tokens and stylesheets.\n\n1 color in your app has no name yet: #191919, typed by hand in 41 places.')
  assert.deepEqual(checkReply({ ...clean, failed: [{ label: 'Spacing', areas: ['Spacing'], reason: 'x' }], typed: one }).next!.map(n => n.label), ['Try again', 'Clean up colors'])
  assert.deepEqual([countLabel(2, many), countLabel(1), countLabel(0, many), countLabel(0, one), countLabel(0)], ['2 findings', '1 finding', '12 colors with no name', '1 color with no name', 'No findings'])
  // Counted in the app: 3 classes or more; one a token holds (#111111 is --ink) has a name
  const { repo } = appOf('typed', '  <p className="bg-[#191919] text-[#111111]">x</p>\n'.repeat(3) + '  <p className="text-[#191919]/40 border-[#abcdef]">x</p>\n'.repeat(2))
  assert.deepEqual(runCheck(repo).typed, { count: 1, top: '#191919', places: 5 })
})

test('Check says which sizes typed by hand have no name, and calls no area clean that has some (sc-check-typed-sizes)', async () => {
  const { cleanAreas, cleanSizesAsk, countLabel, sizesOf } = await import('../shared/check-run.ts')
  const line = '  <p className="text-[15px] p-[8px] mt-[8px] rounded-[20px]">x</p>\n'
  const { repo } = appOf('sizes', line.repeat(3) + '  <p className="text-[15px] shadow">x</p>\n')
  const run = runCheck(repo)
  assert.deepEqual(run.sizes, [{ area: 'Typography', count: 1, top: '15px', places: 4 }, { area: 'Spacing', count: 1, top: '8px', places: 6 }, { area: 'Radius and borders', count: 1, top: '20px', places: 3 }])
  assert.deepEqual([sizesOf(run), sizesOf(run, 'Typography'), sizesOf(run, 'Color')], [{ count: 3, top: '8px', places: 6 }, { count: 1, top: '15px', places: 4 }, undefined])
  assert.equal(cleanAreas(run).some(area => ['Typography', 'Spacing', 'Radius and borders'].includes(area)), false)
  assert.deepEqual([cleanSizesAsk(run), cleanSizesAsk(run, 'Spacing')], ['Clean up my text sizes, line heights, spacing, corners and borders.', 'Clean up my spacing.'])
  assert.match(checkReply(run).text, /\n\n3 sizes in your app have no name yet\. They’re typed by hand again and again, like 8px in 6 places\./)
  assert.deepEqual([countLabel(0, undefined, { count: 1 }), countLabel(0, { count: 2, top: '', places: 3 }, { count: 3 }), countLabel(1, undefined, { count: 3 })], ['1 size with no name', '2 colors and 3 sizes with no name', '1 finding'])
  // One a cleanup can't name offers none, and its area still isn't clean: 13px in an app that names sizes with words
  const words = runCheck(appOf('sizes-words', '  <p className="text-[13px]">x</p>\n'.repeat(3) + '  <p className="text-sm">x</p>\n').repo)
  assert.deepEqual([words.sizes, sizesOf(words), cleanAreas(words).includes('Typography')], [[{ area: 'Typography', count: 0 }], undefined, false])
  assert.equal(runCheck(appOf('sizes-few', '  <p className="text-[13px]">x</p>\n'.repeat(2)).repo).sizes, undefined)
})
