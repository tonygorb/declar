import { fontCatalog } from './fonts.ts'
import type { PartOrigin } from '../shared/part-change.ts'
import { decidedPart, undonePart } from './part-turn.ts'
import { undoEdit } from './value-turn.ts'
import { appCheck, homeOf, homeState, keepSeparate, moveIn, updateApp } from './home.ts'
import { componentDoc, type Prop } from './props.ts'
import { appTokens, draftMoveIn, incomingOf, pickMoveIn, runRenames, runRolePass } from './merge.ts'
import { spawn } from 'node:child_process'
import { chooseFolder, folderInfo, localRepos } from './folders.ts'
import { blankPlace, createBlank, createFolder } from './blank.ts'
import { pdfPage, readPdf } from './pdf.ts'
import { clonePlace, cloneRepo, githubOwnerRepos, githubOwners, githubRepos, githubRepo } from './github.ts'
import { addScreen, adopt, answerImport, answerQuestion, captureAgain, importDetail, importRun, removeScreen, restoreScreen, openSignIn, retryCapture, scan, signedIn, startImport, stopImport, update as setCapture } from './adopt.ts'
import type { Area } from '../shared/check.ts'
import { standardOf } from './standard.ts'
import { checkAfterImport, codeOf, draftCodeTokens, fixAll, fixFinding, keepSizes, lastCheck, noteDecision, runCheckLive, shownCheck, stopCheck } from './check.ts'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { captureDir } from './capture.ts'
import { basename, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { ViteDevServer } from 'vite'
import { exportSystem, importTokens, modesOf, type ExportFormat } from '../shared/system.ts'
import { showInFiles, startAside, terminalFor } from './platform.ts'
import { providers, terminalCommand, type Repo } from '../shared/workspace.ts'
import { compose, connections, pickAgent, shownSchema, stopRun, stopRuns } from './composer.ts'
import { saveThread, noteOpen, dismissRule, saveRule, undoRule, foldCheckThreads, proposalsOf, codeContext, dataDir, dataPath, decideProposal, emptyTrash, purgeTrash, restoreRepo, trashed, trashRepo, draftProposal, updateProposal, saveOwnEdit, readSystem, forgetRepo, getRepo, getSettings, initSystem, projects, rememberRepo, undoReject, draftRevert, remoteOf, resolveRepo, saveSettings, setProjectMark, setGithubOff, setOnboarded, setProfile, threads, workspace } from './store.ts'
import { markReady, moveToMain, previewPublish, publish, publishNewRepo, pullRequestState, updateFromMainInThread } from './publish.ts'
import { afterUpload, answerUpload, importDetail as importFileDetail, pickUploadName, readUpload, startUpload } from './figma.ts'
import { agentIds, agentsActivity, draftAgentsLine, agentsOverview, agentsStatus, connectAgent, disconnectAgent, installCommand, moveApp, unlinkApp } from './agents.ts'
import { outsideTools, usageOf } from './tools.ts'
import { installTools, modelsFor, versionsReady } from './machine.ts'
import { githubSetup, installThenSignIn, reopenSignIn, signInGh } from './gh.ts'
import { allRuns, limitsOf } from './usage.ts'
import { closeLive, liveOrigin, liveState, openLive, startLive, stopLive, failedLive, againLive, liveDetail, asksLive } from './live-run.ts'
import { crop, readPng } from './compare.ts'
import { revealDownload, saveDownload } from './downloads.ts'
import { approveAll, approveScreen, approveWaiting, baselineFile, clearRejected, headCommit, readReview, rejectScreen, reviewFile, reviewOf } from './review.ts'
const pendingIds = (repo: Repo) => proposalsOf(repo).filter(item => item.status === 'pending').map(item => item.id)
import { afterApply, answerLibrary, duplicateLibrary, keepLibraryToken, olderRelease, updateLibrary, updatePreview, libraryEntry, libraryIndex, libraryOf, libraryRepo, libraryWorkspaceId, librarySystem } from './library.ts'

function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function body(req: IncomingMessage, limit = 2 * 1024 * 1024) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('Send a JSON request.')
  const chunks: Buffer[] = []
  let size = 0
  for await (const raw of req) {
    const chunk = Buffer.from(raw)
    size += chunk.length
    if (size > limit) throw new Error('This request exceeds ' + Math.round(limit / 1024 / 1024) + ' MB.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

// Files dropped on the composer, read on this computer
const uploads = z.object({ files: z.array(z.object({ name: z.string().min(1).max(300), path: z.string().max(1000).optional(), data: z.string().max(80 * 1024 * 1024) })).min(1).max(40) })

const dist = fileURLToPath(new URL('../dist-local/', import.meta.url))
const project = fileURLToPath(new URL('../', import.meta.url))
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
const mime: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.json': 'application/json' }

// `current` is the repo Declar was started in. When the folder isn't a Git repo, Declar still opens (the sidebar stays usable),
// says why on Home, and looks again each time Boot is asked, so running `git init` there and pressing Try again works.
/** The stand-in sites folder, only in the safe test env (tests/fixtures/safe-env.mjs) */
const testSites = () => process.env.DECLAR_SAFE_ENV && process.env.DECLAR_SITES ? process.env.DECLAR_SITES : undefined

export async function serve(current: Repo | undefined, port: number, dev: boolean, startDir?: string) {
  // The folder Declar starts in becomes a project once the first run is behind you; before that, the first run asks (and can skip, D068)
  // Trash keeps a removed project 30 days, then Declar forgets it (D099)
  purgeTrash()
  if (current && getSettings().onboarded) rememberRepo(current)
  let openError = ''
  const opened = () => {
    if (current || !startDir) return current
    try { current = getRepo(startDir); if (getSettings().onboarded) rememberRepo(current); openError = '' } catch (error) { openError = (error as Error).message }
    return current
  }
  let vite: ViteDevServer | undefined
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host || ''
      const address = server.address()
      const actualPort = typeof address === 'object' && address ? address.port : port
      if (host !== '127.0.0.1:' + actualPort && host !== 'localhost:' + actualPort) return json(res, { error: 'Open Declar on localhost.' }, 403)
      const origin = req.headers.origin
      if (origin && origin !== 'http://' + host) return json(res, { error: 'Open Declar from its local workspace.' }, 403)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      // The closed frame a component runs in is the only page Declar's own may hold, wherever that one tries to go
      res.setHeader('Content-Security-Policy', 'frame-src ' + (liveOrigin() ?? "'none'"))
      const url = new URL(req.url || '/', 'http://' + host)
      if (!url.pathname.startsWith('/api/')) {
        if (vite) return vite.middlewares(req, res)
        const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
        const path = resolve(dist, '.' + pathname)
        if (!path.startsWith(resolve(dist) + sep)) return res.writeHead(404).end()
        try { if (!statSync(path).isFile()) return res.writeHead(404).end() }
        catch { return res.writeHead(404).end('Build the local app with npm run build:local.') }
        // Vite names built assets by their content hash, so a browser keeps them for good; index.html is checked on each load
        const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
        res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Cache-Control': cache })
        return createReadStream(path).pipe(res)
      }
      // Only Declar's own page reads from it. Any other page the browser has open, a component's closed frame too, can ask for an
      // address without an Origin, and some of what is read here is written down as it's read
      const from = req.headers['sec-fetch-site']
      if (from && from !== 'same-origin' && from !== 'none') return json(res, { error: 'Open Declar from its local workspace.' }, 403)
      // Tests only (the safe env): a stand-in site's favicon, so no test page asks a real site for one (Playwright can't route them)
      const testFavicon = /^\/api\/test-favicon\/([\w.-]+)\/favicon\.ico$/.exec(url.pathname)
      if (req.method === 'GET' && testFavicon && testSites()) {
        const file = join(testSites()!, testFavicon[1] + '.ico')
        return existsSync(file) ? res.writeHead(200, { 'Content-Type': 'image/png' }).end(readFileSync(file)) : res.writeHead(404).end()
      }
      if (req.method === 'GET' && url.pathname === '/api/boot') return json(res, { current: opened() ?? { id: '', name: basename(startDir || ''), path: startDir || '', branch: '' }, ...(openError ? { openError } : {}), appRepo: resolve(project), ...getSettings(), dataPath, version, ...(testSites() ? { favicons: '/api/test-favicon/' } : {}) })
      if (req.method === 'GET' && url.pathname === '/api/connections') return json(res, await connections())
      if (req.method === 'GET' && url.pathname === '/api/fonts') return json(res, await fontCatalog())
      if (req.method === 'GET' && url.pathname === '/api/projects') return json(res, projects(opened()?.id))
      if (req.method === 'GET' && url.pathname === '/api/agents') return json(res, agentsOverview(outsideTools.map(tool => tool.name)))
      // Settings › Usage (sc-settings-usage, D063): Declar's agent runs in every project, and an agent's limits as it reports them
      if (req.method === 'GET' && url.pathname === '/api/runs') return json(res, allRuns())
      const limits = url.pathname.match(/^\/api\/usage\/([a-z]+)$/)
      // POST, so a page on another site can't start the agent with a simple GET (POSTs carry an Origin, checked above)
      if (req.method === 'POST' && limits) return json(res, await limitsOf(z.enum(providers).parse(limits[1])))
      if (req.method === 'GET' && url.pathname === '/api/repos') return json(res, localRepos())
      if (req.method === 'GET' && url.pathname === '/api/library') return json(res, libraryIndex().map(entry => ({ ...entry, workspace: libraryWorkspaceId(entry.id) })))
      const library = url.pathname.match(/^\/api\/library\/([a-z0-9-]+)$/)
      if (req.method === 'GET' && library) return json(res, { entry: libraryEntry(library[1]), ...librarySystem(library[1]) })
      // Dropped token files travel as base64 and can be large (a Figma export of nine modes is a few MB)
      const payload = req.method === 'POST' ? await body(req, /^\/api\/(tokens-read|export\/save|pdf|workspace\/[a-f0-9]{24}\/figma)$/.test(url.pathname) ? 81 * 1024 * 1024 : /^\/api\/workspace\/[a-f0-9]{24}\/compose$/.test(url.pathname) ? 40 * 1024 * 1024 : undefined) : undefined
      // Duplicate into a folder: does it already hold an older release (sc-library-duplicate-update)? Read only; opens nothing.
      // A POST with a JSON body, never a GET with the path in it, so another site's page cannot make Declar read a folder
      const preview = url.pathname.match(/^\/api\/library\/([a-z0-9-]+)\/update$/)
      if (req.method === 'POST' && preview) { const { path } = z.object({ path: z.string().min(1).max(4096) }).parse(payload); return json(res, { update: updatePreview(getRepo(path), preview[1]) ?? null }) }
      if (req.method === 'POST' && url.pathname === '/api/choose-folder') return json(res, { path: await chooseFolder(z.object({ prompt: z.enum(['repo', 'system', 'app']).optional() }).parse(payload ?? {}).prompt) })
      // Outside agents, global (D106): each agent set up once, for every project on this Mac; no repo needed
      if (req.method === 'GET' && url.pathname === '/api/agents/global') return json(res, agentsStatus(undefined, outsideTools.map(tool => tool.name)))
      // Set up by hand names the declar script, so opening it makes sure the script is there
      if (req.method === 'POST' && url.pathname === '/api/agents/install') { installCommand(); return json(res, agentsStatus(undefined, outsideTools.map(tool => tool.name))) }
      if (req.method === 'POST' && (url.pathname === '/api/agents/connect' || url.pathname === '/api/agents/disconnect')) {
        const input = z.object({ agent: z.enum(agentIds as [string, ...string[]]) }).parse(payload)
        return json(res, (url.pathname.endsWith('/connect') ? connectAgent : disconnectAgent)(undefined, input.agent as (typeof agentIds)[number], outsideTools.map(tool => tool.name)))
      }
      if (req.method === 'GET' && url.pathname === '/api/machine') return json(res, { versions: versionsReady() })
      if (req.method === 'POST' && url.pathname === '/api/install-tools') return json(res, installTools())
      if (req.method === 'GET' && url.pathname === '/api/models') return json(res, await modelsFor(z.string().max(80).parse(url.searchParams.get('q') ?? '')))
      // D115: Install gh and Connect GitHub from Publish, with no Terminal; the dialog follows the steps
      if (req.method === 'GET' && url.pathname === '/api/github/setup') return json(res, githubSetup())
      if (req.method === 'POST' && url.pathname === '/api/github/setup') {
        const { action } = z.object({ action: z.enum(['install', 'connect', 'reopen']) }).parse(payload)
        return json(res, action === 'install' ? installThenSignIn() : action === 'connect' ? signInGh() : reopenSignIn())
      }
      if (req.method === 'POST' && url.pathname === '/api/sign-in') {
        // Sign-in happens in the tool itself, on the person's own account; Declar only opens it in a terminal.
        const { tool, install } = z.object({ tool: z.enum([...providers, 'github']), install: z.boolean().optional() }).parse(payload)
        const command = terminalCommand(tool, install, process.platform)
        // Tests set DECLAR_OPEN_LOG: never open a real terminal with a real sign-in there
        if (process.env.DECLAR_OPEN_LOG) return json(res, { command, opened: true })
        // No terminal Declar can open here (Linux without a desktop): the page copies the command and says to run it
        const start = terminalFor(command)
        if (start) startAside(start.file, start.args, start.options)
        return json(res, { command, opened: !!start })
      }
      if (req.method === 'POST' && url.pathname === '/api/tokens-read') return json(res, readUpload(uploads.parse(payload).files))
      if (req.method === 'POST' && url.pathname === '/api/onboarded') { setOnboarded(); return json(res, { onboarded: true }) }
      // Export saves into Downloads, and Show in Finder shows that file (sc-export-done)
      if (req.method === 'POST' && url.pathname === '/api/export/save') { const input = z.object({ name: z.string().min(1).max(255), text: z.string().max(50_000_000) }).parse(payload); return json(res, saveDownload(input.name, input.text)) }
      if (req.method === 'POST' && url.pathname === '/api/export/reveal') { const input = z.object({ name: z.string().min(1).max(255) }).parse(payload); return json(res, revealDownload(input.name)) }
      // Trash (D099): Remove moves a project here; Restore takes it back; Delete now and Delete all forget Declar's data for it
      if (req.method === 'GET' && url.pathname === '/api/trash') return json(res, trashed())
      if (req.method === 'POST' && url.pathname === '/api/trash') { const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }).parse(payload); stopRuns(id); stopLive({ id }); trashRepo(id); return json(res, { ok: true }) }
      if (req.method === 'POST' && url.pathname === '/api/restore') { const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }).parse(payload); restoreRepo(id); return json(res, { ok: true }) }
      if (req.method === 'POST' && url.pathname === '/api/trash/empty') { emptyTrash(); return json(res, { ok: true }) }
      if (req.method === 'POST' && url.pathname === '/api/forget') { const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }).parse(payload); stopRuns(id); stopLive({ id }); return json(res, forgetRepo(id)) }
      if (req.method === 'POST' && url.pathname === '/api/profile') return json(res, setProfile(payload))
      if (req.method === 'POST' && url.pathname === '/api/github') { setGithubOff(z.object({ off: z.boolean() }).parse(payload).off); return json(res, await connections()) }
      // Clone from GitHub (frame clone-github): your repos, a place for the clone, and the clone itself
      if (req.method === 'GET' && url.pathname === '/api/github/repos') return json(res, await githubRepos())
      if (req.method === 'GET' && url.pathname === '/api/github/owners') return json(res, await githubOwners())
      if (req.method === 'GET' && url.pathname === '/api/github/owner-repos') return json(res, await githubOwnerRepos(z.string().max(100).parse(url.searchParams.get('owner') ?? ''), url.searchParams.get('yours') === '1'))
      if (req.method === 'GET' && url.pathname === '/api/github/repo') return json(res, { repo: await githubRepo(z.string().max(300).parse(url.searchParams.get('q') ?? '')) ?? null })
      if (req.method === 'GET' && url.pathname === '/api/github/place') return json(res, clonePlace(z.string().max(200).parse(url.searchParams.get('slug') ?? ''), url.searchParams.get('parent') || undefined))
      if (req.method === 'POST' && url.pathname === '/api/github/clone') return json(res, await cloneRepo(z.object({ slug: z.string().max(200), path: z.string().min(1).max(4096) }).parse(payload)))
      // A PDF dropped as a reference: its first pages rendered on this Mac (server/pdf.ts), then each page as PNG
      if (req.method === 'POST' && url.pathname === '/api/pdf') return json(res, readPdf(z.object({ name: z.string().min(1).max(300), data: z.string().max(80 * 1024 * 1024) }).parse(payload)))
      const pdfAt = req.method === 'GET' && /^\/api\/pdf\/([0-9a-f-]{36})\/(\d+)\.png$/.exec(url.pathname)
      if (pdfAt) { const png = pdfPage(pdfAt[1], Number(pdfAt[2])); return png ? res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png) : res.writeHead(404).end() }
      if (req.method === 'GET' && url.pathname === '/api/blank') return json(res, blankPlace(url.searchParams.get('name')))
      if (req.method === 'POST' && url.pathname === '/api/folder/new') return json(res, createFolder(z.object({ path: z.string().min(1).max(4096).optional() }).parse(payload)))
      if (req.method === 'POST' && url.pathname === '/api/blank') return json(res, createBlank(z.object({ path: z.string().min(1).max(4096).optional() }).parse(payload)))
      // Read only: a folder's repo, the system it holds and what an import would find, without making it a project
      if (req.method === 'POST' && url.pathname === '/api/folder') { const info = folderInfo(z.object({ path: z.string().min(1).max(4096) }).parse(payload).path); return json(res, { ...info, scan: scan(info) }) }
      if (req.method === 'POST' && url.pathname === '/api/workspace/open') {
        const repo = getRepo(z.object({ path: z.string().min(1).max(4096) }).parse(payload).path)
        rememberRepo(repo)
        return json(res, workspace(repo))
      }
      const route = url.pathname.match(/^\/api\/workspace\/([a-f0-9]{24})(?:\/([a-z-]+))?$/)
      // The folder Declar started in is read again, as every other project is: its branch was the one at start, so a checkout
      // switched while Declar ran read as main after a publish (test round 7, Mo on dev)
      const fresh = (repo: Repo) => { try { const now = getRepo(repo.path); return now.id === repo.id ? (current = now) : repo } catch { return repo } }
      if (!route) return json(res, { error: 'Unknown route.' }, 404)
      // The folder Declar started in stays reachable before the first run makes it a project (D068)
      const repo = libraryRepo(route[1], getSettings().profile.provider) ?? (current && route[1] === current.id ? fresh(current) : resolveRepo(route[1]))
      const action = route[2]
      // A Library system is read-only: its conversation can run, nothing else can change
      if (req.method === 'POST' && libraryOf(repo) && action !== 'compose' && action !== 'stop') return json(res, { error: 'A Library system is read-only. Duplicate it to change it.' }, 403)
      if (req.method === 'GET') {
        if (!action) return json(res, { ...workspace(repo), remote: remoteOf(repo), ...(libraryOf(repo) ? { library: libraryOf(repo) } : {}) })
        if (action === 'threads') { foldCheckThreads(repo, lastCheck(repo)?.thread); return json(res, threads(repo)) }
        if (action === 'pulse') {
          // What the page watches while it is open: the system file's revision (or why it can't be read) and any agent at work
          let revision = '', problem: string | undefined
          try { revision = readSystem(repo).revision } catch (error) { problem = (error instanceof z.ZodError ? error.message : (error as Error).message) }
          // stamp: when Declar's own record of the project last changed (changes, conversations, an import's run), so an open page
          // takes in what an agent or a background step did without a reload
          return json(res, { revision, stamp: dataStamp(repo), ...(problem ? { problem } : {}), agents: agentsActivity(repo) })
        }
        if (action === 'agents') return json(res, agentsStatus(repo, outsideTools.map(tool => tool.name), url.searchParams.get('app') || undefined))
        if (action === 'scan') return json(res, scan(repo))
        if (action === 'live') return json(res, liveState(repo))
        if (action === 'live-detail') return json(res, { detail: liveDetail(repo, z.string().min(1).max(200).parse(url.searchParams.get('component'))) ?? null })
        if (action === 'home') return json(res, await homeOf(repo))
        if (action === 'import') {
          const run = importRun(repo)
          // An import applied before reviews existed gets its first baseline the first time Screens reads it (design answer
          // 14 Dec 08:50, option A): the captures already there are approved, and review.json is written then
          if (run?.status === 'done' && workspace(repo).proposals.some(item => item.id === run.proposal && item.status === 'applied') && !existsSync(join(repo.path, reviewFile)))
            try { approveAll(repo, run.captures, getSettings().profile.name || undefined) } catch { /* a capture that can't be read stays without a state */ }
          return json(res, { run, ...(run?.status === 'asking' && run.ask === 'run' ? { writer: asksLive(repo) } : {}), detail: importDetail(repo), review: run ? reviewOf(repo, run.captures, pendingIds(repo)) : undefined })
        }
        if (action === 'check') return json(res, shownCheck(repo))
        if (action === 'usage') {
          // Where a token is used, for the token panel's Used on (sc-color-usage): the same answer agents get from read_entry
          return json(res, usageOf(repo, 'token', z.string().min(1).max(200).parse(url.searchParams.get('token')), true) ?? null)
        }
        if (action === 'props') {
          // A component's props, read from its source file with react-docgen (sc-component Props); nothing when it reads none
          const component = readSystem(repo).system.components[z.string().min(1).max(200).parse(url.searchParams.get('component'))]
          let props: Prop[] = []
          try { if (component?.source) props = componentDoc(repo, component.source, component.name)?.props ?? [] } catch { /* a source Declar can't read has no props to show */ }
          return json(res, { props })
        }
        if (action === 'code') return json(res, codeOf(repo))
        if (action === 'standard') return json(res, standardOf(repo))
        if (action === 'figma') return json(res, importFileDetail(repo, z.uuid().parse(url.searchParams.get('proposal'))))
        if (action === 'capture') {
          // A capture of the app's page, from Declar's data folder
          const name = z.string().regex(/^[a-z0-9-]+\.png$/).parse(url.searchParams.get('file'))
          const path = resolve(captureDir(dataPath, repo), name)
          try { if (!statSync(path).isFile()) return res.writeHead(404).end() } catch { return res.writeHead(404).end() }
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' })
          return createReadStream(path).pipe(res)
        }
        if (action === 'crop') {
          // A component as it really appears: its rectangle on a capture, 2px around it for a ring or shadow; the stage around it is the
          // surface it sat on, so no neighbor shows (sc-components, sc-component)
          const id = z.string().regex(/^[a-z0-9-]+$/).parse(url.searchParams.get('id'))
          const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(k => z.coerce.number().int().min(0).max(10000).parse(url.searchParams.get(k)))
          const capture = importRun(repo)?.captures.find(item => item.id === id)
          const image = capture?.file ? readPng(join(captureDir(dataPath, repo), capture.file)) : undefined
          if (!image || !w || !h) return res.writeHead(404).end()
          const left = Math.max(0, x - 2), top = Math.max(0, y - 2), right = Math.min(image.width, x + w + 2), bottom = Math.min(image.height, y + h + 2)
          if (right <= left || bottom <= top) return res.writeHead(404).end()
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' })
          return res.end(crop(image, { x: left / image.width * 100, y: top / image.height * 100, w: (right - left) / image.width * 100, h: (bottom - top) / image.height * 100 }))
        }
        if (action === 'baseline') {
          // A screen's approved image, the Before of a screen In review (sc-review-compare)
          // or, by path and mode, the baseline of a page the last capture didn't reach (Not found, D104)
          const id = url.searchParams.get('id')
          const capture = id ? importRun(repo)?.captures.find(item => item.id === z.string().regex(/^[a-z0-9-]+$/).parse(id))
            : readReview(repo).screens.find(item => item.path === url.searchParams.get('path') && item.mode === url.searchParams.get('mode') && item.approved)
          const path = capture && baselineFile(repo, capture)
          try { if (!path || !statSync(path).isFile()) return res.writeHead(404).end() } catch { return res.writeHead(404).end() }
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' })
          return createReadStream(path).pipe(res)
        }
        if (action === 'publish') return json(res, await previewPublish(repo))
        if (action === 'export') {
          const format = z.enum(['json', 'resolver', 'css', 'md']).parse(url.searchParams.get('format')) as ExportFormat
          return json(res, { contents: exportSystem[format](workspace(repo).system) })
        }
      }
      if (req.method === 'POST') {
        if (action === 'agents-line') return json(res, draftAgentsLine(repo))
        // Connect to an app (D074, D080): move the system into the app by a pull request, or update a kept-separate app's pin
        if (action === 'move-in') { const input = z.object({ app: z.string().min(1).max(4096), thread: z.string().max(100).optional() }).parse(payload); return json(res, await moveIn(repo, input.app, input.thread)) }
        // A choice on a move-in change (D077): one pair's Keep, Use or Not a pair, or every pair's (Set all to)
        if (action === 'move-pick') {
          const input = z.object({ proposal: z.string().min(1).max(100), pair: z.string().min(1).max(160).optional(), pick: z.enum(['keep', 'use', 'unpair']) }).parse(payload)
          const origin = workspace(repo).proposals.find(item => item.id === input.proposal)?.origin
          if (origin?.kind !== 'move-in') throw new Error('This change has already been reviewed.')
          // Use on a pair the code names another way: Declar's agent renames those uses when it is ready (D077); the pair turns
          // to Use only once every use is renamed
          const others = input.pick === 'use' ? origin.pairs.filter(pair => (!input.pair || pair.app === input.pair) && pair.elsewhere.length && !pair.agentEdits && pair.renaming !== 'running').map(pair => pair.app) : []
          const agent = others.length > 0 && (await connections())[getSettings().profile.provider]?.state === 'ready'
          if (!(agent && input.pair)) pickMoveIn(repo, incomingOf(origin.source), input.proposal, { pair: input.pair, pick: input.pick })
          if (agent) void runRenames(repo, input.proposal, others).catch(() => undefined)
          return json(res, workspace(repo))
        }
        if (action === 'app-update') { await updateApp(repo, z.object({ app: z.string().min(1).max(4096) }).parse(payload).app); return json(res, homeState(repo)) }
        if (action === 'agents-install') { installCommand(); return json(res, agentsStatus(repo, outsideTools.map(tool => tool.name))) }
        if (action === 'agents-connect' || action === 'agents-disconnect') {
          const input = z.object({ agent: z.enum(agentIds as [string, ...string[]]), app: z.string().min(1).max(4096).optional() }).parse(payload)
          return json(res, (action === 'agents-connect' ? connectAgent : disconnectAgent)(repo, input.agent as (typeof agentIds)[number], outsideTools.map(tool => tool.name), input.app))
        }
        if (action === 'app-check') return json(res, await appCheck(repo, z.object({ app: z.string().min(1).max(4096) }).parse(payload).app))
        if (action === 'keep-separate') { const input = z.object({ app: z.string().min(1).max(4096), thread: z.string().max(100).optional(), anyway: z.boolean().optional() }).parse(payload); return json(res, keepSeparate(repo, input.app, input.thread, input.anyway)) }
        if (action === 'app-unlink') { unlinkApp(repo, z.object({ app: z.string().min(1).max(4096) }).parse(payload).app); return json(res, homeState(repo)) }
        if (action === 'agents-app-move') {
          const input = z.object({ from: z.string().min(1).max(4096), to: z.string().min(1).max(4096).optional() }).parse(payload)
          return json(res, moveApp(repo, input.from, input.to, outsideTools.map(tool => tool.name)))
        }
        if (action === 'init') return json(res, initSystem(repo, payload))
        if (action === 'settings') return json(res, saveSettings(repo, payload))
        if (action === 'mark') return json(res, setProjectMark(repo.id, payload))
        if (action === 'adopt') return json(res, adopt(repo, 'Declar'))
        if (action === 'import-start') return json(res, startImport(repo))
        if (action === 'import-answer') {
          const { components, open, ...answer } = z.object({ choice: z.enum(['run', 'url', 'skip', 'install']), url: z.string().max(2000).optional(), remember: z.boolean().optional(), script: z.string().max(200).optional() , /** The card said that a copy runs for the components too, and that the agent writes their examples */ components: z.literal(true).optional(), open: z.literal(true).optional() }).parse(payload)
          const run = answerImport(repo, answer)
          if (answer.choice === 'run' && components) startLive(repo, true, open)
          return json(res, run)
        }
        if (action === 'import-stop') return json(res, stopImport(repo))
        if (action === 'figma') { const input = uploads.extend({ items: shownSchema.optional() }).parse(payload); return json(res, startUpload(repo, input.files, getSettings().profile.provider, getSettings().profile.name || 'You', input.items)) }
        if (action === 'figma-name') {
          const input = z.object({ id: z.uuid(), row: z.string().min(1).max(400).optional(), group: z.string().min(1).max(400).optional(), kind: z.enum(['mode', 'setting', 'context', 'token']).optional(), pick: z.enum(['keep', 'use']) }).parse(payload)
          pickUploadName(repo, input.id, input)
          return json(res, workspace(repo))
        }
        if (action === 'figma-answer') { const input = z.object({ id: z.uuid(), ask: z.enum(['modes', 'hidden']), value: z.string().max(20) }).parse(payload); return json(res, answerUpload(repo, input.id, input.ask, input.value)) }
        if (action === 'screen-add') { const input = z.object({ url: z.string().trim().min(1).max(2048), name: z.string().trim().max(120).optional() }).parse(payload); return json(res, addScreen(repo, input.url, input.name)) }
        if (action === 'screen-remove') return json(res, removeScreen(repo, z.object({ id: z.string().regex(/^[a-z0-9-]+$/) }).parse(payload).id))
        if (action === 'screen-restore') return json(res, restoreScreen(repo, z.object({ path: z.string().min(1).max(2048) }).parse(payload).path))
        if (action === 'import-retry') return json(res, retryCapture(repo, z.object({ id: z.string().regex(/^[a-z0-9-]+$/) }).parse(payload).id))
        if (action === 'import-signin') return json(res, z.object({ done: z.boolean().optional() }).parse(payload ?? {}).done ? await signedIn(repo) : openSignIn(repo))
        if (action === 'live-start') return json(res, (({ yes, open }) => startLive(repo, yes, open))(z.object({ yes: z.literal(true).optional(), open: z.literal(true).optional() }).parse(payload ?? {})))
        if (action === 'live-stop') { stopLive(repo); return json(res, liveState(repo)) }
        if (action === 'live-failed') { const { component, why, v } = z.object({ component: z.string().min(1).max(200), why: z.string().max(400), v: z.string().max(20).optional() }).parse(payload); return json(res, await failedLive(repo, component, why, v)) }
        if (action === 'live-again') return json(res, againLive(repo, z.object({ components: z.array(z.string().min(1).max(200)).min(1).max(1000) }).parse(payload).components))
        if (action === 'import-again') { const input = z.object({ thread: z.uuid().optional(), behind: z.boolean().optional() }).parse(payload ?? {}); return json(res, captureAgain(repo, input.thread, input.behind)) }
        if (action === 'screen-apply') {
          // Approve and apply on a redo (sc-review-redo): the draft is applied, its preview capture becomes the baseline, and the
          // screen is captured again in the app (design answer 14 Dec 09:20)
          const { id } = z.object({ id: z.string().regex(/^[a-z0-9-]+$/) }).parse(payload)
          const run = importRun(repo), capture = run?.captures.find(item => item.id === id)
          if (!run || !capture?.redo?.proposal) throw new Error('This redo is gone. Capture again.')
          decideProposal(repo, capture.redo.proposal, 'apply')
          if (capture.redo.file && capture.redo.pixels) approveScreen(repo, { ...capture, file: capture.redo.file, pixels: capture.redo.pixels, commit: headCommit(repo) }, getSettings().profile.name || undefined)
          else clearRejected(repo, capture)
          setCapture(repo, id, { redo: undefined })
          try { retryCapture(repo, id) } catch { /* already capturing: that capture takes it */ }
          return json(res, { review: reviewOf(repo, importRun(repo)!.captures, pendingIds(repo)), workspace: workspace(repo) })
        }
        if (action === 'screens-approve-all') {
          const run = importRun(repo)
          if (!run) throw new Error('There are no screens yet.')
          approveWaiting(repo, run.captures, getSettings().profile.name || undefined)
          return json(res, { review: reviewOf(repo, run.captures, pendingIds(repo)) })
        }
        if (action === 'screen-approve' || action === 'screen-reject') {
          // A person approves or rejects a screen In review (sc-review-compare, sc-review-reject)
          const input = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), note: z.string().max(2000).optional(), spot: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional() }).parse(payload)
          const run = importRun(repo), capture = run?.captures.find(item => item.id === input.id)
          if (!run || !capture) throw new Error('This capture is gone. Capture again.')
          const by = getSettings().profile.name || undefined
          if (action === 'screen-approve') approveScreen(repo, capture, by)
          else rejectScreen(repo, capture, input.note ?? '', input.spot, by)
          return json(res, { review: reviewOf(repo, run.captures, pendingIds(repo)) })
        }
        if (action === 'import-question') { const input = z.object({ id: z.string().max(200), answer: z.string().max(40) }).parse(payload); return json(res, answerQuestion(repo, input.id, input.answer)) }
        if (action === 'check') {
          // One line per step as it starts and ends (sc-check-working), then the run
          const { thread, retry } = z.object({ thread: z.boolean().optional(), retry: z.boolean().optional() }).parse(payload)
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' })
          res.flushHeaders()
          try { await runCheckLive(repo, { thread, retry }, event => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n') }) }
          catch (error) { if (!res.destroyed) res.write(JSON.stringify({ type: 'error', text: (error as Error).message }) + '\n') }
          return res.end()
        }
        if (action === 'code-tokens') return json(res, draftCodeTokens(repo, z.object({ area: z.enum(['elevation', 'radius', 'motion']) }).parse(payload).area))
        // D112: one change for every finding shown, or the ones of one area
        if (action === 'check-keep') return json(res, keepSizes(repo))
        if (action === 'check-stop') return json(res, stopCheck(repo))
        if (action === 'check-fix-all') { const input = z.object({ area: z.string().max(100).optional() }).parse(payload); return json(res, fixAll(repo, input.area as Area | undefined)) }
        if (action === 'check-fix') { const input = z.object({ id: z.string().max(2000), choice: z.enum(['disabled', 'readable']).optional() }).parse(payload); return json(res, fixFinding(repo, input.id, input.choice)) }
        if (action === 'reveal') {
          // Show in Finder: the platform's own file manager opens the repo folder.
          showInFiles(repo.path)
          return json(res, { revealed: true })
        }
        if (action === 'import') { const { system } = workspace(repo); return json(res, importTokens(payload, system.tokens, { modes: modesOf(system) })) }
        if (action === 'draft') return json(res, draftProposal(repo, payload, getSettings().profile.name || 'You'))
        // A person's own edit from the token panel: applied at once, joining their version (sc-entry-saved)
        if (action === 'own-edit') return json(res, saveOwnEdit(repo, payload, getSettings().profile.name || 'You'))
        if (action === 'second-pick') {
          const input = z.object({ id: z.uuid(), pick: z.enum(['keep', 'replace', 'merge']) }).parse(payload)
          updateProposal(repo, input.id, item => {
            if (item.origin?.kind !== 'references' || !item.origin.second) throw new Error('This change has nothing to choose.')
            return { ...item, origin: { ...item.origin, second: { ...item.origin.second, pick: input.pick } } }
          })
          return json(res, workspace(repo))
        }
        if (action === 'part-undo') {
          // Undo on the message after Apply: the files go back at once (D146)
          const id = z.object({ id: z.uuid() }).parse(payload).id
          const kind = proposalsOf(repo).find(item => item.id === id)?.origin
          if (kind?.kind !== 'part' && !(kind?.kind === 'color-roles' && kind.clean)) throw new Error('Use Revert on this change.')
          // A revert that waits already may have been revised since: it is reviewed, never applied unseen
          if (proposalsOf(repo).some(item => item.revertOf === id && item.status === 'pending')) throw new Error('The opposite change waits for your review already. Open it in Changes.')
          const next = decideProposal(repo, draftRevert(repo, id, 'Declar', true).id, 'apply'), item = next.proposals.find(item => item.id === id)!
          if (item.origin?.kind === 'part') undonePart(repo, item)
          return json(res, next)
        }
        if (action === 'decision') {
          const input = z.object({ id: z.uuid(), decision: z.enum(['apply', 'reject']), say: z.string().max(80).optional() }).parse(payload)
          // D114: a redraft made on main's files moves this copy to main before it applies
          const drafted = input.decision === 'apply' ? workspace(repo).proposals.find(item => item.id === input.id) : undefined
          if (drafted?.main && drafted.status === 'pending') await moveToMain(repo, drafted)
          const next = decideProposal(repo, input.id, input.decision)
          // A move-in decided while Declar's agent still pairs or renames on it: stop that turn, or it reports "couldn't pair
          // anything … Nothing changed" beside the applied change (test round 6, Jo)
          const decided = next.proposals.find(item => item.id === input.id)?.origin
          const moving = decided?.kind === 'move-in' ? decided : undefined
          if (moving?.thread && (moving.roles === 'running' || moving.pairs.some(pair => pair.renaming === 'running'))) stopRun(repo, moving.thread, 'decided')
          noteDecision(repo, input.id, input.decision)
          const part = next.proposals.find(item => item.id === input.id), talk = part?.origin?.kind === 'part' && threads(repo).find(item => item.id === (part.origin as PartOrigin).thread)
          if (part && talk) saveThread(repo, { ...talk, messages: [...talk.messages.map(message => message.next ? { ...message, next: undefined } : message), { role: 'assistant', ...decidedPart(repo, part, input.decision) }] })
          if (input.decision === 'apply') { afterApply(repo, input.id, input.say); afterUpload(repo, input.id); checkAfterImport(repo, input.id) }
          return json(res, next)
        }
        if (action === 'library') {
          const input = z.object({ id: z.string().regex(/^[a-z0-9-]+$/) }).parse(payload)
          // A repo whose system came from another release of this Library system gets Replaces (D072 section 4); any other
          // project that already has tokens (its system, or variables in its CSS) gets the move-in change page (D077)
          const from = olderRelease(repo, input.id)
          if (from) return json(res, updateLibrary(repo, input.id, from, getSettings().profile.provider, getSettings().profile.name || 'You'))
          if (appTokens(repo)) {
            const proposal = draftMoveIn(repo, librarySystem(input.id).system, libraryEntry(input.id).name, { library: input.id })
            void runRolePass(repo, proposal.id).catch(() => undefined)
            const origin = proposal.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
            return json(res, { proposal, thread: threads(repo).find(item => item.id === origin.thread) })
          }
          return json(res, duplicateLibrary(repo, input.id, getSettings().profile.provider, getSettings().profile.name || 'You'))
        }
        if (action === 'library-keep') {
          const input = z.object({ id: z.uuid(), token: z.string().min(1).max(400), keep: z.boolean() }).parse(payload)
          return json(res, keepLibraryToken(repo, input.id, input.token, input.keep))
        }
        if (action === 'library-answer') {
          const input = z.object({ id: z.uuid(), themes: z.enum(['all', 'default']) }).parse(payload)
          return json(res, answerLibrary(repo, input.id, input.themes))
        }
        if (action === 'publish') {
          const input = z.object({ title: z.string().max(200), digest: z.string().max(64), mode: z.enum(['new', 'update']), update: z.boolean().optional(), thread: z.uuid().optional(), leaveOut: z.boolean().optional() }).parse(payload)
          return json(res, await publish(repo, input))
        }
        if (action === 'publish-new') {
          const input = z.object({ owner: z.string().max(100), name: z.string().max(100), visibility: z.enum(['private', 'public']), digest: z.string().max(64), thread: z.uuid().optional() }).parse(payload)
          return json(res, await publishNewRepo(repo, input))
        }
        if (action === 'update-main') return json(res, await updateFromMainInThread(repo, z.object({ thread: z.uuid().optional() }).parse(payload).thread))
        if (action === 'pr-ready') return json(res, await markReady(repo, z.object({ number: z.number().int().min(1) }).parse(payload).number))
        if (action === 'pr-state') return json(res, await pullRequestState(repo))
        if (action === 'code-context') return json(res, codeContext(repo, z.object({ id: z.uuid() }).parse(payload).id))
        if (action === 'undo') return json(res, undoReject(repo, z.object({ id: z.uuid() }).parse(payload).id))
        // D132: Save as a rule, Not now and the saved card's Undo, on the message that offered or saved the rule
        if (action === 'rule-save' || action === 'rule-dismiss' || action === 'rule-undo') {
          const input = z.object({ thread: z.uuid(), index: z.number().int().min(0).max(10000) }).parse(payload)
          return json(res, action === 'rule-save' ? saveRule(repo, input.thread, input.index, 'Declar') : action === 'rule-dismiss' ? dismissRule(repo, input.thread, input.index) : undoRule(repo, input.thread, input.index))
        }
        if (action === 'undo-revision') return json(res, undoEdit(repo, z.object({ id: z.uuid() }).parse(payload).id))
        if (action === 'revert') return json(res, draftRevert(repo, z.object({ id: z.uuid() }).parse(payload).id, 'Declar'))
        if (action === 'pick-agent') {
          const input = z.object({ thread: z.uuid(), provider: z.enum(providers) }).parse(payload)
          return json(res, pickAgent(repo, input.thread, input.provider))
        }
        if (action === 'stop') {
          stopRun(repo, z.object({ thread: z.uuid() }).parse(payload).thread)
          return json(res, { stopped: true })
        }
        if (action === 'compose') {
          const disconnected = new AbortController()
          res.once('close', () => disconnected.abort())
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' })
          res.flushHeaders()
          try { await compose(repo, payload, event => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n') }, disconnected.signal) }
          catch (error) { if (!res.destroyed) res.write(JSON.stringify({ type: 'error', text: (error as Error).message }) + '\n') }
          return res.end()
        }
      }
      return json(res, { error: 'Unknown action.' }, 404)
    } catch (error) {
      if (res.headersSent) return res.end()
      const message = error instanceof z.ZodError ? error.issues.map(issue => (issue.path.join('.') || 'Input') + ' — ' + issue.message).join('\n') : (error as Error).message
      return json(res, { error: message || 'That didn’t work. Try again.' }, 400)
    }
  })
  if (dev) {
    vite = await (await import('vite')).createServer({
      root: project, server: { middlewareMode: true, hmr: { server } }, appType: 'spa'
    })
  }
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => { server.removeListener('error', fail); done() })
    // Port taken: Vite would keep the process open after the error is said
  }).catch(async error => { await vite?.close(); throw error })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not start Declar.')
  noteOpen('http://127.0.0.1:' + address.port)
  await openLive(() => 'http://127.0.0.1:' + address.port + ' http://localhost:' + address.port)
  return { url: 'http://127.0.0.1:' + address.port, close: () => { closeLive(); server.close(); void vite?.close() } }
}

function dataStamp(repo: Parameters<typeof dataDir>[0]) {
  let latest = 0
  const walk = (dir: string, depth: number) => {
    let names: string[] = []
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      if (name === 'captures') continue
      const path = join(dir, name)
      try { const info = statSync(path); if (info.isDirectory()) { if (depth < 2) walk(path, depth + 1) } else if (info.mtimeMs > latest) latest = info.mtimeMs } catch { /* gone meanwhile */ }
    }
  }
  walk(dataDir(repo), 0)
  return String(Math.round(latest))
}
