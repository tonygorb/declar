// What two looks at one page may differ in without the change being the reason (server/screen-proof.ts).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { clearLeft, countedIds, idsInOrder, movesAlone, twice, withoutPort } from '../server/screen-proof.ts'

const rule = (port: number, rest = '/static/media/checked.1a2b.svg') => 'input::before { content: url("http://localhost:' + port + rest + '"); }'
const seen = (port: number, text: string) => withoutPort(text, 'http://localhost:' + port + '/')
test('the copy’s own address reads the same at every port, and nothing else does', () => {
  assert.equal(seen(55865, rule(55865)), seen(56407, rule(56407)))
  assert.notEqual(seen(55865, rule(55865)), seen(56407, rule(56407, '/static/media/other.3c4d.svg')), 'another file')
  assert.notEqual(seen(55865, rule(4000)), seen(56407, rule(4001)), 'another service')
  assert.notEqual(seen(5586, rule(55861)), seen(5640, rule(56401)), 'a port that only starts the same')
  assert.notEqual(seen(55865, 'url("https://cdn.example.com:55865/a.svg")'), seen(56407, 'url("https://cdn.example.com:56407/a.svg")'), 'another site')
})
test('a page is excused only when it changes without the change too', async () => {
  let looks = 0
  const from = (...seen: (string | undefined)[]) => { looks = 0; return () => Promise.resolve(seen[looks++ % seen.length]) }, differs = (seen: string) => seen !== 'a'
  assert.equal(await movesAlone(from('a', 'a', 'b'), differs), 'b', 'it moves before and after: skipped'); assert.equal(looks, 3)
  assert.equal(await movesAlone(from('a'), differs), undefined, 'it moves only after: refused'); assert.equal(looks, 4)
  assert.equal(await movesAlone(from(undefined), differs), undefined, 'one that didn’t open says nothing')
})
test('only ids React and the chart libraries count up read the same', () => {
  const id = (text: string) => text.replace(countedIds, 'ID')
  for (const [a, b] of [[':r1:', ':r2v:'], [':R1:', ':R1aH2:'], ['«r1»', '«r9»'], ['«R1»', '«R1H2»'], ['_r_1_', '_r_1k_'], ['_R_1_', '_R_9H1_'], ['radix-_r_1_-trigger', 'radix-_r_2_-trigger'], ['url(#recharts33-clip)', 'url(#recharts65-clip)'], ['SvgjsSvg1674', 'SvgjsSvg2445'], ['url(#SvgjsLinearGradient12)', 'url(#SvgjsLinearGradient31)']]) assert.equal(id(a), id(b), a)
  for (const [a, b] of [['/a_red_b', '/a_rose_b'], ['/_row_', '/_red_'], ['/x_r_1_', '/x_r_2_'], ['/recharts1', '/recharts2'], ['Svgjs-1', 'Svgjs-2'], ['/mySvgjsSvg1', '/mySvgjsSvg2']]) assert.notEqual(id(a), id(b), a)
})
test('a counted id reads as its place in the order, so one that points somewhere else still shows', () => {
  const read = (html: string) => idsInOrder()(html), chart = (a: number, b: number, at = a) => '<clipPath id=animationClipPath-recharts-area-' + a + '><clipPath id=animationClipPath-recharts-area-' + b + '><g clip-path=url(#animationClipPath-recharts-area-' + at + ')>'
  assert.equal(read(chart(6, 7)), read(chart(12, 15)))
  assert.notEqual(read(chart(6, 7)), read(chart(12, 15, 15)), 'it points to the other one')
  // Any other id is the app's own: another name or number is a change
  for (const [a, b] of [['id=email', 'id=mail'], ['id=section-2', 'id=section-3'], ['recharts-layer', 'recharts-surface']]) assert.notEqual(read(a), read(b))
})
test('a page gets a third look before it counts as one that changes by itself', async () => {
  type Shots = Parameters<typeof twice>[1]
  const size = { width: 1440, height: 900 }, job = { path: '/', mode: 'Light', size }, shot = (dom: string) => ({ path: '/', mode: 'Light', width: 1440, dom }) as Shots[number]
  const run = async (had: string[], ...seen: (string | undefined)[]) => { let at = 0; const [one, two] = await twice([job], had.map(shot), async jobs => jobs.map(() => { const dom = seen[at++]; return dom === undefined ? undefined : shot(dom) }), (a, b) => a.dom === b.dom); return [one[0]?.dom, two[0]?.dom, at] }
  assert.deepEqual(await run([], 'a', 'a'), ['a', 'a', 2]); assert.deepEqual(await run(['a'], 'a'), ['a', 'a', 1], 'the first look isn’t taken again')
  assert.deepEqual(await run(['early'], 'a', 'a'), ['a', 'a', 2], 'it was still starting'); assert.deepEqual(await run([], 'a', undefined, 'a'), ['a', 'a', 3])
  assert.deepEqual(await run([], 'a', 'b', 'c'), ['a', 'b', 3], 'it changes by itself')
})
test('a copy a closed Declar left behind goes; one in use, anything else and what it links to stay', { skip: process.platform === 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'declar-left-')), runtime = join(root, 'runtime'), id = '-3f2a1b4c-0000-4000-8000-000000000000'
  try {
    const gone = spawnSync(process.execPath, ['-e', '']).pid
    for (const name of ['parts-' + gone + id, 'parts-' + gone + id + '-home', 'parts-' + process.pid + id, 'parts' + id, 'turn-' + gone, 'claude-' + gone + id]) mkdirSync(join(runtime, name), { recursive: true })
    mkdirSync(join(root, 'app')); writeFileSync(join(root, 'app', 'page.tsx'), 'mine'); symlinkSync(join(root, 'app'), join(runtime, 'parts-' + gone + id, 'app'))
    clearLeft(runtime); clearLeft(join(root, 'none'))
    assert.ok(!existsSync(join(runtime, 'parts-' + gone + id)) && !existsSync(join(runtime, 'parts-' + gone + id + '-home')), 'its owner is gone')
    for (const name of ['parts-' + process.pid + id, 'parts' + id, 'turn-' + gone, 'claude-' + gone + id]) assert.ok(existsSync(join(runtime, name)), name)
    assert.ok(existsSync(join(root, 'app', 'page.tsx')), 'what a link pointed to is untouched')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
