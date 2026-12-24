// The pages an app has, read from its code (24 Dec): file routes, routers written in code, and what a link stands for
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { appPages, filled, languageOf, mayAct, never, ownPassword, pageAt, serverRoutes, signInPath } from '../server/pages.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-pages-'))
after(() => rmSync(root, { recursive: true, force: true }))
let n = 0
function pagesOf(dependency: string, files: Record<string, string>) {
  const path = join(root, 'app' + n++)
  for (const [file, text] of Object.entries({ 'package.json': JSON.stringify({ dependencies: { [dependency]: '1' } }), ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-q', path])
  const read = appPages({ id: 'x', path, name: 'x' } as never)
  return { ...read, paths: read.pages.map(page => page.path) }
}
const page = 'export default function Page() { return <main>Hi</main> }'

test('Next app folder: groups leave the address, slots, private folders, API routes and pages that only send you on are left out', () => {
  assert.deepEqual(pagesOf('next', {
    'app/page.tsx': page, 'app/(marketing)/pricing/page.tsx': page, 'src/readme.tsx': page, 'app/blog/[slug]/page.tsx': page, 'app/docs/[[...path]]/page.tsx': page,
    'app/@modal/login/page.tsx': page, 'app/_parts/page.tsx': page, 'app/photo/(.)open/page.tsx': page, 'app/api/route.ts': '', 'app/[locale]/about/page.tsx': page,
    'app/old/page.tsx': "import { redirect } from 'next/navigation'\nexport default function Old() { redirect('/pricing') }"
  }).paths.sort(), ['/', '/about', '/blog/:slug', '/docs', '/pricing'])
})
test('Next pages, Astro, SvelteKit and Nuxt', () => {
  assert.deepEqual(pagesOf('next', { 'pages/index.tsx': page, 'pages/_app.tsx': page, 'pages/api/x.ts': '', 'pages/404.tsx': page, 'pages/team/index.tsx': page }).paths, ['/', '/team'])
  assert.deepEqual(pagesOf('astro', { 'src/pages/index.astro': '', 'src/pages/thank-you.astro': '', 'src/pages/rss.xml.js': '' }).paths, ['/', '/thank-you'])
  assert.deepEqual(pagesOf('@sveltejs/kit', { 'src/routes/+page.svelte': '', 'src/routes/(app)/items/[id=integer]/+page.svelte': '', 'src/routes/+layout.svelte': '' }).paths, ['/', '/items/:id-integer'])
  assert.deepEqual(pagesOf('nuxt', { 'pages/index.vue': '', 'app/pages/users/[id].vue': '' }).paths, ['/', '/users/:id'])
})
test('React Router tags: nested, index, dynamic, redirects and the catch-all left out, a frame in another file', () => {
  const read = pagesOf('react-router-dom', {
    'src/App.tsx': `import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
      export const App = () => <BrowserRouter><Routes>
        <Route path="/" element={<Home />} /><Route path="old" element={<Navigate to="/" />} />
        <Route path="team" element={<Team />}><Route index element={<List />} /><Route path=":id" element={<One />} /></Route>
        <Route path="admin/*" element={<Admin />} /><Route path="*" element={<Lost />} /></Routes></BrowserRouter>`,
    'src/admin.tsx': `import { Routes, Route } from 'react-router-dom'
      export function Admin() { return <Routes><Route path="/users" element={<Users />} /></Routes> }`
  })
  assert.deepEqual(read.paths, ['/', '/team', '/admin/users', '/team/:id'])
  assert.equal(read.hash, undefined)
})
test('Route objects, a hash router, and TanStack’s own addresses', () => {
  const read = pagesOf('react-router', { 'src/router.tsx': `import { createHashRouter } from 'react-router'
    export const router = createHashRouter([{ path: '/', element: <Frame />, children: [{ index: true, element: <Home /> }, { path: 'about', element: <About /> }] }, { path: '/tags/*', element: <Tags /> }])` })
  assert.deepEqual([read.paths, read.hash], [['/', '/about'], true])
  assert.deepEqual(pagesOf('@tanstack/react-router', {
    'src/routes/a.tsx': "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/_auth/settings')({ component: S })",
    'src/routes/b.tsx': "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/_auth/settings/')({ component: S })",
    'src/routes/c.tsx': "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/users/$id')({ component: S })",
    'src/routes/d.tsx': "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/_auth')({ component: S })"
  }).paths, ['/settings', '/users/:id'])
})
test('An app whose pages Declar can’t read gives none, so its links decide', () => assert.deepEqual(pagesOf('express', { 'index.js': 'x' }).paths, []))

test('An address finds its page, a value fills the pages under it, and a language is no page', () => {
  const pages = ['/users/new', '/users/:id', '/docs/*'].map(path => ({ path, file: '' }))
  assert.equal(pageAt('/users/new', pages)?.path, '/users/new')
  assert.equal(pageAt('/users/7/', pages)?.path, '/users/:id')
  assert.equal(pageAt('/docs/a/b', pages)?.path, '/docs/*')
  assert.equal(pageAt('/users/7/edit', pages), undefined)
  assert.equal(filled('/t/:team/settings', [['/t/:team', '/t/acme']]), '/t/acme/settings')
  assert.equal(filled('/u/:id', [['/t/:team', '/t/acme']]), undefined)
  assert.equal(languageOf('/en/about'), '/en')
  assert.equal(languageOf('/about'), '')
})
test('Addresses that do something are never opened, and a sign-in is told from joining', () => {
  for (const path of ['/logout', '/auth/sign-out', '/api/users', '/users/7/delete', '/unsubscribe', '/files/a.pdf']) assert.ok(never.test(path), path)
  for (const path of ['/', '/deleted-scenes', '/apis', '/blog/signs']) assert.ok(!never.test(path), path)
  for (const path of ['/login', '/sign-in', '/auth/sign-in', '/signin']) assert.ok(signInPath.test(path), path)
  for (const path of ['/sign-up', '/blog/logins-explained', '/authors']) assert.ok(!signInPath.test(path), path)
  assert.ok(ownPassword.test('/sign-up') && ownPassword.test('/settings/security') && !ownPassword.test('/dashboard'))
})
test('Addresses the server answers itself are no pages, so a link to one is never opened', () => {
  const path = join(root, 'routes')
  for (const file of ['app/team/[id]/join/route.ts', 'src/routes/invites/+server.ts', 'pages/api/pay.ts', 'server/routes/leave.post.ts', 'app/team/page.tsx', 'app/[locale]/orders/again/route.ts']) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), '') }
  execFileSync('git', ['init', '-q', path])
  const routes = serverRoutes({ id: 'x', path, name: 'x' } as never)
  assert.deepEqual(routes.map(route => route.path).sort(), ['/api/pay', '/invites', '/:locale/orders/again', '/leave', '/orders/again', '/team/:id/join'].sort())
  assert.ok(pageAt('/team/7/join', routes)); assert.ok(pageAt('/pt-BR/orders/again', routes)); assert.ok(pageAt('/orders/again', routes)); assert.ok(!pageAt('/team', routes))
})
test('An address that may act is known by its words, whole words only, or by a part after a number or an id', () => {
  for (const path of ['/team/leave', '/plan/upgrade', '/invite/accept/abc', '/orders/7731/refund', '/orders/1/pay', '/orders/1/mark-paid', '/todo/1/toggle', '/reset', '/clear', '/send', '/publish/3', '/cart/add?id=2', '/todo/9f2c41d07ab3/x', '/cart/empty']) assert.ok(mayAct(path), path)
  for (const path of ['/', '/leaves', '/refunds-explained', '/upgrades', '/reports', '/orders', '/orders/1', '/orders/1/', '/getting-started', '/start-here', '/important', '/blog/top-10/', '/admin/nft-marketplace', '/docs/components/button']) assert.ok(!mayAct(path), path)
})
