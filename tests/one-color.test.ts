// "Make it one violet everywhere": colors typed out in classes become one, as one change, with only what was asked for in it. A
// request that isn't a cleanup never gets a cleanup, whose report would stand in for the answer
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ColorRoles } from '../shared/color-roles.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-one-color-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
const { cleanupAsked } = await import('../server/composer.ts')
const { hoverLost } = await import('../shared/color-roles.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const page = `export default () => <main>
  <a className="bg-[#7A5AF8] p-2">Go</a>
  <a className="text-[#7a5af8]">Go</a>
  <b className="bg-[#7C51F8] text-[11px]">x</b>
  <b className="border-[#5146E5] text-[11px]">x</b>
  <b className="bg-[#7A5AF8] hover:bg-[#6847F4] text-[11px]">x</b>
  <b className="text-[#6847F4] rounded-[10px]">x</b>
  <svg fill="#7C51F8" />
</main>
`
const three = "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {},\n  },\n  plugins: [],\n}\n"
const css3 = '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n', css4 = '@import "tailwindcss";\n:root {\n  --bg: #fff;\n}\n@theme inline {\n  --color-bg: var(--bg);\n}\n'
function app(name: string, files: Record<string, string>) {
  const path = join(root, name)
  for (const [file, body] of Object.entries({ 'src/main.tsx': "import './index.css'\n", 'src/App.tsx': page, ...files })) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), body) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank' })
  return { repo, read: (file: string) => readFileSync(join(path, file), 'utf8') }
}
const own = { author: 'Declar', notCleanup: true }
const ask = { title: 'One violet', why: '#7C51F8, #5146E5 and #6847F4 become #7A5AF8.', names: [], typed: [{ value: '#7A5AF8', name: 'brand', uses: 'buttons and links' }], merge: ['#7C51F8', '#5146E5', '#6847F4'].map(value => ({ value, into: 'brand' })) }

for (const [name, files] of Object.entries<Record<string, string>>({ 'Tailwind 3': { 'tailwind.config.js': three, 'src/index.css': css3 }, 'Tailwind 4': { 'src/index.css': css4 } }))
  test('typed colors become one, and only colors change: ' + name, () => {
    const { repo, read } = app(name.replace(' ', '-'), files)
    const made = systemTool(repo, 'make_color_tokens', ask, own) as { id: string; stillInCode?: { value: string; places: number; first: string[] }[]; placesWithAnOldColor?: number }
    const proposal = store.workspace(repo).proposals.find(p => p.id === made.id)!, origin = proposal.origin as ColorRoles
    assert.deepEqual(origin.merged!.map(m => [m.value, m.into, m.classes, m.css, m.intoCss]), [['#7C51F8', 'brand', 1, '#7c51f8', '#7a5af8'], ['#5146E5', 'brand', 1, '#5146e5', '#7a5af8'], ['#6847F4', 'brand', 1, '#6847f4', '#7a5af8']])
    assert.equal(origin.values, undefined); assert.equal(origin.clean, undefined)
    // The hover stays its own color, or it would stop showing; a drawing in Tailwind 3 isn't reached. Both are said, by Declar's own count
    const drawn = name === 'Tailwind 4'
    assert.deepEqual(made.stillInCode, [...(drawn ? [] : [{ value: '#7C51F8', places: 1, first: ['src/App.tsx:8'] }]), { value: '#6847F4', places: 1, first: ['src/App.tsx:6'] }])
    assert.equal(made.placesWithAnOldColor, drawn ? 1 : 2)
    store.decideProposal(repo, made.id, 'apply')
    assert.equal(read('src/App.tsx'), page.replace('fill="#7C51F8"', drawn ? 'fill="var(--brand)"' : 'fill="#7C51F8"').replace('bg-[#7A5AF8] p-2', 'bg-brand p-2').replace('text-[#7a5af8]', 'text-brand').replace('bg-[#7C51F8]', 'bg-brand').replace('border-[#5146E5]', 'border-brand').replace('bg-[#7A5AF8] hover', 'bg-brand hover').replace('text-[#6847F4]', 'text-brand'))
    assert.match(read(name === 'Tailwind 3' ? 'tailwind.config.js' : 'src/index.css'), /brand/)
    // Later, one more joins the name the app has now
    writeFileSync(join(repo.path, 'src/App.tsx'), read('src/App.tsx').replace('</main>', '  <u className="text-[#6938EF]" />\n</main>'))
    const more = systemTool(repo, 'make_color_tokens', { title: 'One more', why: '#6938EF becomes brand.', merge: [{ value: '#6938EF', into: name === 'Tailwind 3' ? 'color.brand' : 'brand' }] }, own) as { id: string }
    store.decideProposal(repo, more.id, 'apply')
    assert.match(read('src/App.tsx'), /<u className="text-brand" \/>/)
  })

test('a merge of a color no class writes is refused, and so is one from an outside agent', () => {
  const { repo } = app('refused', { 'src/index.css': css4 })
  assert.throws(() => systemTool(repo, 'make_color_tokens', { ...ask, merge: [{ value: '#123456', into: 'brand' }] }, own), /isn’t a color your classes use/)
  const outside = { author: 'Codex', origin: { kind: 'agent' as const, agent: 'Codex', calls: [] } }
  assert.throws(() => systemTool(repo, 'make_color_tokens', ask, outside), /in Declar/)
  // A space before the hex is the same color
  assert.throws(() => systemTool(repo, 'make_color_tokens', { names: [], typed: [{ ...ask.typed[0], value: ' #7A5AF8' }] }, outside), /in Declar/)
  assert.throws(() => systemTool(repo, 'make_color_tokens', { title: 'T', why: 'W', merge: [{ value: ' #7C51F8', into: 'brand' }] }, outside), /in Declar/)
})

test('a color that can’t be merged is left out and said, and costs the others nothing', () => {
  const { repo } = app('left-out', { 'src/index.css': css4, 'src/find.ts': "export const find = () => document.querySelector('.border-\\\\[\\\\#5146E5\\\\]')\n" })
  const made = systemTool(repo, 'make_color_tokens', { ...ask, merge: [...ask.merge, { value: '#123456', into: 'brand' }] }, own) as { id: string; leftOut: { value: string; why: string }[] }
  assert.deepEqual(made.leftOut.map(l => l.value), ['#5146E5', '#123456'])
  assert.match(made.leftOut[0].why, /looks for the class/); assert.match(made.leftOut[1].why, /isn’t a color your classes use/)
  assert.deepEqual((store.workspace(repo).proposals.find(p => p.id === made.id)!.origin as ColorRoles).merged!.map(m => m.value), ['#7C51F8', '#6847F4'])
})

test('a typed color among the names is named as a typed one, in Declar’s own conversation only', () => {
  const { repo } = app('hex-name', { 'src/index.css': css4 }), named = { ...ask, typed: undefined, names: [{ value: '#7A5AF8', name: 'brand' }] }
  const made = systemTool(repo, 'make_color_tokens', named, own) as { id: string }
  const role = (store.workspace(repo).proposals.find(p => p.id === made.id)!.origin as ColorRoles).roles[0]
  assert.deepEqual([role.name, role.value, role.typed], ['brand', '#7A5AF8', true]); assert.ok(role.uses)
  assert.throws(() => systemTool(repo, 'make_color_tokens', { names: named.names }, { author: 'Codex', origin: { kind: 'agent', agent: 'Codex', calls: [] } }), /isn’t one of Tailwind’s own colors/)
})

test('every name that can’t be used is said at once', () => {
  const { repo } = app('names', { 'src/index.css': css4 })
  assert.throws(() => systemTool(repo, 'make_color_tokens', { names: [], typed: [{ value: '#7A5AF8', name: 'white', uses: 'x' }, { value: '#7C51F8', name: 'sm', uses: 'x' }] }, own), /white is a word[\s\S]*sm is a word/)
})

test('a hover typed as the same color as at rest is no lost hover', () => {
  assert.equal(hoverLost('text-[#7A5AF8] hover:text-[#7a5af8]', 'text-brand hover:text-brand'), undefined)
  assert.equal(hoverLost('text-[#7A5AF8] hover:text-[#6847F4]', 'text-brand hover:text-brand'), 'text-brand')
})

test('each draft reads the code as it is now', () => {
  const { repo, read } = app('fresh', { 'src/index.css': css4 })
  systemTool(repo, 'make_color_tokens', ask, own)
  writeFileSync(join(repo.path, 'src/App.tsx'), read('src/App.tsx').replace('</main>', '  <u className="text-[#6938EF]" />\n</main>'))
  assert.doesNotThrow(() => systemTool(repo, 'make_color_tokens', { ...ask, merge: [{ value: '#6938EF', into: 'brand' }] }, own))
})

test('a request for one color never gets a cleanup; a cleanup asked for still does', () => {
  const { repo } = app('not-cleanup', { 'src/index.css': css4 })
  const typed = { typed: ask.typed }
  assert.throws(() => systemTool(repo, 'make_cleanup', typed, own), /call make_color_tokens/)
  const { id } = systemTool(repo, 'make_cleanup', typed, { author: 'Declar' }) as { id: string }
  // A cleanup that waits for review can still be revised
  assert.doesNotThrow(() => systemTool(repo, 'make_cleanup', { ...typed, id }, own))
})

test('what counts as asking for a cleanup', () => {
  for (const text of ['Clean up my colors.', 'clean my colors', 'Tidy up the hard-coded values', 'Give my text sizes names', 'Fix the colors typed by hand']) assert.equal(cleanupAsked(text), true, text)
  for (const text of ['Make it one violet everywhere', 'Use the violet we use most', 'Make the orange teal', 'Merge the other violets into brand']) assert.equal(cleanupAsked(text), false, text)
  // A yes answers what was said before it
  assert.equal(cleanupAsked('Yes, go ahead', 'I can clean up the colors typed by hand.'), true)
  assert.equal(cleanupAsked('Yes, go ahead', 'I can make the button darker.'), false)
  assert.equal(cleanupAsked('Make it one violet everywhere', 'Some values are typed by hand again and again.'), false)
})
