// A TanStack Start app: a server draws its pages, and server code lies beside the rest. The copy starts none of it, and none of its text
// comes out. Start itself isn't installed here: the test's own stand-in has its parts by the same names, and does what they do
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'declar-live-start-')))
process.env.DECLAR_DATA_DIR = join(root, 'data')
after(() => rmSync(root, { recursive: true, force: true }))
const { openDoor, runCopy, servesRoute } = await import('../server/live.ts'), { getRepo } = await import('../server/store.ts')

/** Start's plugins: one takes the inside of a server function out of what a browser gets, one answers every page by running the app */
const start = (parts: string) => `const names = ${parts}
const all = {
  compiler: { name: 'tanstack-start-core::server-fn:client', transform(code, id) { if (/functions\\.js$/.test(id)) return { code: code.replace(/\\.handler\\(.*\\)/, '.handler("asks the server")'), map: { version: 3, sources: ['functions.js'], sourcesContent: [code], names: [], mappings: 'AAAA' } } } },
  // As Start's own does it: only for a file's bare address, and only for a route it knows
  routes: { name: 'tanstack-router:code-splitter:compile-reference-file', enforce: 'pre', transform(code, id) { if (/thing\\.js$/.test(id)) return code.replace(/server: .*(?= \\}\\))/, '') } },
  pages: { name: 'tanstack-start-core:dev-server', configureServer(server) { return () => server.middlewares.use(async (req, res) => { await server.ssrLoadModule('/src/lib/functions.js'); res.end('PLANTED drawn by the server') }) } },
  loads: { name: 'an-add-on', async configureServer(server) { await server.ssrLoadModule('/src/lib/functions.js') } },
  // From 1.168 on: parts of a file by a word in the address, which hold what the compiler would have taken out
  parts: { name: 'tanstack-start-core:compiler-virtual-module', enforce: 'pre', load(id) { if (/[?&](tss-hydrate=|tss-serverfn-split|server-fn-module-lookup)/.test(id)) return 'export const part = "PLANTED part of a file"' } },
  entry: { name: 'tanstack-start-core:dev-client-entry' }, run: { name: 'tanstack-start-core:test-run-router-entry' },
  strange: { name: 'tanstack-start-core:made-up-later' }
}
export const tanstackStart = () => [names.map(n => all[n]), Promise.resolve([null])]`

