// A component change from the agent's grouping to Apply, Undo and Publish (D146), against a local bare repo and the scripted gh.
// The check in a copy of the app is scripts/e2e-parts.mjs; here its result is put on the change by hand.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import type { PartOrigin } from '../shared/part-change.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-parts-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { leftOut, aboutLine, partsForAgent, draftPart, answerPart, followPart, decidedPart } = await import('../server/part-turn.ts')
const { canBox } = await import('../server/box.ts')
const { proveInApp, commandsFor } = await import('../server/screen-proof.ts')
const { keepParts } = await import('../server/parts.ts')
const { systemTool, ownOnly } = await import('../server/tools.ts')
const { previewPublish, publish } = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const err = (text: string) => `<p role="alert" className="rounded bg-red-100 p-2 text-red-700">${text}</p>`, act = (text: string, on: string) => `<button type="button" className="rounded bg-red-600 px-3 text-white" onClick={${on}}>${text}</button>`
const page = (name: string, body: string) => `export function ${name}({ save, remove }: any) {\n  return (\n    <main>\n      ${body}\n    </main>\n  )\n}\n`
const files: Record<string, string> = {
  'package.json': '{"scripts":{"dev":"vite","build":"vite build"},"dependencies":{"react":"19.0.0"}}', '.gitignore': 'node_modules\n',
  'src/components/card.tsx': page('Card', err('Card failed')), 'src/a.tsx': page('A', err('Wrong name') + '\n      ' + act('Sale', 'save')), 'src/b.tsx': page('B', err('Wrong mail') + '\n      ' + act('Buy', 'save')), 'src/c.tsx': page('C', act('Delete', 'remove'))
}
let n = 0
function app() {
  const remote = join(root, 'remote-' + ++n + '.git'), path = join(root, 'app-' + n), origin = 'https://github.com/declar-fixture/parts-' + n + '.git'
  mkdirSync(remote); git(remote, 'init', '--bare', '-b', 'main'); git(root, 'clone', '-q', remote, path)
  git(path, 'config', 'user.name', 'Test user'); git(path, 'config', 'user.email', 'test@example.invalid'); git(path, 'checkout', '-q', '-b', 'main')
  for (const [file, text] of Object.entries(files)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  mkdirSync(join(path, 'node_modules')); mkdirSync(join(path, '.declar')); writeFileSync(join(path, '.declar/system.json'), readFileSync(new URL('../.declar/system.json', import.meta.url)))
  git(path, 'add', '.'); git(path, 'commit', '-qm', 'Initial'); git(path, 'push', '-q', 'origin', 'main')
  git(path, 'remote', 'set-url', 'origin', origin); git(path, 'config', 'url.' + remote + '.insteadOf', origin)
  return { repo: store.getRepo(path), path, remote }
}
type Repo = ReturnType<typeof app>['repo']
const group = (repo: Repo, tag: string) => partsForAgent(repo).groups.find(g => g.tag === tag)!
const errors = (repo: Repo) => draftPart(repo, { title: 'Error message', name: 'ErrorMessage', purpose: 'Says what went wrong', sure: true, looks: [{ id: group(repo, 'p').id }] }, 'Declar')
const prove = (repo: Repo, id: string) => store.updateProposal(repo, id, item => ({ ...item, origin: { ...item.origin as PartOrigin, proof: { places: 3, pages: ['/'], modes: ['Light'], seen: [1], pictures: [] } } }))
const file = 'src/components/error-message.tsx', never = new AbortController().signal

test('with no packages installed, nothing is asked or run: the reply says to install them, with Try again', async () => {
  const { repo, path } = app()
  rmSync(join(path, 'node_modules'), { recursive: true })
  const said = await followPart(repo, errors(repo).id, never, () => assert.fail('nothing runs'), 'next')
  assert.match(said.text, /^Next, your error message: 3 copies in 3 files\.\n\nI left these as they are, because your app’s packages aren’t installed yet\. Nothing was changed\.\n\nRun npm install in its folder, then try again\.$/)
  assert.deepEqual(said.next, [{ icon: 'arrows-clockwise', label: 'Try again', action: 'again:Next part.' }])
  assert.equal(store.proposalsOf(repo).filter(item => item.status === 'pending').length, 0)
  // Not held against the part: it's offered again once they are
  assert.ok(group(repo, 'p'))
})
test('where no copy of an app can be run, that is the whole answer, before anything is chosen or asked', () => {
  const { repo } = app(), said = partsForAgent(repo, false)
  assert.deepEqual(said, { groups: [], say: 'I left these as they are, because I can only run a copy of your app safely on a Mac for now. Nothing was changed.' })
  assert.ok(partsForAgent(repo).groups.length)
})
test('a component is applied as a new file, undone, and published', async () => {
  const { repo, path, remote } = app(), draft = errors(repo)
  assert.throws(() => store.decideProposal(repo, draft.id, 'apply'), /hasn’t been checked/)
  prove(repo, draft.id)
  store.decideProposal(repo, draft.id, 'apply')
  const made = readdir(path)
  assert.match(readFileSync(join(path, made), 'utf8'), /export function ErrorMessage/)
  assert.match(readFileSync(join(path, 'src/a.tsx'), 'utf8'), /<ErrorMessage>Wrong name<\/ErrorMessage>/)
  const undo = store.draftRevert(repo, draft.id, 'Declar')
  store.decideProposal(repo, undo.id, 'apply')
  assert.equal(git(path, 'status', '--porcelain', 'src'), '', 'every file is back, and the new one is gone')
  // Once more, and out as a pull request
  const again = errors(repo); prove(repo, again.id); store.decideProposal(repo, again.id, 'apply')
  const preview = await previewPublish(repo)
  assert.ok(preview.files.some(f => f.path === made), JSON.stringify(preview.files.map(f => f.path)))
  await publish(repo, { title: preview.title, digest: preview.digest, mode: 'new' })
  const branch = git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').find(b => b !== 'main')!
  assert.match(git(remote, 'show', branch + ':' + made), /export function ErrorMessage/)
})
const readdir = (path: string) => { const found = git(path, 'status', '--porcelain', '-uall', 'src').split('\n').map(l => l.slice(2).trim()).find(f => /error-?message\.tsx$/i.test(f)); assert.ok(found, file); return found }

test('Undo stays away while a newer file uses the component, and says which', () => {
  const { repo, path } = app(), draft = errors(repo); prove(repo, draft.id); store.decideProposal(repo, draft.id, 'apply')
  const from = './' + readdir(path).replace(/^src\//, '').replace(/\.tsx$/, '')
  writeFileSync(join(path, 'src/new.tsx'), `import { ErrorMessage } from '${from}'\nexport const New = () => <ErrorMessage>New</ErrorMessage>\n`)
  assert.throws(() => store.draftRevert(repo, draft.id, 'Declar'), /new\.tsx uses ErrorMessage now, so undoing this would break it/)
  assert.equal(store.proposalsOf(repo).some(p => p.revertOf === draft.id), false, 'and nothing waits half drafted')
  rmSync(join(path, 'src/new.tsx')); store.draftRevert(repo, draft.id, 'Declar')
})

test('nothing is written over a file that came meanwhile, through a link, or after the code changed', () => {
  const blocked = (change: (path: string) => void) => {
    const { repo, path } = app(), draft = errors(repo); prove(repo, draft.id)
    change(path)
    const before = readFileSync(join(path, 'src/a.tsx'), 'utf8')
    assert.throws(() => store.decideProposal(repo, draft.id, 'apply'), /changed since this was checked/)
    assert.equal(readFileSync(join(path, 'src/a.tsx'), 'utf8'), before)
    assert.equal(store.proposalsOf(repo).find(p => p.id === draft.id)!.status, 'pending')
  }
  const at = (path: string) => join(path, (() => { const { repo } = { repo: store.getRepo(path) }; return store.proposalsOf(repo)[0].changes[0].kind === 'code' ? (store.proposalsOf(repo)[0].changes[0] as { id: string }).id : '' })())
  blocked(path => writeFileSync(at(path), 'mine'))
  blocked(path => writeFileSync(join(path, 'src/a.tsx'), '// hello\n' + files['src/a.tsx']))
  blocked(path => writeFileSync(join(path, 'src/d.tsx'), page('D', err('One more'))))
  const { repo, path } = app(), draft = errors(repo); prove(repo, draft.id)
  symlinkSync(join(root, 'outside.tsx'), at(path))
  assert.throws(() => store.decideProposal(repo, draft.id, 'apply'))
  assert.equal(existsSync(join(root, 'outside.tsx')), false)
})
test('the question keeps the agent’s sentence only when Declar counted its numbers, and made-up words for a card; without them it is as before', () => {
  const kinds = [{ places: 5 }, { places: 3 }], line = 'In 8 places, your app cuts off a long name with “…”. 5 of them show a person and 3 show a project.'
  assert.equal(aboutLine('  ' + line.replace('. ', '.\n '), kinds), line)
  for (const wrong of [undefined, ' ', line.replace('8', '9'), line.replace('8', '80'), 'All 1,000 cut a name.', 'a'.repeat(241)]) assert.equal(aboutLine(wrong, kinds), undefined, wrong)
  assert.equal(aboutLine('They all cut off a long name.', kinds), 'They all cut off a long name.')
  const question = (more: object, example?: string) => { const { repo } = app(), p = group(repo, 'p')
    return (draftPart(repo, { title: 'Note', name: 'Note', purpose: 'A short note', sure: false, looks: [{ id: p.id }], kinds: [{ what: 'Person', does: 'Shows a person', places: [1, 2], ...(example === undefined ? {} : { example }) }, { what: 'Project', does: 'Shows a project', places: [3] }], ...more }, 'Declar').origin as PartOrigin).question }
  const plain = { kinds: [{ what: 'Person', does: 'Shows a person', places: 2 }, { what: 'Project', does: 'Shows a project', places: 1 }] }
  assert.deepEqual(question({}), plain)
  assert.deepEqual(question({ about: '7 of them differ.' }, ' '), plain, 'a wrong count and an empty example are left out')
  assert.deepEqual(question({}, 'x'.repeat(61)), plain)
  assert.deepEqual(question({ about: '2 show a person and 1 shows a project.' }, 'Alexandra Montgomery-Williams'), { kinds: [{ ...plain.kinds[0], example: 'Alexandra Montgomery-Williams' }, plain.kinds[1]], about: '2 show a person and 1 shows a project.' })
})
test('what deletes is never one thing with what doesn’t, and an unsure group asks', async () => {
  const { repo } = app(), buttons = group(repo, 'button')
  const ask = { title: 'Red button', name: 'RedButton', purpose: 'A red button', sure: false, looks: [{ id: buttons.id }], kinds: [{ what: 'Buy', does: 'Saves', places: [1, 2] }, { what: 'Delete', does: 'Deletes it', places: [3] }] }
  assert.throws(() => draftPart(repo, ask, 'Declar'), /stay separate/)
  assert.throws(() => draftPart(repo, { ...ask, looks: [{ id: group(repo, 'p').id }], kinds: [{ what: 'Link', does: 'Opens a', places: [1, 2] }, { what: 'link ', does: 'Opens b', places: [3] }] }, 'Declar'), /same name/)
  const p = group(repo, 'p'), note = () => draftPart(repo, { ...ask, title: 'Note', name: 'Note', looks: [{ id: p.id }] }, 'Declar')
  let asked = note()
  assert.equal(partsForAgent(repo).groups.some(g => g.id === p.id), false, 'a group that waits isn’t offered twice')
  assert.match((await followPart(repo, asked.id, never, () => undefined)).text, /Are these the same thing\?$/)
  assert.match((await followPart(repo, asked.id, never, () => undefined, 'next')).text, /^Next, your note: 3 copies in \d files?\. They look the same, but they may be two things: Buy \(2 places\) and Delete \(1 place\)\./)
  assert.throws(() => store.decideProposal(repo, asked.id, 'apply'), /Answer the question/)
  // Same thing isn't the OK to run the app: that is asked first, with the commands it runs, and nothing runs until then
  const same = await answerPart(repo, asked.id, 'same', never, () => assert.fail('nothing runs before the OK'))
  if (canBox()) assert.equal((store.proposalsOf(repo).find(p => p.id === asked.id)!.origin as PartOrigin).runs, 'npm run build and npm run dev')
  // Where no copy can be run, the change can't be checked: it is dropped, says so, and may be asked for again
  else {
    assert.equal(store.proposalsOf(repo).length, 0)
    assert.match(same.text, /I can only run a copy of your app safely on a Mac for now\. Nothing was changed\.$/)
    asked = note()
  }
  assert.match((await answerPart(repo, asked.id, 'separate', never, () => undefined)).text, /^Kept separate/)
  assert.equal(store.proposalsOf(repo).length, 0)
  assert.equal(partsForAgent(repo).groups.some(g => g.id === p.id), false, 'and it isn’t asked about again')
})
test('Not now drops the change and nothing else, so it can be asked for again', async () => {
  const { repo, path } = app(), draft = errors(repo)
  assert.match((await answerPart(repo, draft.id, 'later', never, () => undefined)).text, /^Nothing was changed\. I can’t clean up a part without checking it first\.$/)
  assert.equal(store.proposalsOf(repo).length, 0); assert.equal(git(path, 'status', '--porcelain'), ''); assert.ok(group(repo, 'p'))
})
test('a rejected component isn’t offered again', () => {
  const { repo } = app(), draft = errors(repo); prove(repo, draft.id)
  const item = store.decideProposal(repo, draft.id, 'reject').proposals.find(p => p.id === draft.id)!
  assert.match(decidedPart(repo, item, 'reject').text, /^Rejected\. Nothing changed\./)
  assert.equal(partsForAgent(repo).groups.some(g => g.tag === 'p'), false)
})
test('a kind of app the check isn’t proven on is told so before anything is drafted or built', async () => {
  const said = 'I can only clean up components in apps made with Next.js, Vite, or Create React App for now. Nothing was changed.'
  const set = (path: string, dev: string, packages = {}) => writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { [/^(react-scripts|craco) /.test(dev) ? 'start' : 'dev']: dev, build: 'vite build' }, dependencies: { react: '19.0.0', ...packages } }))
  const { repo, path } = app(), id = group(repo, 'p').id, ask = { title: 'Error message', name: 'ErrorMessage', purpose: 'Says what went wrong', looks: [{ id }] }
  const off: [string, object?][] = [['astro dev'], ['react-router dev', { vite: '7' }], ['remix vite:dev', { vite: '7' }], ['webpack serve'], ['node server.js'], ['craco start', { 'react-scripts': '5' }]]
  for (const [dev, packages] of off) {
    set(path, dev, packages)
    assert.deepEqual(partsForAgent(repo), { groups: [], say: said }, dev)
    assert.throws(() => draftPart(repo, { ...ask, sure: true }, 'Declar'), new RegExp('I can only clean up components in apps made with Next\\.js, Vite, or Create React App for now'), dev)
    assert.equal(store.proposalsOf(repo).length, 0)
    if (canBox()) await assert.rejects(proveInApp(repo, ask, never, () => assert.fail(dev + ': nothing is built')), /I can only clean up components in apps made with Next\.js, Vite, or Create React App for now/)
  }
  for (const [dev, packages] of [['next dev'], ['next'], ['next -p 4000'], ['next dev --turbopack'], ['vite'], ['vite dev --port 4000'], ['NODE_ENV=development vite'], ['react-scripts start'], ['node server.js', { next: '15' }]] as [string, object?][]) { set(path, dev, packages); assert.ok(group(repo, 'p'), dev) }
  // A draft from before, in an app that now runs something else: dropped, and the part isn't marked as turned down
  set(path, 'vite'); const draft = errors(repo); set(path, 'astro dev')
  if (canBox()) { assert.ok((await answerPart(repo, draft.id, 'check', never, () => undefined)).text.endsWith(said)); set(path, 'vite'); assert.ok(group(repo, 'p')) }
})
test('once a check found parts on no page it opened, the count is of what can still be checked', () => {
  const { repo, path } = app(), title = (text: string) => `<h2 className="text-lg font-bold text-zinc-900">${text}</h2>`
  writeFileSync(join(path, 'src/d.tsx'), page('D', [title('One'), title('Two'), title('Three')].join('\n      ')))
  const button = group(repo, 'button').id, heading = group(repo, 'h2').id, item = { id: 'x', title: 'Error message', changes: [], origin: { kind: 'part', places: [1, 2, 3], ask: { looks: [{ id: group(repo, 'p').id }] } } } as unknown as Parameters<typeof decidedPart>[1]
  const said = (unseen?: string[]) => { keepParts(repo, kept => ({ ...kept, unseen })); return decidedPart(repo, item, 'reject').text }
  assert.equal(said(), 'Rejected. Nothing changed. 2 more parts are written out more than once.')
  assert.equal(said([]), 'Rejected. Nothing changed. 2 more parts are written out more than once.')
  assert.equal(said([button]), 'Rejected. Nothing changed. I can still check 1 more part.')
  assert.equal(said([button, heading]), 'Rejected. Nothing changed. That was the last one I can check.')
})
test('parts a check saw on no page it opened are counted, with the reason, and the agent is told', async () => {
  const { repo, path } = app(), title = (text: string) => `<h2 className="text-lg font-bold text-zinc-900">${text}</h2>`
  writeFileSync(join(path, 'src/d.tsx'), page('D', [title('One'), title('Two'), title('Three')].join('\n      ')))
  const button = group(repo, 'button').id, heading = group(repo, 'h2').id, told = () => (partsForAgent(repo, true) as { leftOut?: string }).leftOut
  const hide = (unseen: string[]) => keepParts(repo, kept => ({ ...kept, unseen }))
  assert.equal(leftOut(repo), undefined); assert.equal(told(), undefined)
  hide([button])
  assert.equal(leftOut(repo), '1 more part is written out more than once, but I left it as it is, because it didn’t show on a page I could compare.')
  assert.equal(told(), leftOut(repo))
  hide([button, heading])
  assert.equal(leftOut(repo), '2 more parts are written out more than once, but I left them as they are, because none of them showed on a page I could compare.')
  // The first words of a new conversation count what can still be checked too
  const first = async (unseen: string[]) => { hide(unseen); const { id } = errors(repo), { text } = await followPart(repo, id, never, () => undefined); store.dropProposal(repo, id); return text }
  assert.match(await first([]), /^3 groups of parts are written out more than once in your code\. We’ll take them one at a time\.\n\nFirst, your error message/)
  assert.match(await first([heading]), /^I can still check 2 more parts\. We’ll take them one at a time\.\n\nFirst, your error message/)
  assert.match(await first([button, heading]), /^I can still check 1 more part: your error message/)
})
test('only Declar’s own agent has the tools, and no agent can send a new file itself', () => {
  assert.ok(ownOnly.has('make_component') && ownOnly.has('read_repeated_parts'))
  const { repo } = app()
  assert.throws(() => systemTool(repo, 'propose_change', { title: 'x', rationale: 'y', changes: [{ kind: 'code', id: 'src/new.tsx', value: { file: 'new', edits: [{ line: 1, before: '', after: 'x' }] } }] }, { author: 'Claude' }))
})
test('TanStack Router: a part is looked for on the pages that draw it, by the address each page file says', async () => {
  const { repo, path } = app(), route = (address: string, name: string, from: string) => `import { createFileRoute } from '@tanstack/react-router'\nimport { ${name} } from '${from}'\nexport const Route = createFileRoute('${address}')({ component: ${name} })\n`
  const added = { 'src/routes/(auth)/sign-in.tsx': route('/(auth)/sign-in', 'A', '../../a'), 'src/routes/_app/b.index.tsx': route('/_app/b/', 'B', '../../b'), 'src/routes/orders.$id.tsx': route('/orders/$id', 'Card', '../components/card'), 'src/routes/about.tsx': route('/about', 'C', '../c') }
  for (const [file, text] of Object.entries(added)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  const { readParts } = await import('../server/parts.ts')
  assert.deepEqual(readParts(repo).groups.find(g => g.tag === 'p')!.pages, ['/b', '/sign-in'])
})

test('a copy that doesn’t build either way is said once, and no part is tried again until the app changes', { skip: !canBox() }, async () => {
  // No vite is installed here, so its build script fails with the change and without it
  const { repo, path } = app(), draft = errors(repo), said = 'I left these as they are, because a copy of your app doesn’t build, with or without this change. Nothing was changed.'
  const answer = await answerPart(repo, draft.id, 'check', never, () => undefined)
  assert.ok(answer.text.endsWith(said), answer.text)
  assert.equal(answer.next, undefined)
  assert.deepEqual(partsForAgent(repo), { groups: [], say: said })
  writeFileSync(join(path, 'src/c.tsx'), readFileSync(join(path, 'src/c.tsx'), 'utf8') + '\n')
  assert.ok(group(repo, 'p'), 'an edit asks afresh')
})
test('a dev script that is only next runs as next dev', { skip: !canBox() }, () => {
  const { repo, path } = app(), ask = { title: 'Error message', name: 'ErrorMessage', purpose: 'Says what went wrong', looks: [{ id: group(repo, 'p').id }] }
  const runs = (dev: string) => { writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { dev, build: 'next build' }, dependencies: { react: '19.0.0', next: '15' } })); return commandsFor(repo, ask) }
  for (const dev of ['next', 'next --turbo', 'next dev']) assert.match(runs(dev)!, /run build and \w+ run dev$/, dev)
  for (const dev of ['next start', 'next build', 'next && node seed.js']) assert.equal(runs(dev), undefined, dev)
})

