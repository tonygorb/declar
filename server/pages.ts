// The pages an app has, read from its own code (24 Dec). Following links from the first page missed every page a menu, a sign-in
// or a button leads to, and nobody was told. Frameworks that make a page of a file are read by their file names; a router written
// in code by its routes. A page whose address holds a value (/projects/:id) needs a real one: a link the app shows gives it, and
// without one the page is listed with that reason. What Declar can't read stays with the links, as before.
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { parse } from '@babel/parser'
import type { Repo } from '../shared/workspace.ts'
import { repoFiles } from './loaded.ts'

/** path: as capture keys it, from the app's root ("/settings", "/projects/:id", "/docs/*"); file: the code that draws it */
export type AppPage = { path: string; file: string }
type Node = { type: string; [key: string]: unknown }

const code = /\.(tsx|jsx|ts|js|mts|mjs)$/
const needsValue = /(^|\/)[:*]/
/** Whether a page's address holds a value only the app's data has */
export const isPattern = (path: string) => needsValue.test(path)

/** One path from its parts: no double or closing slash, optional parts left out ("/:lang?" is "/") */
function clean(path: string) {
  const parts = path.split('/').filter(part => part && part !== '.' && !/^[:*].*\?$/.test(part)).map(part => part.replace(/\?$/, ''))
  return '/' + parts.join('/')
}

