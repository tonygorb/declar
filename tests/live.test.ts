// The live component's checks that need no app: what an example may be, and what the door gives out
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { checkExample } from '../server/examples.ts'
import { bareLayout, servedBy, wrapperOf } from '../server/live.ts'

const app = { root: '', files: ['src/components/Counter.tsx', 'src/actions.ts'], packages: new Set(['react', 'lucide-react', 'babel-plugin-preval']), typed: true, text: (f: string) => f === 'src/actions.ts' ? '"use server"; export const go = 1' : '' }
const check = (text: string, name = 'Counter') => checkExample(text, name, app, 'src/declar-live')
const end = ' export default function X() { return <p>x</p> }'

test('an example brings in the app’s own files and packages, by paths that work from where it lies', () => {
  assert.deepEqual(check(`import { Counter } from "/src/components/Counter"; // a note\nexport default function Example(props) { return <Counter label="a" {...props} /> }`),
    { code: '"use client";\nimport { Counter } from "../components/Counter"; \nexport default function Example(props) { return <Counter label="a" {...props} /> }', takes: true })
  assert.match(check(`import { Counter } from '../components/Counter'; import { X as Y } from 'lucide-react';` + end).code, /"\.\.\/components\/Counter"/)
  assert.equal(check(`"use client"; import { Counter } from '../components/Counter'; export default function X() { return <div title="fetch">process.env and node:fs are only words. {({ process: 1 }).process}<Counter /></div> }`).takes, undefined)
})
test('an example that reaches past the page is refused', () => {
  const bad = [`import fs from 'fs';` + end, `import { readFileSync } from 'node:fs';` + end, `const m = await import('node:child_process');` + end, `const n = 'node:' + 'fs'; const m = import(n);` + end, `const f = require('fs');` + end,
    `const f = globalThis['req' + 'uire'];` + end, `const all = import.meta.glob('/**/.env');` + end, `import p from '/etc/passwd?raw';` + end, `import e from '../../.env?raw';` + end, `import e from '../../../other/file';` + end, `import x from 'https://esm.sh/lodash';` + end, `import x from '!!raw-loader!/src/components/Counter';` + end,
    `import x from '/src/components/Counter' with { turbopackLoader: 'raw-loader' };` + end, `import lodash from 'lodash';` + end, `import { cookies } from 'next/headers';` + end, `import 'server-only';` + end, `import { db } from '@/lib/db';` + end, `import { go } from '/src/actions';` + end,
    `export * from 'node:os';` + end, `export async function getServerSideProps() {}` + end, `"use server";` + end, `async function go() { 'use server' }` + end, `const x = process.env.SECRET;` + end, `const x = new Function('return 1')();` + end, `const x = eval('1');` + end, `fetch('/api/delete');` + end, 'Sure! Here it is.', 'const x = 1']
  for (const text of bad) assert.throws(() => check(text), Error, text)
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
  for (const path of ['/trap/image.svg?d=x', '/api/logout.svg', '/src/a.tsx?d=secret', '/.env', '/.env?raw', '/src/link.js', '/@fs' + join(dir, 'secret.js'), '/%2e%2e/secret.js', '/src/%00']) assert.equal(vite(at(path)), undefined, path)
  assert.deepEqual(next(at('/shop/_next/static/chunks/a.js')), { read: join(copy, '.next/dev/static/chunks/a.js') })
  assert.deepEqual(next(at('/_next/image?url=%2Flogo.svg&w=64&q=75')), { read: join(copy, 'public/logo.svg') })
  for (const path of ['/api/logout.svg', '/src/a.tsx', '/_next/static/gone.js', '/_next/static/../../../.env', '/_next/image?url=https%3A%2F%2Fevil.test%2Fa.png', '/_next/data/x.json']) assert.equal(next(at(path)), undefined, path)
  assert.deepEqual(cra(at('/static/js/bundle.js?x=secret')), { make: '/static/js/bundle.js' })
  assert.equal(cra(at('/api/logout.svg')), undefined)
})
test('a root layout keeps its fonts and classes, and loses its menus and providers', () => {
  assert.equal(bareLayout(`const f = Inter(); export default function L({ children }) { return (<Clerk><html className={f.variable}><body className="bg"><Nav /><main>{children}</main></body></html></Clerk>) }`),
    `const f = Inter(); export default function L({ children }) { return (<html className={f.variable}><body className="bg">{children}</body></html>) }`)
  assert.equal(bareLayout(`export default function L({ children }) { return <Shell>{children}</Shell> }`), undefined)
})
test('the class an app’s rules sit under is found only when most do', () => {
  assert.equal(wrapperOf([Array.from({ length: 30 }, (_, i) => `.d .x${i} { color: red }`).join('\n')]), 'd')
  assert.equal(wrapperOf([Array.from({ length: 30 }, (_, i) => `.dark .x${i} { color: red }`).join('\n') + Array.from({ length: 99 }, (_, i) => `.y${i} { color: red }`).join('\n')]), undefined)
})