test('a page opens at the address its router gives it: after a # in a hash router, and under Vite’s base', async () => {
  const { readParts } = await import('../server/parts.ts')
  const pages = (router: string, base?: string, more: Record<string, string> = {}) => {
    const { repo, path } = app()
    const added: Record<string, string> = { 'src/pages/AboutPage.tsx': "import { A } from '../a'\nexport const AboutPage = () => <A />\n", 'src/pages/Home.tsx': "import { B } from '../b'\nexport default function Home() { return <B /> }\n",
      'src/pages/Forms.tsx': 'export const Forms = () => <i />\n', 'src/App.tsx': `import { ${router}, Routes, Route } from 'react-router-dom'\nimport { lazy } from 'react'\nimport { AboutPage } from './pages/AboutPage'\nimport { Forms } from './pages/Forms'\nconst Home = lazy(() => import('./pages/Home'))\nexport const App = () => <Router><Routes>\n  <Route path="/" element={<Home />} />\n  <Route path="/about-us" element={<AboutPage />} />\n  <Route path="/forms" element={<Forms />} />\n</Routes></Router>\n`,
      ...(base ? { 'vite.config.ts': `export default defineConfig({\n  // base: '/old/',\n  base: ${base},\n})\n` } : {}), ...more }
    for (const [file, text] of Object.entries(added)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
    return readParts(repo).groups.find(g => g.tag === 'p')!.pages
  }
  assert.deepEqual(pages('BrowserRouter as Router'), ['/', '/about-us'])
  assert.deepEqual(pages('BrowserRouter as Router', "'/shop/'"), ['/shop/', '/shop/about-us'])
  assert.deepEqual(pages('HashRouter as Router'), ['/', '/#/about-us'])
  assert.deepEqual(pages('HashRouter as Router', "'/shop/'"), ['/shop/', '/shop/#/about-us'])
  // Vite's own default, and a base that only its code knows
  for (const base of ["'/'", "'./'", 'process.env.BASE']) assert.deepEqual(pages('HashRouter as Router', base), ['/', '/#/about-us'], base)
  // With both kinds of router, which one draws the page isn't known
  assert.deepEqual(pages('HashRouter as Router', undefined, { 'src/admin.tsx': "import { BrowserRouter } from 'react-router-dom'\n" }), ['/', '/about-us'])
})
test('a link the app left in its copy is never written through', async () => {
  const { placeIn } = await import('../server/screen-proof.ts')
  const copy = join(root, 'linked'), outside = join(root, 'outside')
  mkdirSync(join(copy, 'src'), { recursive: true }); mkdirSync(outside); writeFileSync(join(outside, 'a.tsx'), 'mine')
  symlinkSync(join(outside, 'a.tsx'), join(copy, 'src/a.tsx')); symlinkSync(outside, join(copy, 'src/ui'))
  placeIn(copy, 'src/a.tsx', 'new')
  assert.equal(readFileSync(join(copy, 'src/a.tsx'), 'utf8'), 'new')
  assert.throws(() => placeIn(copy, 'src/ui/a.tsx', 'new'), /changes its own files/)
  assert.throws(() => placeIn(copy, 'src/ui/a.tsx', undefined), /changes its own files/)
  assert.equal(readFileSync(join(outside, 'a.tsx'), 'utf8'), 'mine')
  placeIn(copy, 'src/new/b.tsx', 'b'); placeIn(copy, 'src/new/b.tsx', 'c'); assert.equal(readFileSync(join(copy, 'src/new/b.tsx'), 'utf8'), 'c')
  placeIn(copy, 'src/new/b.tsx', undefined); assert.equal(existsSync(join(copy, 'src/new/b.tsx')), false)
})

test('Create React App: warnings the app already has don’t stop the check, one the change brings does', { skip: !canBox() }, async () => {
  const { repo, path } = app(), stop = new AbortController(), steps: string[] = []
  writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { start: 'react-scripts start', build: 'react-scripts build' }, dependencies: { react: '19.0.0' } }))
  mkdirSync(join(path, 'node_modules/.bin'), { recursive: true })
  // As react-scripts 5 does: where CI is set, a warning ends the build with 1
  const builds = (warned: string) => writeFileSync(join(path, 'node_modules/.bin/react-scripts'), `#!/usr/bin/env node\nconst made = require('fs').existsSync('src/components/error-message.tsx')\nif (process.env.CI && process.env.CI.toLowerCase() !== 'false' && (${warned})) { console.log('Treating warnings as errors because process.env.CI = true.'); process.exit(1) }\n`, { mode: 0o755 })
  const ask = { title: 'Error message', name: 'ErrorMessage', purpose: 'Says what went wrong', looks: [{ id: group(repo, 'p').id }] }
  builds('true')
  await assert.rejects(proveInApp(repo, ask, stop.signal, (text, done) => { steps.push(text); if (done) stop.abort() }))
  assert.ok(steps.includes('Built a copy of your app'), steps.join(', '))
  builds('made')
  await assert.rejects(proveInApp(repo, ask, never), /^Error: your app didn’t build$/)
})