function app(name: string, parts: string[]) {
  const dir = join(root, name)
  for (const [f, text] of Object.entries({
    'package.json': '{"type":"module","dependencies":{"react":"19","react-dom":"19","@tanstack/react-start":"1"},"devDependencies":{"vite":"7"}}',
    'node_modules/@tanstack/react-start/package.json': '{"name":"@tanstack/react-start","version":"1.0.0","type":"module","exports":{".":"./index.js","./plugin":"./plugin.js"}}',
    'node_modules/@tanstack/react-start/index.js': 'export const createServerFn = () => ({ handler: f => f })',
    'node_modules/@tanstack/react-start/plugin.js': start(JSON.stringify(parts)),
    'vite.config.js': 'import { tanstackStart } from "@tanstack/react-start/plugin"\nexport default async () => ({ esbuild: { jsx: "automatic" }, plugins: [tanstackStart()] })',
    'src/styles.css': 'b { color: red }',
    'src/routes/__root.jsx': 'import css from "../styles.css?url"\nexport const Shell = () => <html lang="en" className="dark"><body className="calm">{css}</body></html>',
    'src/lib/keys.server.js': 'export const key = "PLANTED in a server-only file"',
    'src/server/data.js': 'export const data = "PLANTED in the server folder"',
    'src/lib/functions.js': 'import { createServerFn } from "@tanstack/react-start"\nglobalThis.process?.stdout?.write("PLANTED ran")\nexport const save = createServerFn().handler(() => "PLANTED in a server function")',
    'src/routes/api.thing.js': 'const createFileRoute = path => options => options\nexport const Route = createFileRoute("/api/thing")({ server: { handlers: { GET: () => "PLANTED in a route" } } })',
    'src/routes/unknown.js': 'const createFileRoute = path => options => options\nexport const Route = createFileRoute("/unknown")({ server: { handlers: { GET: () => "PLANTED in a route nobody knows" } } })',
    'src/components/Save.jsx': 'import { save } from "../lib/functions.js"\nexport function Save() { return <b onClick={save}>Save</b> }'
  })) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  // Its packages lie in the app itself, as an install puts them: a link that leads out of an app isn't followed
  const left = ['vite', 'react', 'react-dom']
  for (const one of left) { if (existsSync(join(dir, 'node_modules', one))) continue; const from = realpathSync(join('node_modules', one)); cpSync(from, join(dir, 'node_modules', one), { recursive: true, mode: constants.COPYFILE_FICLONE }); const its = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')); left.push(...Object.keys(its.dependencies ?? {}), ...Object.keys(its.optionalDependencies ?? {}).filter(d => existsSync(join('node_modules', d)))) }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return getRepo(dir)
}
const example = { save: { code: 'import { Save } from "../components/Save";\nexport default function Example() { return <Save /> }', of: 'x' } }
const ask = (origin: string, path: string, kind = 'script') => new Promise<{ status: number; text: string }>((done, fail) => { const { host, port } = new URL(origin); request({ host: '127.0.0.1', port, path, headers: { host, 'sec-fetch-dest': kind } }, res => { let text = ''; res.setEncoding('utf8'); res.on('data', d => { text += d }); res.on('end', () => done({ status: res.statusCode!, text })) }).on('error', fail).end() })
const inside = (text: string) => text + [...text.matchAll(/base64,([\w+/=]+)/g)].map(m => Buffer.from(m[1], 'base64').toString()).join('')

test('a TanStack Start app opens on a component, and its server code neither runs nor comes out', { timeout: 180_000 }, async () => {
  const door = await openDoor(() => 'http://127.0.0.1:1'), stop = new AbortController()
  let copy: Awaited<ReturnType<typeof runCopy>> | undefined
  try {
    copy = await runCopy(app('app', ['compiler', 'routes', 'pages', 'parts', 'entry', 'run']), '', () => example, door, stop.signal, true)
    const page = await ask(door.origin, '/', 'iframe')
    assert.equal(page.status, 200); assert.match(page.text, /<html lang="en" class="dark">/); assert.match(page.text, /<body class="calm">/); assert.doesNotMatch(page.text, /PLANTED/)
    assert.equal((await ask(door.origin, '/src/components/Save.jsx')).status, 200)
    // Everything the component brings in is still given
    assert.equal(await copy.unloaded!('save'), undefined)
    const fn = await ask(door.origin, '/src/lib/functions.js')
    assert.match(fn.text, /asks the server/); assert.doesNotMatch(inside(fn.text), /in a server function/)
    const dir = join(realpathSync.native(join(root, 'data')), 'runtime'), at = '/@fs/' + join(dir, readdirSync(dir).find(n => /^parts-.*[\da-f]{12}$/.test(n))!).replaceAll('\\', '/').replace(/^\//, '')
    assert.equal((await ask(door.origin, at + '/src/components/Save.jsx')).status, 200)
    for (const path of [...['functions.js/', 'functions.js/?raw', 'functions.js?raw', 'keys.server.js', 'keys.server.js/', 'keys.server.js//', '/keys.server.js'].flatMap(f => ['/src/lib/' + f, at + '/src/lib/' + f]), at + '/src/server/data.js/', at + '/src//server/data.js', '/src/lib/keys.server.js%2F', '/src/lib/functions.js?raw', '/src/lib/functions.js?import&url', '/src/lib/functions.js?tss-serverfn-split', '/src/lib/functions.js?server-fn-module-lookup', '/src/lib/functions.js?import&server-fn-module-lookup', '/src/components/Save.jsx?tss-hydrate=0_abc', '/src/components/Save.jsx?import&tss-hydrate=0_abc', '/src/components/Save.jsx%3Ftss-hydrate=0_abc', '/@id/src/components/Save.jsx?tss-hydrate=0_abc', '/src/lib/FUNCTIONS.JS', '/src/lib/keys.server.js', '/src/lib/KEYS.SERVER.JS', '/src/lib/keys.server', '/src/server/data.js', '/src/SERVER/data.js', '/_serverFn/save']) {
      const got = await ask(door.origin, path)
      assert.notEqual(got.status, 200, path); assert.doesNotMatch(inside(got.text), /PLANTED/, path)
    }
    // A route's server part is taken out only at the file's bare address: a word after it changes nothing, or shuts it
    const words = ['v=1', 'v=abc', 't=1', 'direct', 'import&v=1', 'v=1&import', 't=1&v=1', 'import', 'import&t=17', 'x', 'raw2', 'next-word=1', 'tsr-split=component', 'tsr-shared=1', 'worker', 'url&t=1', 'T=1', 't=1&t=2', '%69mport', '?v=1', '&', '=']
    for (const file of ['/src/routes/api.thing.js', '/src/routes/unknown.js', '/src/lib/functions.js']) for (const base of ['', at, '/@id']) for (const word of ['', ...words]) {
      const path = base + file + (word && '?' + word), got = await ask(door.origin, path)
      assert.doesNotMatch(inside(got.text), /PLANTED (in|part)/, path)
      if (!base && file.includes('api') && ['', 't=1', 'import', 'import&t=17'].includes(word)) assert.equal(got.status, 200, path)
      if (file.includes('unknown')) assert.notEqual(got.status, 200, path)
    }
    assert.doesNotMatch(String(copy.output()), /PLANTED ran/)
  } finally { copy?.stop(); door.close() }
})

for (const [what, parts, why] of [['has a part Declar doesn’t know', ['compiler', 'strange'], /know this version of TanStack Start/], ['has nothing that takes server code out', ['pages'], /know this version of TanStack Start/], ['has an add-on that runs server code', ['compiler', 'loads'], /runs no server code/]] as const)
  test('a TanStack Start app that ' + what + ' is stopped, and says so', { timeout: 120_000 }, async () => {
    const door = await openDoor(() => 'http://127.0.0.1:1')
    try { await assert.rejects(runCopy(app('app' + parts.join(''), [...parts]), '', () => example, door, new AbortController().signal, true).then(copy => copy.stop()), (error: Error & { detail?: string }) => { assert.match(error.message, /didn’t start/); assert.match(error.detail ?? '', why); assert.doesNotMatch(error.detail ?? '', /PLANTED ran/); return true }) }
    finally { door.close() }
  })

test('a route that still has its server part is known by what it says', () => {
  for (const text of ['createFileRoute("/a")({ server: { handlers: {} } })', 'createFileRoute("/a")({ component: A, "server": x })', 'createRootRoute({ server })', 'createFileRoute("/a")({ ["server"]: x })', 'createFileRoute("/a")({ s\\u0065rver: x })', 'createFileRoute("/a")({ server: ']) assert.equal(servesRoute(text), true, text)
  for (const text of ['createFileRoute("/a")({ component: A })', 'const a = "server"; createFileRoute("/a")({})', 'start({ server: { port: 1 } })']) assert.equal(servesRoute(text), false, text)
})
