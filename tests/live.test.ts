// The live component's checks that need no app: what an example may be, and what the door gives out
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, request } from 'node:http'
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { after, test } from 'node:test'
import { checkExample, textOf } from '../server/examples.ts'
import { clearLeft } from '../server/screen-proof.ts'
import { ownFolder, withKeeper } from '../server/platform.ts'
import { bareLayout, googleFonts, openDoor, servedBy, setFor, wrapperOf } from '../server/live.ts'

const app = { root: '', files: ['src/components/Counter.tsx', 'src/actions.ts', 'vite.config.ts', 'src/app/x/route.ts'], packages: new Set(['react', 'vite', 'lucide-react', 'babel-plugin-preval']), typed: true, text: (f: string) => f === 'src/actions.ts' ? '"use server"; export const go = 1' : '' }
const check = (text: string, name = 'Counter') => checkExample(text, name, app, 'src/declar-live')
const end = ' export default function X() { return <p>x</p> }'

test('an example brings in the app’s own files and packages, by paths that work from where it lies', () => {
  assert.deepEqual(check(`import { Counter } from "/src/components/Counter"; // a note\nexport default function Example(props) { return <Counter label="a" {...props} /> }`),
    { code: '"use client";\nimport { Counter } from "../components/Counter";  \nexport default function Example(props) { return <Counter label="a" {...props} /> }', takes: true })
  assert.match(check(`import { Counter } from '../components/Counter'; import { X as Y } from 'lucide-react';` + end).code, /"\.\.\/components\/Counter"/)
  assert.equal(check(`"use client"; import { Counter } from '../components/Counter'; export default function X() { return <div title="fetch">process.env and node:fs are only words. {({ process: 1 }).process}<Counter /></div> }`).takes, undefined)
})
test('an example that reaches past the page is refused', () => {
  const bad = [`import fs from 'fs';` + end, `import { readFileSync } from 'node:fs';` + end, `const m = await import('node:child_process');` + end, `const n = 'node:' + 'fs'; const m = import(n);` + end, `const f = require('fs');` + end,
    `const f = globalThis['req' + 'uire'];` + end, `const all = import.meta.glob('/**/.env');` + end, `import p from '/etc/passwd?raw';` + end, `import e from '../../.env?raw';` + end, `import e from '../../../other/file';` + end, `import x from 'https://esm.sh/lodash';` + end, `import x from '!!raw-loader!/src/components/Counter';` + end,
    `import x from '/src/components/Counter' with { turbopackLoader: 'raw-loader' };` + end, `import lodash from 'lodash';` + end, `import { cookies } from 'next/headers';` + end, `import 'server-only';` + end, `import { db } from '@/lib/db';` + end, `import { go } from '/src/actions';` + end, `import c from '/vite.config';` + end, `import { GET } from '/src/app/x/route';` + end, `import { build } from 'vite';` + end,
    `export * from 'node:os';` + end, `export async function getServerSideProps() {}` + end, `"use server";` + end, `async function go() { 'use server' }` + end, `const x = process.env.SECRET;` + end, `const x = new Function('return 1')();` + end, `const x = eval('1');` + end, `fetch('/api/delete');` + end, 'Sure! Here it is.', 'const x = 1',
    `import x = require('fs');` + end, `let x: import('node:fs').Stats;` + end, `export = 1;`, `X.y = 1;` + end]
  for (const text of bad) assert.throws(() => check(text), Error, text)
  // Taking a note out may not join two words or two lines into something else
  assert.match(check('const a = 1 /* x\n */ const b = 2;' + end).code, /1 \n const b/)
  assert.match(check('const a = typeof/**/window;' + end).code, /typeof window/)
  // A compiler can be told to run a file by a note in it
  assert.doesNotMatch(check('// @preval\n/* @jsxImportSource evil */' + end).code, /preval|evil/)
})
test('the door gives out files that are there, and never asks the app about any other address', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-door-'))), at = (path: string) => new URL(path, 'http://127.0.0.1:1')
  after(() => rmSync(dir, { recursive: true, force: true }))
  for (const f of ['copy/src/a.tsx', 'copy/public/logo.svg', 'copy/.env', 'copy/.next/dev/static/chunks/a.js', 'secret.js']) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), 'x') }
  symlinkSync(join(dir, 'secret.js'), join(dir, 'copy/src/link.js'))
  const copy = join(dir, 'copy'), vite = servedBy('vite', copy, copy, '', ''), next = servedBy('next', copy, copy, '/shop', '.next'), cra = servedBy('react-scripts', copy, copy, '', '')
  assert.deepEqual(vite(at('/src/a.tsx?t=17')), { make: '/src/a.tsx?t=17' })
  assert.deepEqual(vite(at('/logo.svg?data=secret')), { read: join(copy, 'public/logo.svg') })
  for (const path of ['/trap/image.svg?d=x', '/api/logout.svg', '/src/a.tsx?d=secret', '/.env', '/.env?raw', '/src/link.js', '/@fs' + join(dir, 'secret.js'), '/%2e%2e/secret.js', '/src/%00', '/@id//etc/passwd', '/@id/../secret.js', '/@id/./.env', '/@id/react?raw']) assert.equal(vite(at(path)), undefined, path)
  assert.deepEqual(next(at('/shop/_next/static/chunks/a.js')), { read: join(copy, '.next/dev/static/chunks/a.js') })
  assert.deepEqual(next(at('/_next/image?url=%2Flogo.svg&w=64&q=75')), { read: join(copy, 'public/logo.svg') })
  for (const path of ['/api/logout.svg', '/src/a.tsx', '/_next/static/gone.js', '/_next/static/../../../.env', '/_next/image?url=https%3A%2F%2Fevil.test%2Fa.png', '/_next/data/x.json']) assert.equal(next(at(path)), undefined, path)
  assert.deepEqual(cra(at('/static/js/bundle.js?x=secret')), { make: '/static/js/bundle.js' })
  assert.equal(cra(at('/api/logout.svg')), undefined)
})
test('only a component’s code goes to the agent: nothing outside the app, hidden, or of another kind', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-text-'))), repo = { path: join(dir, 'app') } as Parameters<typeof textOf>[0]
  after(() => rmSync(dir, { recursive: true, force: true }))
  for (const f of ['app/src/a.tsx', 'app/.env', 'app/.git/x.js', 'app/keys.json', 'secret.js']) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), 'x') }
  symlinkSync(join(dir, 'secret.js'), join(dir, 'app/src/link.js'))
  assert.equal(textOf(repo, 'src/a.tsx'), 'x')
  for (const f of ['.env', '.git/x.js', 'keys.json', '../secret.js', 'src/link.js', join(dir, 'secret.js'), 'src']) assert.equal(textOf(repo, f), undefined, f)
})
test('the door answers only to its own made-up name', async () => {
  const door = await openDoor(() => 'http://127.0.0.1:1'), dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-name-'))), file = join(dir, 'a.js'), port = +new URL(door.origin).port
  after(() => { door.close(); rmSync(dir, { recursive: true, force: true }) })
  writeFileSync(file, 'x')
  door.to = { port: 1, page: '/', serves: () => ({ read: file }) }
  const ask = (host: string) => new Promise<number | undefined>(done => request({ host: '127.0.0.1', port, path: '/a.js', headers: { host, 'sec-fetch-dest': 'script' } }, res => { res.resume(); done(res.statusCode) }).end())
  assert.equal(await ask(door.origin.slice(7)), 200)
  for (const host of ['127.0.0.1:' + port, 'localhost:' + port, 'x.localhost:' + port]) assert.equal(await ask(host), 403, host)
})
test('a root layout keeps its fonts and classes, and loses its menus and providers', () => {
  assert.equal(bareLayout(`const f = Inter(); export default function L({ children }) { return (<Clerk><html className={f.variable}><body className="bg"><Nav /><main>{children}</main></body></html></Clerk>) }`),
    `const f = Inter(); export default function L({ children }) { return (<html className={f.variable}><body className="bg">{children}</body></html>) }`)
  assert.equal(bareLayout(`import { Inter } from 'next/font/google'; import { Nav } from './nav'; export default function L({ children }) { return <html className={Inter}><body><Nav />{children}</body></html> }`, () => ['./nav.css']),
    `import { Inter } from 'next/font/google'; import "./nav.css"; export default function L({ children }) { return <html className={Inter}><body>{children}</body></html> }`)
  assert.equal(bareLayout(`export default function L({ children }) { return <Shell>{children}</Shell> }`), undefined)
})
test('the class an app’s rules sit under is found only when most do', () => {
  assert.equal(wrapperOf([Array.from({ length: 30 }, (_, i) => `.d .x${i} { color: red }`).join('\n')]), 'd')
  assert.equal(wrapperOf([Array.from({ length: 30 }, (_, i) => `.dark .x${i} { color: red }`).join('\n') + Array.from({ length: 99 }, (_, i) => `.y${i} { color: red }`).join('\n')]), undefined)
})
test('a Next app with a pages folder opens on the component: its stylesheets stay, its providers go, and nothing draws on its server', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-pages-')))
  after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [f, text] of Object.entries({ 'package.json': '{}', 'tsconfig.json': '{}', 'pages/_app.tsx': `import '../styles/a.css';\nimport { Room } from '../room';\nexport default function App({ Component }) { return <Room><Component /></Room> }`, 'room.tsx': 'export const Room = 1', 'styles/a.css': 'a{}' })) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), text) }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  const set = setFor({ path: dir } as Parameters<typeof setFor>[0], '', { name: 'next', major: 14, react: 18 }, { button: { code: 'x', of: '' } })
  assert.equal(set.page, '/declar-live')
  assert.match(set.files.get('pages/_app.tsx')!, /import "\.\.\/styles\/a\.css"/)
  assert.doesNotMatch(set.files.get('pages/_app.tsx')!, /Room/)
  assert.match(set.files.get('pages/declar-live.tsx')!, /ssr: false/)
  // The page says how new it is, in what Next itself writes: that is how Declar knows Next has heard of an edit
  assert.equal(set.marked, 'pages/declar-live.tsx'); assert.match(set.files.get(set.marked!)!, /<Stage \/><template data-declar="declar-turn-0" \/>/)
})
test('the door fetches only the Google stylesheets the app itself names', async () => {
  const fonts = googleFonts('http://door'), was = globalThis.fetch, asked: string[] = []
  after(() => { globalThis.fetch = was })
  globalThis.fetch = (async (url: string) => { asked.push(url); return new Response(url.includes('css2') ? 'src:url(https://fonts.gstatic.com/s/inter/v1/a.woff2)' : 'font') }) as typeof fetch
  const text = fonts.swap(`<link href="https://fonts.googleapis.com/css2?family=Inter&amp;display=swap"><link href="https://evil.test/css2?x">`), path = /http:\/\/door(\/declar-fonts\/\w+\.css)/.exec(text)![1]
  assert.match(text, /evil\.test/)
  assert.equal(await fonts.read('/declar-fonts/other.css'), undefined)
  const css = (await fonts.read(path))!.toString(), font = /door(\/declar-fonts\/\w+\.woff2)/.exec(css)![1]
  assert.equal((await fonts.read(font))!.toString(), 'font')
  assert.deepEqual(asked, ['https://fonts.googleapis.com/css2?family=Inter&display=swap', 'https://fonts.gstatic.com/s/inter/v1/a.woff2'])
})
test('Declar’s own folders can’t be changed by others, whatever the computer’s default', { skip: process.platform === 'win32' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-own-'))), was = process.umask(0o002), mode = (path: string) => (statSync(path).mode & 0o777).toString(8)
  after(() => rmSync(dir, { recursive: true, force: true }))
  try {
    mkdirSync(join(dir, 'had')); assert.equal(mode(join(dir, 'had')), '775')
    ownFolder(join(dir, 'had')); ownFolder(join(dir, 'new/tmp'))
  } finally { process.umask(was) }
  assert.deepEqual(['had', 'new', 'new/tmp'].map(f => mode(join(dir, f))), ['755', '700', '700'])
})
test('a program Declar started ends when Declar is killed outright', { skip: process.platform === 'win32' }, async () => {
  const run = withKeeper({ file: process.execPath, args: ['-e', 'console.log(process.pid);setInterval(()=>{},1e3)'] })
  // Stands for Declar: it starts the program, says its number, and is then killed
  const declar = spawn(process.execPath, ['-e', `const c=require('child_process').spawn(${JSON.stringify(run.file)},${JSON.stringify(run.args)},{detached:true,stdio:['pipe','inherit','inherit']});setInterval(()=>c.pid,1e3)`], { stdio: ['ignore', 'pipe', 'ignore'] })
  const pid = Number(await new Promise<string>(done => declar.stdout!.once('data', d => done(String(d)))))
  process.kill(pid, 0)
  declar.kill('SIGKILL')
  for (let i = 0; i < 50; i++) { try { process.kill(pid, 0) } catch { return } await new Promise(done => setTimeout(done, 100)) }
  assert.fail('It still runs')
})
test('a page the app marks to be loaded ahead of time loses that mark at the door', async () => {
  const app = createServer((_, res) => res.setHeader('content-type', 'text/html').end('<html><head><link rel="prerender" href="https://a.example/x"><link href="/a.css" rel=\'stylesheet prerender\'><link rel="stylesheet" href="/b.css"></head><body></body></html>'))
  await new Promise<void>(done => app.listen(0, '127.0.0.1', done))
  const door = await openDoor(() => 'http://127.0.0.1:1')
  after(() => { door.close(); app.close() })
  door.to = { port: (app.address() as { port: number }).port, page: '/', serves: () => undefined }
  const text = await new Promise<string>(done => request({ host: '127.0.0.1', port: +new URL(door.origin).port, path: '/', headers: { host: door.origin.slice(7), 'sec-fetch-dest': 'iframe' } }, res => { let all = ''; res.on('data', d => { all += d }); res.on('end', () => done(all)) }).end())
  assert.match(text, /href="\/b\.css"/); assert.doesNotMatch(text.replace(/<script>.*?<\/script>/s, ''), /prerender/)
})
test('what a Declar that was killed left behind is taken away, and one that still runs keeps its copy', { skip: process.platform === 'win32' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-left-')))
  after(() => rmSync(dir, { recursive: true, force: true }))
  const at = (pid: number) => join(dir, 'parts-' + pid + '-01234567-89ab-cdef-0123-456789abcdef'), gone = Number(execFileSync(process.execPath, ['-p', 'process.pid']))
  for (const pid of [gone, process.pid]) mkdirSync(at(pid))
  clearLeft(dir)
  assert.equal(existsSync(at(gone)), false); assert.equal(existsSync(at(process.pid)), true)
})
