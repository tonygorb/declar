// Examples come while the page is open: a real app in a real copy, with the first batch there and a second one that arrives late.
// Needs no agent and no browser: what the copy holds is what the page is told, and a frame is given only for what it holds
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'declar-live-late-')))
process.env.DECLAR_DATA_DIR = join(root, 'data')
after(() => rmSync(root, { recursive: true, force: true }))
const { openDoor, runCopy } = await import('../server/live.ts'), { versionsOf } = await import('../server/examples.ts'), { getRepo } = await import('../server/store.ts')

test('an example that arrives after the page opened is built, and only then said to be there', { timeout: 180_000 }, async () => {
  // A busy computer: the dev server hears of a changed file more than a second late
  const slow = 'const late = { name: "late", configureServer(server) { const said = server.watcher.emit; server.watcher.emit = function (...what) { setTimeout(() => said.apply(this, what), 1200); return true } } }\nexport default { plugins: [late], esbuild: { jsx: "automatic" } }'
  const dir = join(root, 'app'), part = (name: string) => `export function ${name}() { return <b>${name}</b> }`
  for (const [f, text] of Object.entries({ 'package.json': '{"type":"module","dependencies":{"react":"19","react-dom":"19"},"devDependencies":{"vite":"7"}}', 'vite.config.js': slow, 'index.html': '<div id="root"></div><script type="module" src="/src/main.jsx"></script>',
    'src/main.jsx': 'import { createRoot } from "react-dom/client"\ncreateRoot(document.getElementById("root")).render(<p>app</p>)', 'src/components/First.jsx': part('First'), 'src/components/Late.jsx': part('Late') })) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  // Its packages lie in the app itself, as an install puts them: a link that leads out of an app isn't followed
  const left = ['vite', 'react', 'react-dom']
  for (const name of left) { if (existsSync(join(dir, 'node_modules', name))) continue; const from = realpathSync(join('node_modules', name)); cpSync(from, join(dir, 'node_modules', name), { recursive: true, mode: constants.COPYFILE_FICLONE }); const its = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')); left.push(...Object.keys({ ...its.dependencies, ...its.optionalDependencies }).filter(n => existsSync(join('node_modules', n)))) }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  const of = (name: string, more = '') => ({ code: `import { ${name} } from "../components/${name}";\nexport default function Example() { return <p>${more}<${name} /></p> }`, of: 'x' })
  let examples: Parameters<typeof versionsOf>[0] & Record<string, { code: string; of: string }> = { first: of('First') }
  const door = await openDoor(() => 'http://127.0.0.1:1'), stop = new AbortController()
  let copy: Awaited<ReturnType<typeof runCopy>> | undefined
  try {
    copy = await runCopy(getRepo(dir), '', () => examples, door, stop.signal, true)
    assert.deepEqual(copy.holds(), versionsOf(examples))
    // Written, but not built yet: the page may not ask for it
    examples = { ...examples, late: of('Late') }
    assert.deepEqual(Object.keys(copy.holds()), ['first'])
    await copy.fresh()
    assert.deepEqual(copy.holds(), versionsOf(examples))
    // Written again: another version, so a frame that shows the first one isn't taken for it
    const was = copy.holds().late
    examples = { ...examples, late: of('Late', 'again ') }
    await copy.fresh()
    assert.notEqual(copy.holds().late, was); assert.equal(copy.holds().first, versionsOf(examples).first)
    // The person edits a component: the first time it is opened again, it is the edited one
    const served = async () => (await fetch(copy!.url + '/src/components/First.jsx')).text()
    assert.match(await served(), /"First"/)
    for (const word of ['Edited', 'Twice']) {
      writeFileSync(join(dir, 'src/components/First.jsx'), part('First').replace('>First<', '>' + word + '<'))
      await copy.fresh()
      assert.match(await served(), new RegExp('"' + word + '"'))
    }
    // A browser says only "Failed to fetch dynamically imported module": the copy says whether a file is broken, and which
    assert.equal(await copy.unloaded!('first'), undefined)
    examples = { ...examples, gone: { code: 'import { Gone } from "../components/Gone";\nexport default function Example() { return <Gone /> }', of: 'x' } }
    await copy.fresh()
    assert.match(await copy.unloaded!('gone') ?? '', /components\/Gone/)
    assert.equal(await copy.unloaded!('late'), undefined)
  } finally { copy?.stop(); door.close() }
})