// ---------- A page for each file
/** "blog/[slug]" → "blog/:slug"; a folder that is only a group leaves the address; undefined for a part that is no page of its own */
function fromFolders(parts: string[]) {
  const out: string[] = []
  for (const part of parts) {
    if (/^\(\.+\)/.test(part) || part.startsWith('@') || part.startsWith('_')) return undefined
    if (/^\(.*\)$/.test(part) || part === 'index' || !part) continue
    if (/^\[\[\.\.\..+\]\]$/.test(part) || /^\[\[.+\]\]$/.test(part)) continue
    if (/^\[\.\.\..+\]$/.test(part)) { out.push('*'); continue }
    // [id], [id]-[slug], and SvelteKit's [id=integer]
    out.push(/\[/.test(part) ? ':' + part.replace(/[^\w]+/g, ' ').trim().replace(/ /g, '-') : part)
  }
  return clean(out.join('/'))
}
function filePages(repo: Repo, deps: Set<string>): AppPage[] {
  const out: AppPage[] = []
  const add = (path: string | undefined, file: string) => { if (path && !out.some(item => item.path === path)) out.push({ path, file }) }
  const files = repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.mdx', '*.md', '*.vue', '*.svelte', '*.astro'])
  for (const file of files) {
    const bare = file.replace(/\.\w+$/, '')
    if (deps.has('next')) {
      const app = /^(?:src\/)?app\/(?:(.*)\/)?page$/.exec(bare)
      if (app && /\.(tsx|jsx|ts|js|mdx)$/.test(file)) { if (!onlySends(repo, file)) add(fromFolders((app[1] ?? '').split('/')), file); continue }
      const page = /^(?:src\/)?pages\/(.+)$/.exec(bare)
      if (page && /\.(tsx|jsx|ts|js|mdx)$/.test(file) && !/^(api\/|_|404$|500$)/.test(page[1])) add(fromFolders(page[1].split('/')), file)
    } else if (deps.has('nuxt')) {
      const page = /^(?:app\/|src\/)?pages\/(.+)$/.exec(bare)
      if (page && file.endsWith('.vue')) add(fromFolders(page[1].split('/')), file)
    } else if (deps.has('astro')) {
      const page = /^src\/pages\/(.+)$/.exec(bare)
      if (page && /\.(astro|md|mdx)$/.test(file) && !/^404$/.test(page[1])) add(fromFolders(page[1].split('/')), file)
    } else if (deps.has('@sveltejs/kit')) {
      const page = /^src\/routes\/(?:(.*)\/)?\+page(?:@.*)?$/.exec(bare)
      if (page && file.endsWith('.svelte')) add(fromFolders((page[1] ?? '').split('/')), file)
    }
  }
  return out
}
/** A page whose whole work is to send you on to another one */
function onlySends(repo: Repo, file: string) {
  try { const text = readFileSync(join(repo.path, file), 'utf8'); return /\b(?:redirect|permanentRedirect)\(/.test(text) && !/<[A-Za-z]/.test(text) } catch { return false }
}

// ---------- A router written in code
const routers = /from\s*['"](?:react-router(?:-dom)?|wouter(?:\/[\w-]+)?|vue-router|@angular\/router|@tanstack\/[\w]+-router|@react-router\/dev\/routes|@solidjs\/router)['"]/
const kids = (node: Node): Node[] => Object.entries(node).flatMap(([key, value]) => key === 'loc' || key.endsWith('Comments') ? [] : Array.isArray(value) ? value.filter((v): v is Node => !!v && typeof v === 'object' && 'type' in v) : value && typeof value === 'object' && 'type' in value ? [value as Node] : [])
const textOf = (node: Node | undefined): string | undefined => !node ? undefined
  : node.type === 'StringLiteral' ? node.value as string
  : node.type === 'JSXExpressionContainer' ? textOf(node.expression as Node)
  : node.type === 'TemplateLiteral' && !(node.expressions as Node[]).length ? ((node.quasis as Node[])[0].value as { cooked: string }).cooked : undefined
const jsxName = (node: Node | undefined): string => !node ? '' : node.type === 'JSXIdentifier' ? node.name as string : node.type === 'JSXMemberExpression' ? jsxName(node.property as Node) : ''
/** The first element's name in what a route draws: "Navigate", "AdminLayout" */
function drawsOf(node: Node | undefined): string {
  if (!node) return ''
  if (node.type === 'JSXExpressionContainer') return drawsOf(node.expression as Node)
  if (node.type === 'JSXElement') return jsxName((node.openingElement as Node).name as Node)
  return node.type === 'Identifier' ? node.name as string : ''
}
const sends = /^(Navigate|Redirect)$/
// "projects" under "/app" is "/app/projects"; one that starts at the root stands alone
const under = (base: string, path: string) => path.startsWith('/') ? path : base.replace(/\/\*?$/, '') + '/' + path

function routerPages(repo: Repo): AppPage[] {
  const files = repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.mts', '*.mjs'], 1_000_000).filter(file => code.test(file) && !/\.(test|spec|d|gen)\.|(^|\/)(?:__tests__|e2e|tests?)\//.test(file))
    .map(path => ({ path, text: readFileSync(join(repo.path, path), 'utf8') })).filter(file => routers.test(file.text))
  // TanStack Router writes each file's own address in it: createFileRoute('/_authenticated/settings/')
  const written = files.flatMap(file => [...file.text.matchAll(/\bcreate(?:Lazy)?FileRoute\(\s*['"]([^'"]+)['"]/g)].map(m => ({ path: m[1], file: file.path, draws: /\bcomponent\s*:/.test(file.text), redirects: /\bredirect\(/.test(file.text) })))
  if (written.length) {
    const ids = written.map(item => item.path)
    // A layout (route.tsx, or app.tsx beside app.index.tsx) draws nothing alone when an index sits under it
    return unique(written.filter(item => item.draws && !(!item.path.endsWith('/') && ids.includes(item.path + '/')) && !/(^|\/)_[^/]*$/.test(item.path))
      .map(item => ({ file: item.file, path: clean(item.path.split('/').filter(part => part && !part.startsWith('_') && !/^\(.*\)$/.test(part)).map(part => part === '$' ? '*' : part.replace(/^\$/, ':').replace(/_$/, '')).join('/')) })))
  }
  const found: (AppPage & { draws: string; splat?: boolean })[] = []
  const hidden = new Set<string>()
  for (const file of files) {
    let tree: Node
    try { tree = parse(file.text, { sourceType: 'module', errorRecovery: true, plugins: ['typescript', ...(/\.[cm]?ts$/.test(file.path) ? [] : ['jsx' as const]), 'decorators-legacy'] }).program as unknown as Node } catch { continue }
    const page = (path: string, draws: string, alone: boolean) => {
      if (sends.test(draws)) { hidden.add(clean(path)); return }
      const splat = /\/\*$/.test(path) || path === '*'
      if (splat && path.replace(/^\//, '') === '*') return
      if (alone || splat) found.push({ path: splat ? clean(path.slice(0, -1)) + '/*' : clean(path), file: file.path, draws, ...(splat ? { splat } : {}) })
    }
    const visit = (node: Node, base: string) => {
      if (node.type === 'JSXElement') {
        const open = node.openingElement as Node, name = jsxName(open.name as Node)
        if (/Route$/.test(name)) {
          const attr = (key: string) => ((open.attributes as Node[]).find(a => a.type === 'JSXAttribute' && (a.name as Node).name === key))
          const own = textOf(attr('path')?.value as Node | undefined), index = !!attr('index')
          if (own !== undefined || index || !attr('path')) {
            const path = own === undefined ? base : under(base, own)
            const inner = (node.children as Node[]).filter(c => c.type === 'JSXElement' || c.type === 'JSXFragment')
            const nested = inner.some(c => c.type === 'JSXElement' && /Route$/.test(jsxName((c.openingElement as Node).name as Node)))
            const draws = drawsOf((attr('element') ?? attr('component') ?? attr('Component') ?? attr('render'))?.value as Node | undefined) || (nested ? '' : drawsOf(inner[0]))
            // A route with routes inside is their frame: its own address is a page only through an index route
            if (own !== undefined || index) page(path, draws, !nested)
            for (const child of node.children as Node[]) visit(child, path)
            return
          }
        }
      }
      if (node.type === 'ObjectExpression') {
        const props = new Map((node.properties as Node[]).flatMap(p => p.type === 'ObjectProperty' || p.type === 'ObjectMethod' ? [[((p.key as Node).name ?? (p.key as Node).value) as string, (p.value ?? p) as Node] as const] : []))
        const own = textOf(props.get('path')), index = (props.get('index') as Node | undefined)?.value === true
        const draws = props.get('element') ?? props.get('Component') ?? props.get('component') ?? props.get('lazy') ?? props.get('loadComponent') ?? props.get('components')
        const children = props.get('children')
        if (props.has('redirect') || props.has('redirectTo')) { if (own !== undefined) hidden.add(clean(under(base, own))); return }
        if ((own !== undefined || index) && (draws || children)) {
          const path = own === undefined ? base : under(base, own), list = children?.type === 'ArrayExpression' ? (children.elements as Node[]) : []
          // Its own address, when no child stands there (an index route, or a child whose path is empty)
          const stands = !!draws && !list.length
          page(path, drawsOf(draws), stands)
          for (const child of list) if (child) visit(child, path)
          return
        }
        if (children?.type === 'ArrayExpression' && draws) { for (const child of children.elements as Node[]) if (child) visit(child, base); return }
      }
      // React Router's routes.ts: route('settings', './settings.tsx', [...]), index(…), layout(…, [...]), prefix('admin', [...])
      if (node.type === 'CallExpression' && (node.callee as Node).type === 'Identifier' && /@react-router\/dev\/routes/.test(file.text)) {
        const name = (node.callee as Node).name as string, args = node.arguments as Node[], list = args.find(a => a.type === 'ArrayExpression')
        if (['route', 'index', 'layout', 'prefix'].includes(name)) {
          const own = name === 'route' || name === 'prefix' ? textOf(args[0]) : undefined, path = own === undefined ? base : under(base, own)
          if (name === 'index' || (name === 'route' && own !== undefined && !list)) page(path, '', true)
          for (const child of (list?.elements as Node[] | undefined) ?? []) if (child) visit(child, path)
          return
        }
      }
      for (const child of kids(node)) visit(child, base)
    }
    visit(tree, '')
  }
  // <Route path="admin/*" element={<AdminLayout />}>: the routes inside AdminLayout's own file start at /admin
  const splats = found.filter(item => item.splat)
  const exported = (file: string, name: string) => posix.basename(file).replace(/\.\w+$/, '').toLowerCase() === name.toLowerCase() || new RegExp('export\\s+(?:default\\s+)?(?:function|const|class)\\s+' + name.replace(/\W/g, '') + '\\b').test(files.find(f => f.path === file)!.text)
  const out: AppPage[] = []
  for (const item of found) {
    if (item.splat) continue
    const above = splats.find(s => s.draws && s.file !== item.file && exported(item.file, s.draws) && !item.path.startsWith(s.path.slice(0, -2)))
    out.push({ path: above ? clean(above.path.slice(0, -2) + item.path) : item.path, file: item.file })
  }
  // A frame whose routes can't be read (docs/*, or a layout that draws a list) is left to the links the app shows
  return unique(out.filter(item => !hidden.has(item.path)))
}
const unique = (pages: AppPage[]) => pages.filter((page, i) => pages.findIndex(other => other.path === page.path) === i)

/** Every page the app's code names, the shallow ones first. hash: the app keeps its address after a "#" */
export function appPages(repo: Repo): { pages: AppPage[]; hash?: boolean } {
  let deps = new Set<string>()
  try { const pkg = JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')) as Record<string, Record<string, string>>; deps = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) } catch { return { pages: [] } }
  const made = filePages(repo, deps)
  // /:locale/about: a language isn't a page's value. Most apps open the usual one with no word for it; one that writes it sends you
  // there from its first page (languageOf)
  const pages = unique((made.length ? made : routerPages(repo)).map(page => ({ ...page, path: noLanguage(page.path) })))
  const depth = (path: string) => path.split('/').filter(Boolean).length
  pages.sort((a, b) => Number(isPattern(a.path)) - Number(isPattern(b.path)) || depth(a.path) - depth(b.path))
  const hash = !made.length && pages.length > 0 && repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.vue']).some(file => existsSync(join(repo.path, file)) && /\b(HashRouter|createHashRouter|createWebHashHistory|createHashHistory|withHashLocation)\b/.test(readFileSync(join(repo.path, file), 'utf8')))
  return { pages, ...(hash ? { hash } : {}) }
}

/** Addresses the app's server answers itself, with no page: opening one can do something (/invites/accept). Never opened */
export function serverRoutes(repo: Repo): AppPage[] {
  return repoFiles(repo, ['*.ts', '*.js', '*.mts', '*.mjs']).flatMap(file => {
    const route = /^(?:src\/)?app\/(?:(.*)\/)?route\.\w+$/.exec(file) ?? /^src\/routes\/(?:(.*)\/)?\+server\.\w+$/.exec(file) ?? /^(?:src\/)?pages\/(api\/.*)\.\w+$/.exec(file) ?? /^server\/routes\/(.*?)(?:\.(?:get|post|put|patch|delete))?\.\w+$/.exec(file)
    const path = route && fromFolders((route[1] ?? '').split('/'))
    // With its language and without: a link may carry one or not
    return path ? [...new Set([path, noLanguage(path)])].map(path => ({ path, file })) : []
  })
}
/** A page's address without the language it may start with */
function noLanguage(path: string) { return clean(path.replace(/^\/:(?:locale|lang|language|lng)(?=\/|$)/, '')) }

/** The language an address starts with, when the app keeps one there ("/en") */
export const languageOf = (path: string) => /^\/[a-z]{2}(?:-[A-Za-z]{2,4})?(?=\/|$)/.exec(path)?.[0] ?? ''
/** The page of the app an address opens: the code's own route for it, a fixed one before one that holds a value */
export function pageAt(path: string, pages: AppPage[]) {
  const at = clean(path)
  return pages.find(page => page.path === at) ?? pages.filter(page => isPattern(page.path)).find(page => fits(page.path, at))
}
function fits(pattern: string, path: string) {
  const want = pattern.split('/').filter(Boolean), have = path.split('/').filter(Boolean)
  for (let i = 0; i < want.length; i++) {
    if (want[i] === '*') return have.length > i
    if (have[i] === undefined || (!want[i].startsWith(':') && want[i] !== have[i])) return false
  }
  return want.length === have.length
}
/** A pattern with the values other addresses gave, each only where it stood: /en opened /:lang, so /:lang/about is /en/about */
export function filled(pattern: string, known: Iterable<readonly [string, string]>) {
  let out = pattern
  for (const [from, to] of [...known].sort((a, b) => b[0].length - a[0].length)) if (isPattern(from) && !from.includes('*') && (out === from || out.startsWith(from + '/'))) { out = to + out.slice(from.length); break }
  return isPattern(out) ? undefined : out
}

// An address that does something when it is opened is never followed: signing out, deleting, a file, the server's own addresses
export const never = /(^|\/)(api|trpc|graphql|_next|auth\/callback)(\/|$)|(log|sign)[-_]?(out|off)|unsubscribe|(^|[/_-])(delete|remove|destroy|cancel)([/_-]|$)|\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|css|js|json|xml|txt|csv|mp4|mp3|dmg|exe)$/i
const verbs = /(^|[/_-])(accept|approve|archive|confirm|deactivate|decline|disable|downgrade|leave|refund|reject|revoke|upgrade)([/_-]|$)|(^|\/)(add|buy|checkout|clear|done|duplicate|empty|import|pay|publish|reset|restore|run|send|ship|start|stop|submit|sync|toggle)(\/|$)/i
/** Whether an address may do something when it opens, for an app whose code doesn't say which of its addresses are pages: a word
 *  that acts, or another part after a number or an id (/orders/1/pay, /todo/9f2c41d07ab3/x) */
export function mayAct(path: string) {
  const at = path.replace(/[?].*$/, '')
  return verbs.test(at) || /\/(\d+|(?=[\w-]*\d)[\da-f-]{12,}|(?=\w*\d)(?=\w*[a-z])\w{16,})\/+[^/]/i.test(at)
}
/** A page that is the sign-in itself, by its address */
export const signInPath = /(^|\/)(log|sign)[-_]?in(?=[-_/\d]|$)|(^|\/)(auth|sso|oauth|authenticate|session\/new)(\/|$)/i
/** A page with a password field of its own: joining, a new password, account settings */
export const ownPassword = /(log|sign)[-_]?up|register|join|create[-_]?account|invite|password|reset|welcome|onboarding|settings|security|profile|account/i
