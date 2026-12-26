// Declar's app, built from the design's Screens (beta build, step 2: the shell).
import { yours } from '../../shared/platform.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts.css'
import { modesOf, writeCss } from '../../shared/system.ts'
import { declarSystem } from '../../shared/declar-system.ts'
import { blankTurn, defaultProfile, isNoGitLine, providerNames, providers, type Boot, type ChatMessage, type Connections, type MarkName, type Profile, type Project, type Provider, type Reference, type Repo, type Shown, type TurnNext, type Workspace } from '../../shared/workspace.ts'
import { api, isExample, isPublic, readRepos } from '../api.ts'
import { AgentDraft, ConnectDialog } from './agents.tsx'
import { ConnectApp, homeLine } from './connect-app.tsx'
import { MoveInChange } from './move-in.tsx'
import type { HomeState } from '../../server/home.ts'
import { PreviewPage } from './preview.tsx'
import { AreaOver, AreaPage, areaFrames, isAreaPage, useAreaUi } from './areas.tsx'
import { Composer, Thread, engines, useConversation } from './conversation.tsx'
import { ImportProposal, ImportThread, ScreenPage, ScreensPage, importApi, screensCard, useImport } from './adopt.tsx'
import { CodeImportDialog } from './code-import.tsx'
import { CheckPage, CodeChange, FindingRows, shownFindings, busyNote, checkApi, isCodeChange, useCheck } from './check.tsx'
import { readableAsk } from '../../shared/check.ts'
import { countLabel } from '../../shared/check-run.ts'
import { addWhatFits, readImage, type Attached } from './composer-parts.tsx'
import { allMerged, ChangesPage, changesApi, isPlainChange, useMergedCheck } from './changes.tsx'
import { PartOrChange, type PartActions } from './parts.tsx'
import { partAnswers, partAsks, partOf, partRuns, partStep, valuesAsk, valuesOf, type PartAnswer } from './part-words.ts'
import { PublishDialog } from './publish.tsx'
import { FileImportProposal, ImportDialog, ImportRunThread, ImportWorking, fileImportApi, useFileImport } from './figma.tsx'
import { FirstRun, Welcome, type Brought } from './firstrun.tsx'
import { AgentMark, Icon } from './icons.tsx'
import { GuidesPage } from './guides.tsx'
import { CloneDialog } from './source.tsx'
import { DuplicateDialog, LibraryPage, LibraryProposal, QuestionCard, libraryLine, turnExtras, useLibrary, type LibraryItem } from './library.tsx'
import { areaOf, counts, css, factsLine, followTo, isBlank, opener, plural, version, type RunEnd } from './model.ts'
import { DraftOverview, ReferencesDialog, ReferencesWorking, draftLine, draftOf, draftStatus, draftWorkspace, setFaviconBase, startText } from './references.tsx'
import { AccountMenu, Export, History, Home, NewProject, NewProjectButton, StartBlank, Overview, ProjectMenu, ProjectSettings, Projects, DeleteProject, Search, Trash, type Way } from './pages.tsx'
import { SettingsPage, SettingsPane, SettingsSide, ShortcutsDialog, openSettings } from './settings.tsx'
import { areas, go, href, parse, settingsSlugs, useRoute, type Area, type Route } from './route.ts'
import { AgentAtWork, CouldntOpen, EngineBanner, Loading, Notices, disconnect, useWatch } from './states.tsx'
import { AppShell, AreaBar, ChangeBar, Mark, cx, AreaMenu, Conversation, squareOf, DraftHead, EnginePicker, FloatBar, OpenCheck, PageHead, PhoneShell, ProjectShell, Rail, Sidebar, useCompact, useFolded, Toasts, signIn, toast } from './shell.tsx'
import './hub/components.css'
import './overlay-scroll.ts'
import { useSkeleton } from './skeleton.ts'
import { DemoBar, DemoTry, MacDialog } from '../demo/bar.tsx'
import { nextFor, libraryOpening, opening, previewLine, scripted } from '../demo/script.ts'
import { MacOnly, macEvent, openMac } from '../demo/mac.ts'
import { demoPerson } from '../demo/store.ts'
import './hub/screens.css'
import './hub/frames.css'
import './app.css'
import './agents.css'
import './phone.css'

/** The area a Check finding belongs to: contrast findings are colors' (founder recheck aab2974) */
const areaOfFinding = (f: { area: string }): Area | undefined => f.area === 'Contrast' ? 'color' : (Object.keys(areas) as Area[]).find(key => areas[key].title === f.area)

// What changes something or needs Declar on the Mac (D085, D150): in the browser demo these open the one dialog instead
const macOnly: Overlay[] = ['new', 'blank', 'clone', 'references', 'duplicate', 'code-import', 'publish', 'connect', 'connect-app', 'settings', 'rename']
type Overlay = '' | 'project-context' | 'mac' | 'clone' | 'search' | 'account' | 'new' | 'blank' | 'project-menu' | 'project-menu-page' | 'settings' | 'rename' | 'export' | 'area' | 'history' | 'duplicate' | 'references' | 'publish' | 'connect' | 'connect-app' | 'code-import' | 'shortcuts'

// A new page starts at the top; Back and Forward return to where that page was (12 Dec 23:50). place is the route
// without its selected entry, so picking a row in a table doesn't move the page. Each history entry keeps a key in its state.
const scrollers = () => [...document.querySelectorAll<HTMLElement>('.apage, :where(.page) > .body, .phone .body')]

// A finding's chip in a new conversation says what it removes, not only how many: "Remove 9 tokens" and "Remove the old block"
// meant nothing to testers who hadn't opened Check (test round 7, Nia, Sam, Jo)
// The name the tokens share before their step (chart.1 to chart.5: chart), so two Remove chips read apart (round 7, Theo)
const family = (keys: string[]) => { const head = keys[0].split(/[.-]/)[0]; return keys.every(key => key.split(/[.-]/)[0] === head) ? head : '' }
// When Apply or Reject goes from the page, focus lands on the page's title, not the window's start (test round 7, Priya: the
// next Tab skipped Revert and Publish)
const refocus = () => setTimeout(() => { const at = document.activeElement; if (at && at !== document.body && at.isConnected) return
  const h = document.querySelector<HTMLElement>('.d-main h1, main h1, h1'); if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }) } }, 60)
const chipOf = (f: { kind: string; area?: string; tokens?: string[]; action?: string; literal?: string }) =>
  f.kind === 'unused' && f.tokens?.length ? 'Remove ' + (f.tokens.length === 1 ? 'unused ' + f.tokens[0] : f.tokens.length + ' unused ' + (family(f.tokens) ? family(f.tokens) + ' ' : '') + (f.area === 'Color' ? 'colors' : 'tokens'))
  : f.kind === 'duplicate' && f.action === 'Remove the old block' ? 'Remove the duplicate theme block'
  : (f.action ?? '') + (f.literal ? ' for ' + f.literal : '')

const describeLook = 'Describe the look in the conversation and Declar drafts every area as one change.'
function useScrollMemory(place: string) {
  const saved = useRef(new Map<string, number[]>())
  useEffect(() => {
    const keyOf = () => {
      let key = (history.state as { scroll?: string } | null)?.scroll
      if (!key) { key = Math.random().toString(36).slice(2); history.replaceState({ ...(history.state ?? {}), scroll: key }, '') }
      return key
    }
    const save = () => saved.current.set(keyOf(), scrollers().map(el => el.scrollTop))
    document.addEventListener('scroll', save, true)
    return () => document.removeEventListener('scroll', save, true)
  }, [])
  useLayoutEffect(() => {
    const key = (history.state as { scroll?: string } | null)?.scroll
    const at = key ? saved.current.get(key) : undefined
    const put = () => scrollers().forEach((el, i) => { el.scrollTop = at?.[i] ?? 0 })
    put()
    // A page that fills in after it loads gets its place back once it has height
    if (at) { const frame = requestAnimationFrame(put); const late = setTimeout(put, 300); return () => { cancelAnimationFrame(frame); clearTimeout(late) } }
  }, [place])
}

/** D100: the turns an import's conversation gained after the import's own (Apply's "Applied, as version 1." with its Check line):
 *  everything after the turn that carried the change */
const afterImport = (messages: ChatMessage[], proposal?: string) => {
  // Applied before the import's question was answered: no summary yet, so everything after the request
  const at = proposal ? messages.findIndex(m => m.proposals?.includes(proposal)) : -1
  return messages.slice(at >= 0 ? at + 1 : messages.findIndex(m => m.role === 'user') + 1)
}

function App() {
  const route = useRoute()
  useScrollMemory(JSON.stringify({ ...route, entry: undefined }))
  const ownUi = useAreaUi(route)
  // The demo's Add, Remove and Add mode open "This runs on your Mac" at the first press, not after a form is filled in (D150).
  // A token's panel still opens, as its values are worth a look; its Save opens the dialog
  const areaUi = useMemo(() => isPublic ? { ...ownUi, setDialog: (value: string) => value ? openMac() : ownUi.setDialog(''),
    setEditing: (value: string) => value && !value.startsWith('token:') ? openMac() : ownUi.setEditing(value) } : ownUi, [ownUi])
  const [boot, setBoot] = useState<Boot>()
  // Read the repos once at start, so New project and Duplicate open with their folder row final (readRepos)
  useEffect(() => { void readRepos().catch(() => undefined) }, [])
  const [profile, setProfile] = useState<Profile>(defaultProfile)
  const [connections, setConnections] = useState<Connections>()
  const [projects, setProjects] = useState<Project[]>([])
  const [workspace, setWorkspace] = useState<Workspace>()
  const [overlay, setShown] = useState<Overlay>('')
  // The first arrival on Home after the first run greets by name (sc-first-run-home); leaving Home ends it for good
  const [greet, setGreet] = useState(false)
  // Leaving the first run for a project: its page arrives with the 240 ms fade-up after the cross-fade (f-motion), once; it
  // ends when that fade-up does, since the Overview shows only once the project has loaded
  const [arrive, setArrive] = useState(false)
  // The browser demo (D085): Publish, Connect, Clone, Import from code and every folder action open "This runs on your Mac"
  const setOverlay = useCallback((next: SetStateAction<Overlay>) => setShown(current => {
    const value = typeof next === 'function' ? next(current) : next
    return isPublic && macOnly.includes(value) ? 'mac' : value
  }), [])
  useEffect(() => {
    if (!isPublic) return
    const mac = () => setShown('mac')
    // The dialog is the whole answer: what the action was waiting for is dropped quietly
    const quiet = (event: PromiseRejectionEvent) => { if (event.reason instanceof MacOnly) event.preventDefault() }
    addEventListener(macEvent, mac); addEventListener('unhandledrejection', quiet)
    return () => { removeEventListener(macEvent, mac); removeEventListener('unhandledrejection', quiet) }
  }, [])
  // Trash (D099): what is in it, and what Delete now or Delete all is asking about
  const [trash, setTrash] = useState<Project[]>()
  const [deleting, setDeleting] = useState<Project | 'all'>()
  // The project menu from a sidebar row (sc-project-context): which project, where, and the row focus returns to
  const [context, setContext] = useState<{ id: string; name: string; at?: { x: number; y: number }; row: HTMLElement; card?: boolean }>()
  /** The Projects card whose name is edited in place (sc-projects-rename) */
  const [renaming, setRenaming] = useState<string>()
  // A sidebar row being renamed in place (sc-sidebar-rename, 16 Dec 22:30)
  const [sideRenaming, setSideRenaming] = useState<string>()
  /** Export from a Projects card: its dialog over Projects, which stays (build questions 16 Dec 21:45, sc-projects-export) */
  const [exporting, setExporting] = useState<Workspace>()
  // Project settings from a project's menu on Home or Projects opens over that page, as Export does (sc-sidebar-settings)
  const [setting, setSetting] = useState<Workspace>()
  // A menu item that needs the project open (Rename, Project settings, Export): it opens once that project has loaded
  const [after, setAfter] = useState<{ id: string; overlay: Overlay }>()
  const [newWay, setNewWay] = useState<Way>()
  const [loadError, setLoadError] = useState('')
  // D081: an opening project keeps its shape at once; its rows show after 200 ms and stay at least 400 ms
  const pageHeld = useSkeleton(route.page === 'project' && !workspace && !loadError)
  const [attached, setAttached] = useState<Attached[]>([])
  // An add that went past 15 (D101): the composer's warning tray says so until one is removed
  const [capped, setCapped] = useState(false)
  // Screenshots attached on Home's composer, which Send hands to Start from references (D101)
  const [seed, setSeed] = useState<File[]>([])
  const [focus, setFocus] = useState(0)
  const [convOpen, setConvOpen] = useState(false)
  const library = useLibrary()
  const [duplicating, setDuplicating] = useState<LibraryItem>()
  const [connecting, setConnecting] = useState('')  // the project whose Connect dialog is open (a project's menu, or Settings)
  const [homeInfo, setHomeInfo] = useState<HomeState>()  // where a system kept in its own folder lives (D074): its apps, a move in
  const [into, setInto] = useState<Repo>()  // the repo picked in New project, for the Library or references
  const [start, setStart] = useState<{ repo: string; references?: Reference[]; items?: Shown[]; brief?: string }>()
  // A brief typed at the first run's way step drafts on the working stage, "From your description" (sc-first-run-typed-working)
  const [described, setDescribed] = useState<string>()
  const [checkArea, setCheckArea] = useState<string>()  // the area Check opens filtered to, from that area's findings count
  // Check reached any other way opens on All
  const onCheckView = route.page === 'project' && route.view === 'check'
  useEffect(() => { if (!onCheckView) setCheckArea(undefined) }, [onCheckView])
  const [codeRepo, setCodeRepo] = useState<Repo>()  // the repo the Import from code dialog opens on
  const close = useCallback(() => setOverlay(''), [])
  useEffect(() => { if (after && workspace?.repo.id === after.id) { setOverlay(after.overlay); setAfter(undefined) } }, [after, workspace])
  // Settings is a page (D064): Back to app returns to the page it was opened from, kept for the tab's life so a reload keeps it
  useEffect(() => { if (route.page !== 'settings') sessionStorage.setItem('declar:from', location.hash || '#/') }, [route])
  const backToApp = useCallback(() => { location.hash = sessionStorage.getItem('declar:from') || href({ page: 'home' }) }, [])
  const projectId = route.page === 'project' ? route.id : ''

  // Folder dialogs wait for the project list, so they open final (13 Dec)
  const [projectsRead, setProjectsRead] = useState(false)
  const loadProjects = useCallback(() => api.projects().then(list => { setProjects(list); setProjectsRead(true) }).catch(() => undefined), [])
  const loadConnections = useCallback(() => { void api.connections().then(setConnections).catch(() => undefined) }, [])
  useEffect(() => {
    void api.boot().then(result => {
      setBoot(result); setFaviconBase(result.favicons)
      setProfile(result.profile)
      if (!result.onboarded && route.page !== 'welcome' && route.page !== 'first') go({ page: 'welcome' })
    }).catch(e => setLoadError((e as Error).message))
    void loadProjects(); loadConnections()
  }, [])
  // The demo is Home, the example system and the Library (D150): it opens on the example's screens (sc-demo-overview), and so does any
  // address it leaves out
  const demoAway = isPublic && (!location.hash || route.page !== 'home' && route.page !== 'project' && route.page !== 'library')
  useEffect(() => {
    if (demoAway) history.replaceState(null, '', href({ page: 'project', id: 'example', area: 'preview' })), dispatchEvent(new HashChangeEvent('hashchange'))
  }, [demoAway])
  // A reload starts the demo over, so a change from before it has no page: its address leads to the screens
  const demoGone = isPublic && route.page === 'project' && route.area === 'changes' && !!route.entry && !!workspace && workspace.repo.id === route.id && !workspace.proposals.some(p => p.id === route.entry)
  useEffect(() => { if (demoGone) go({ page: 'project', id: 'example', area: 'preview' }) }, [demoGone])
  // Before the first run is done, every address leads to the welcome (a project link opened early found no project)
  useEffect(() => {
    if (boot && !isPublic && !boot.onboarded && route.page !== 'welcome' && route.page !== 'first') go({ page: 'welcome' })
  }, [boot, route.page])
  useEffect(() => { if (route.page !== 'home') setGreet(false) }, [route.page])
  // Once onboarded, the welcome and the first run are behind you: Back from Home lands on Home, not on the first question
  useEffect(() => {
    // Read the address itself: a way in that just left the first run (the Library, references) has moved it on already
    const at = parse(location.hash).page
    if (!boot?.onboarded || isPublic || (at !== 'welcome' && at !== 'first')) return
    history.replaceState(null, '', href({ page: 'home' })); dispatchEvent(new HashChangeEvent('hashchange'))
  }, [boot?.onboarded, route.page])
  // Only the newest read of the workspace is shown: on a busy machine the first read of a reload can answer after a later
  // refresh (a closed pull request read as still published, e2e publish 20 Dec)
  const reads = useRef(0)
  const refresh = useCallback(async () => {
    if (!projectId) return
    const ticket = ++reads.current
    try { const next = await api.workspace(projectId); const now = parse(location.hash); if ('id' in now && now.id !== projectId) return; if (ticket !== reads.current) return; setWorkspace(next); void loadProjects() } catch (e) { if (ticket === reads.current) setLoadError((e as Error).message) }
  }, [projectId, loadProjects])
  // Projects opened before show at once from memory while Declar reads them again (no loading flash between places)
  const seen = useMemo(() => new Map<string, Workspace>(), [])
  useEffect(() => { if (workspace) seen.set(workspace.repo.id, workspace) }, [workspace, seen])
  // A system in a folder of its own: whether it is in an app yet, and the move-in pull request; a merge opens the app's project
  const homeId = workspace && !workspace.library && !isExample(workspace.repo.id) ? workspace.repo.id : ''
  const loadHome = useCallback(() => { if (!homeId) { setHomeInfo(undefined); return } void api.home(homeId).then(next => {
    if (next.moved) { void loadProjects(); go({ page: 'project', id: next.moved, area: 'overview' }) } else setHomeInfo(next) }, () => setHomeInfo(undefined)) }, [homeId, loadProjects])
  useEffect(() => { loadHome() }, [loadHome, overlay])
  useEffect(() => { if (!homeInfo?.moving) return; const timer = setInterval(loadHome, 15000); return () => clearInterval(timer) }, [homeInfo?.moving, loadHome])
  useEffect(() => {
    setWorkspace(current => current?.repo.id === projectId ? current : seen.get(projectId))
    // Nothing is read before Boot decides the route: before onboarding a deep link goes to Welcome (stress re-run: a stray 400)
    if (!projectId || (!isPublic && !boot?.onboarded)) return
    const known = projects.find(p => p.id === projectId)
    // Opening a project remembers it, so it moves to the top of Projects
    // The browser demo's project has no folder: it is answered by src/demo, never opened by path (D085)
    const open = known && !isPublic && !isExample(projectId) ? api.open(known.path) : api.workspace(projectId)
    // A project left before its answer came is not shown over the one opened since (a race the Add token spec hit, 20 Dec)
    let live = true
    const ticket = ++reads.current
    void open.then(next => { if (!live || ticket !== reads.current) return; setWorkspace(next); setLoadError(''); void loadProjects() }).catch(e => { if (live) setLoadError((e as Error).message) })
    return () => { live = false }
  }, [projectId, boot?.onboarded])

  // Theme: the person's pick, or the system's. Declar's own chrome is themed from its own system file; when the open
  // project is Declar's own repo, its current values show live.
  // The design's styles key Dark on [data-theme="dark"], so System resolves to the Mac's current mode and follows it.
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => { document.documentElement.dataset.theme = profile.theme === 'system' ? (media.matches ? 'dark' : 'light') : profile.theme }
    apply(); media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [profile.theme])
  // In the demo a change shows on the example's screens only, so Declar itself keeps its look (D150)
  const own = !isPublic && workspace?.initialized && (workspace.repo.path === boot?.appRepo || isExample(workspace.repo.id)) && workspace.system.tokens.ink
    ? { ...declarSystem, tokens: { ...declarSystem.tokens, ...workspace.system.tokens } } : declarSystem
  const themeCss = useMemo(() => writeCss(own), [own])
  const saveProfile = (next: Profile) => { setProfile(next); return api.profile(next).then(saved => { setProfile(saved); return saved }) }
  const setTheme = (theme: Profile['theme']) => { const next = { ...profile, theme }; setProfile(next); void api.profile(next) }
  const flipTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
  // A model is kept only for the agent it was picked with (First run 1b: Qwen through OpenCode with Ollama)
  const setProvider = (provider: Provider, model?: string) => { if (isPublic) return openMac(); const next = { ...profile, provider, model, noAgent: undefined }; setProfile(next); void api.profile(next) }

  // D069: the page opens the change a run drafted, once, at the end (decided further down, where the page's state is)
  const runEnded = useRef<(end: RunEnd) => void>(undefined)
  const ownConversation = useConversation(workspace, profile.provider, refresh, useCallback((end: RunEnd) => runEnded.current?.(end), []))
  // The demo sends its written example and Check, which Declar answers itself; anything else opens the dialog (D150)
  const conversation = isPublic ? { ...ownConversation, send: (async (...ask) => !workspace?.library && (ask[8] || scripted(ask[0])) ? ownConversation.send(...ask) : openMac()) as typeof ownConversation.send } : ownConversation
  const imports = useImport(workspace, conversation.show, refresh, conversation.thread?.id)
  const checker = useCheck(workspace, conversation.show, refresh)
  // A cleanup that ended, was applied or was undone changes which colors have no name, also when the system stays the same
  const { reload: reloadCheck } = checker, applied = workspace?.proposals.filter(p => p.status === 'applied').length
  useEffect(() => { if (!conversation.busy) void reloadCheck().catch(() => { /* the next Check says it */ }) }, [conversation.busy, applied, reloadCheck])
  // Reject on Screens starts Declar's redo at once, in the conversation open (design answer 14 Dec 09:20, 3; sc-review-redo)
  // The screen being redone: its header reads Rejected while Declar works, not the last try's "not redone" (usability redo-c035192, 8)
  const [redoing, setRedoing] = useState('')
  const redo = (id: string, note: string) => { setPhoneTab('conv'); setRedoing(id); void conversation.send(note, [], undefined, undefined, false, undefined, id).then(() => imports.load()).finally(() => setRedoing('')) }
  useMergedCheck(workspace, () => { void refresh(); void conversation.reload() })
  const ownFiles = useFileImport()
  const files = isPublic ? { ...ownFiles, open: openMac } : ownFiles
  // The open project's system file, the service and any agent at work are watched while the page is open (states.tsx)
  const watch = useWatch(projectId, workspace?.revision, route.page === 'project' && !!workspace && !workspace.library && !isExample(workspace.repo.id) && !isPublic)
  // Real time: when Declar's record of the open project changes underneath the page (an agent's draft over MCP, an import's
  // step, a change applied in another tab), the page and its conversation take it in on the next pulse, with no reload
  const stamp = useRef('')
  // ⌘⇧P (the Shortcuts sheet): Publish wherever the header's Publish button is, and nothing where it isn't
  const canPublish = useRef(false)
  useEffect(() => {
    const next = watch.stamp ? projectId + ':' + watch.stamp : ''
    if (next && stamp.current && stamp.current !== next && stamp.current.startsWith(projectId + ':') && !conversation.busy) { void refresh(); void conversation.reload() }
    if (next) stamp.current = next
  }, [watch.stamp, projectId])

  // Keyboard (the shortcuts sheet)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const k = e.key.toLowerCase()
      if (isPublic && (k === ',' || k === '/')) return
      if (k === 'p' && e.shiftKey) { if (canPublish.current) { e.preventDefault(); setOverlay('publish') } }
      else if (k === 'k') { e.preventDefault(); setOverlay(o => o === 'search' ? '' : 'search') }
      else if (k === '/') { e.preventDefault(); setOverlay(o => o === 'shortcuts' ? '' : 'shortcuts') }
      else if (k === ',') { e.preventDefault(); openSettings('Profile') }
      // ⌘\ opens the open project's settings, so ⌘, stays Settings (D062)
      else if (k === '\\' && workspace && route.page === 'project') { e.preventDefault(); setOverlay(o => o === 'settings' ? '' : 'settings') }
      else if (k === 'j' && workspace) { e.preventDefault(); setConvOpen(o => !o) }
      else if (k === 'n' && workspace) { e.preventDefault(); conversation.fresh(); setFocus(f => f + 1) }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [workspace, conversation, route.page])

  // The name is Declar's own (D063); the photo is the one added here, else GitHub's once connected. GitHub is optional.
  const github = connections?.github.state === 'ready' ? connections.github.account : undefined
  // The name leads (D063); someone onboarded before Declar asked for a name shows their GitHub login until they add one
  const gh = connections?.github.state === 'ready' ? connections.github : undefined
  const account = isPublic ? demoPerson : boot ? { name: profile.name || (gh?.account ? '@' + gh.account : ''), photo: profile.photo || gh?.avatar } : undefined
  const compact = useCompact()
  const folded = useFolded()
  // A phone that turns or unfolds keeps what you were looking at: the conversation stays open, the page stays the page (test round
  // 9, Yuki: turning closed the chat, folding a change's page landed in the conversation)
  const shape = useRef(compact)
  useEffect(() => {
    if (shape.current === compact) return
    shape.current = compact
    if (compact) setPhoneTab(convOpen ? 'conv' : 'page'); else if (folded) setConvOpen(phoneTab === 'conv')
  }, [compact])
  // The rail's conversation button shows a dot when Declar has said something new while the conversation is folded away (design: Rail, D041)
  const said = conversation.list.reduce((n, t) => n + t.messages.length, 0) + (workspace?.proposals.length ?? 0)
  const [saidSeen, setSaidSeen] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!projectId || !conversation.loaded) return
    const stored = Number(localStorage.getItem('declar-seen:' + projectId))
    if (!folded || convOpen || !stored) { localStorage.setItem('declar-seen:' + projectId, String(said)); setSaidSeen(all => ({ ...all, [projectId]: said })) }
    else setSaidSeen(all => all[projectId] === undefined ? { ...all, [projectId]: stored } : all)
  }, [projectId, conversation.loaded, folded, convOpen, said])
  const news = folded && !convOpen && saidSeen[projectId] !== undefined && said > saidSeen[projectId]
  // Laid over the page (under 1120), the conversation folds away when something in it opens a page (Review, a token, Apply's
  // result), so that page shows: a drawer (build questions 16 Dec 23:50, sc-conversation-tablet)
  // Only a page opened by a click in the conversation folds it: a page the page itself opens leaves it as it is
  const at = location.hash
  const lastAt = useRef(at), convClick = useRef(0)
  useEffect(() => { if (lastAt.current !== at) { lastAt.current = at; if (folded && Date.now() - convClick.current < 8000) { convClick.current = 0; setConvOpen(false) } } }, [at, folded])
  const [phoneTab, setPhoneTab] = useState<'conv' | 'page'>('page')
  // Capture screens with no import yet starts a capture-only run that asks in its own conversation first; folded away (under
  // 1120, or the phone's page tab), that question would sit unseen behind "Waiting for your answer", so the conversation opens
  // (journey sims round 1, S4)
  const captureScreens = async () => {
    const first = !imports.run
    if (first) cameFrom.current = conversation.thread?.id
    await imports.again(undefined)
    if (first && folded) { captureOpened.current = true; setConvOpen(true); setPhoneTab('conv') }
  }
  const capturePage = () => { go({ page: 'project', id: projectId, area: 'screens' }); void captureScreens() }
  // Opened only for its question, the conversation folds away again once the capture ends, so the screens it took show
  // (journey sims round 2: at 1024 it stayed over the Screens grid)
  const captureOpened = useRef(false)
  // The capture asks in a conversation of its own; the one you were in comes back when it ends (test round 9, five testers thought
  // theirs was gone)
  const cameFrom = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!cameFrom.current || !imports.run || !['done', 'stopped', 'failed'].includes(imports.run.status)) return
    if (conversation.thread?.id === imports.run.thread) conversation.open(cameFrom.current)
    cameFrom.current = undefined
  }, [imports.run?.status])
  useEffect(() => {
    if (!captureOpened.current || !imports.run || !['done', 'stopped', 'failed'].includes(imports.run.status)) return
    captureOpened.current = false; setConvOpen(false); setPhoneTab('page')
  }, [imports.run?.status])
  const [sheet, setSheet] = useState(false)
  // D069, The page and Declar's work. While a run works, any move of the page counts: another place (area, view, entry),
  // the editor panel, a dialog, typing outside the conversation. One that drafted a change opens it when it ends, unless
  // the page was moved; the run's card then reads Pending, since the change is on the page. Back returns to where you were.
  const watching = useRef<{ before: string[]; touched: boolean; place: string } | null>(null)
  const [follow, setFollow] = useState('')
  const place = location.hash + '|' + overlay + '|' + areaUi.editing + '|' + areaUi.dialog
  useEffect(() => {
    if (conversation.busy) watching.current = { before: (workspace?.proposals ?? []).filter(p => p.status === 'pending').map(p => p.id), touched: false, place }
  }, [conversation.busy])
  // Moving somewhere after the run began means you went elsewhere; the move that sent it (Publish closing on Ask Declar to
  // redraft, sc-publish-redraft-running) is where the run starts, not a move away
  useEffect(() => { if (watching.current && watching.current.place !== place) watching.current.touched = true; setFollow('') }, [place])
  useEffect(() => {
    const typed = (event: Event) => { if (watching.current && !(event.target as Element | null)?.closest?.('.d-comp, .d-thread')) watching.current.touched = true }
    document.addEventListener('input', typed, true)
    return () => document.removeEventListener('input', typed, true)
  }, [])
  runEnded.current = end => {
    const seen = watching.current
    watching.current = null
    const id = seen && followTo(end, { repo: workspace?.repo.id, thread: conversation.thread?.id, before: seen.before, touched: seen.touched, compact: compact && !isPublic,
      dialog: !!overlay || !!areaUi.dialog || !!document.querySelector('[role="dialog"]'), on: route.page === 'project' ? route.entry : undefined })
    // The demo's change opens on a phone too: seeing it is the point (D150)
    if (id) { setFollow(id); if (isPublic) setPhoneTab('page') }
  }
  // Opens once the change has reached the page's copy of the workspace
  useEffect(() => {
    if (!follow || !workspace || workspace.repo.id !== projectId) return
    const drafted = workspace.proposals.find(p => p.id === follow && p.status === 'pending')
    // A draft from references opens on the project's Overview, the system as it would be with the change under Needs you
    // (D045, design 15 Dec 23:45); any other change opens on its own page
    if (drafted) { setFollow(''); go(drafted.origin?.kind === 'references' || drafted.origin?.kind === 'described' ? { page: 'project', id: projectId, area: 'overview' } : { page: 'project', id: projectId, area: 'changes', view: 'all', entry: follow }) }
  }, [follow, workspace, projectId])
  const engine = <EnginePicker value={profile.provider} connections={isPublic ? undefined : connections} options={(Object.keys(engines) as Provider[]).map(id => ({ id, name: engines[id] }))} onPick={setProvider} />

  // Leaving the first run (sc-first-run-handoff, build questions 15 Dec 16:30): saved as onboarded first, then one 160 ms
  // cross-fade straight to where the pick leads (never Home on the way); a dialog there opens once the fade is done, with its
  // own arrival. Boot turns onboarded in the same moment the address moves on, so no guard sends it anywhere else.
  const leave = (to: Route, then?: () => void) => {
    setBoot(b => b && { ...b, onboarded: true }); setArrive(to.page === 'project'); go(to)
    if (then) setTimeout(then, 200)
  }
  const endFirst = async (to: 'home' | 'app' | 'code' | Way, repo?: Repo, brought?: Brought) => {
    await api.onboarded()
    // Figma and references asked in the conversation (build questions 15 Dec 19:15, 19:25): the import's or the draft's own
    // working stage, in the project Declar just opened
    if (to === 'figma' && repo && brought && 'files' in brought) {
      // A Figma file that can't be read in ends as a draft does (build questions 15 Dec 20:45): its project's empty Overview, and
      // in the conversation what failed, "Nothing changed." and Try again
      const started = await files.start(repo, brought.files, brought.read, brought.items).catch(async (e: Error) => {
        const opened = (await api.open(repo.path)).repo
        setFigmaFailed({ repo: opened.id, path: repo.path, brought, error: e.message }); setPhoneTab('conv')
        return undefined
      })
      await loadProjects()
      if (!started) { const id = (await api.open(repo.path)).repo.id; return leave({ page: 'project', id, area: 'overview' }) }
      // Read in before the move, so the shell paints whole in one frame (16 Dec 15:14)
      const opened = await api.open(repo.path); seen.set(opened.repo.id, opened)
      return leave({ page: 'project', id: started.repo.id, area: 'changes' })
    }
    if (to === 'blank' && repo && brought && 'brief' in brought) {
      // Read in before the move, as references does: the project shell paints whole in its first frame, never the rail and
      // page bar a frame ahead of the conversation (16 Dec 15:14)
      const opened = await api.open(repo.path)
      await loadProjects()
      seen.set(opened.repo.id, opened)
      setStart({ repo: repo.id, brief: brought.brief }); setDescribed(repo.id); setFirstDraft({ repo: repo.id, brief: brought.brief })
      return leave({ page: 'project', id: repo.id, area: 'overview' })
    }
    if (to === 'references' && repo && brought && 'references' in brought) {
      const opened = await api.open(repo.path)
      await loadProjects()
      seen.set(opened.repo.id, opened)
      setStart({ repo: opened.repo.id, references: brought.references, items: brought.items }); setFirstDraft({ repo: opened.repo.id, references: brought.references, items: brought.items })
      return leave({ page: 'project', id: opened.repo.id, area: 'overview' })
    }
    if (to === 'home') { await loadProjects(); setGreet(true); return leave({ page: 'home' }) }
    if (to === 'library') { setInto(repo); setOverlay(''); return leave({ page: 'library' }) }
    if (to === 'references') { setInto(repo); return leave({ page: 'home' }, () => setOverlay('references')) }
    if (to === 'figma') return leave({ page: 'home' }, () => files.open(undefined, repo))
    if (!repo) return leave({ page: 'home' }, () => openNew(to === 'app' ? undefined : to as Way))
    // In the app's own folder: Start blank writes its empty system (sc-blank-overview); Import from code drafted its one change
    // already, so Open doesn't import again; Skip for now opens it as it is
    const opened = await api.open(repo.path)
    if (to === 'blank' && !opened.initialized) await api.init(opened.repo.id, to, opened.repo.name)
    await loadProjects()
    if (to === 'code' && brought && 'brief' in brought) { setFirstAsk({ repo: opened.repo.id, text: brought.brief }); setPhoneTab('conv') }
    leave({ page: 'project', id: opened.repo.id, area: 'overview' })
  }
  // Import from code starts at its dialog; Import there opens the repo and starts the import
  const importCode = async (repo: Repo) => {
    const opened = await api.open(repo.path)
    const run = await importApi.start(opened.repo.id)
    await loadProjects()
    setOverlay('')
    // A JavaScript tokens package has no screens to wait for: Import lands on the change it drafted (Fluent walk 1b6818b)
    go(run.source.kind === 'js' && run.proposal ? { page: 'project', id: opened.repo.id, area: 'changes', view: 'all', entry: run.proposal } : { page: 'project', id: opened.repo.id, area: 'screens' })
  }
  const openCode = (repo?: Repo) => { setCodeRepo(repo); setOverlay('code-import') }
  const loadTrash = useCallback(() => api.trashed().then(setTrash).catch(() => undefined), [])
  useEffect(() => { void loadTrash() }, [loadTrash])
  // Remove from Declar moves the project to Trash at once; the toast's Undo takes it back (sc-project-removed)
  const remove = async (id: string, name: string) => {
    if (isPublic) return openMac()
    setOverlay('')
    try { await api.trash(id) } catch (e) { toast((e as Error).message); return }
    await Promise.all([loadProjects(), loadTrash()])
    if (projectId === id) go({ page: 'projects' })
    toast(<>Moved <b>{name}</b> to Trash. Its folder stays on {yours}.</>, { label: 'Undo', run: () => void restore(id) })
  }
  const restore = async (id: string) => { await api.restore(id); await Promise.all([loadProjects(), loadTrash()]) }
  // Restore from Trash (design questions, "Trash: Restore feedback"): the card leaves at once; the toast names it, with Open
  const restoreFromTrash = async (project: Project) => {
    setTrash(list => list?.filter(item => item.id !== project.id))
    await restore(project.id)
    toast(<>Restored <b>{project.title}</b>.</>, { label: 'Open', run: () => go({ page: 'project', id: project.id, area: 'overview' }) })
  }
  const deleteNow = async () => {
    const target = deleting
    setDeleting(undefined)
    if (target === 'all') await api.emptyTrash(); else if (target) await api.forget(target.id)
    await loadTrash()
  }
  // Search in the demo opens the page an entry is on, with it picked: there is no message to attach it to (D150)
  const showEntry = useCallback((key: string) => {
    const [kind, ...rest] = key.split(':'), id = rest.join(':'), token = workspace?.system.tokens[id]
    if (!workspace) return
    const area: Area = kind === 'component' ? 'components' : kind !== 'token' ? 'guidelines' : token && areaOf(id, token) || 'other'
    setPhoneTab('page')
    go({ page: 'project', id: workspace.repo.id, area, ...(area === 'color' || area === 'typography' ? { view: 'tokens' } : {}), ...(kind === 'token' ? { entry: id } : {}) })
  }, [workspace])
  const onEntry = useCallback((key: string) => {
    if (key.startsWith('thread:')) { conversation.open(key.slice(7)); return }
    if (!workspace) return
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    const name = kind === 'token' ? id : kind === 'component' ? workspace.system.components[id]?.name : workspace.system.guidelines[id]?.name
    // A color token's chip shows its swatch (D101); past 15, nothing is dropped and the tray says so
    // A draft's tokens aren't in the system until it is applied: its chips take the draft's swatches (sc-references-draft-pick)
    const draft = draftOf(workspace), system = draft ? draftWorkspace(workspace, draft).system : workspace.system
    const thumb = kind === 'token' && system.tokens[id]?.type === 'color' ? css(system, id) : undefined
    setAttached(items => { const next = addWhatFits(items, [{ key, name: name || id, ...(thumb ? { thumb } : {}) }]); setCapped(next.refused); return next.items })
    setFocus(f => f + 1)
  }, [workspace, conversation])
  // A picture into the composer, as a dropped screenshot (D101): a screen from a component page's "Ask Declar about this"
  const onPicture = useCallback(async (file: File) => {
    const item = await readImage(file)
    setAttached(items => { const next = addWhatFits(items, [item]); setCapped(next.refused); return next.items })
    setFocus(f => f + 1)
  }, [])
  // Start from references: open the repo, then Declar drafts from the references in a new conversation (D045)
  const draftFrom = async (repo: Repo, references: Reference[]) => {
    const opened = await api.open(repo.path)
    await loadProjects()
    seen.set(opened.repo.id, opened)
    // A draft that fails ends as the first run's does: what failed, "Nothing changed." and Try again (sc-references-failed)
    setOverlay(''); setStart({ repo: opened.repo.id, references }); setFirstDraft({ repo: opened.repo.id, references })
    go({ page: 'project', id: opened.repo.id, area: 'overview' })
  }
  // Until the run starts, the conversation already shows the turn as it will be (your message, Declar working), never the
  // empty system's opener for a few frames before it (16 Dec 15:14: the conversation jumped as the project opened)
  const startRun = useMemo(() => start && { text: start.brief ?? startText(start.references || []), live: '', steps: [], log: [], drafted: [] as string[], started: Date.now(),
    ...(start.references ? { references: start.references } : {}), ...(start.items ? { items: start.items } : {}) }, [start])
  useEffect(() => {
    if (!start || !workspace || workspace.repo.id !== start.repo || !conversation.loaded) return
    setStart(undefined)
    void (start.brief ? conversation.send(start.brief, [], undefined, undefined, true, undefined, undefined, undefined, undefined, true) : conversation.send(startText(start.references || []), [], start.references, undefined, undefined, undefined, undefined, start.items))
  }, [start, workspace, conversation])
  // What was asked about an import's result in the first run, sent once its project is open
  const [firstAsk, setFirstAsk] = useState<{ repo: string; text: string }>()
  useEffect(() => {
    if (!firstAsk || !workspace || workspace.repo.id !== firstAsk.repo || !conversation.loaded) return
    setFirstAsk(undefined)
    void conversation.send(firstAsk.text, [])
  }, [firstAsk, workspace, conversation])
  // The run that drafted has ended but the project hasn't read its change yet: the stage stays until it has, so the empty
  // Overview never paints for a frame between the stage and the draft (QA 16 Dec 14:08)
  const settling = (ws: Workspace) => !conversation.busy && !!conversation.last?.drafted?.length && conversation.last.thread === conversation.thread?.id
    && (conversation.thread?.kind === 'references' || conversation.thread?.kind === 'described' || described === ws.repo.id) && !ws.proposals.some(p => conversation.last!.drafted!.includes(p.id))
  // The described draft's stage lasts its one run
  // A first-run draft that ends without a change (build questions 15 Dec 20:45; sc-first-run-typed-question, -refs-failed): the
  // stage closes, the empty Overview stays, and the conversation is where you are: Declar's question with the composer focused
  // ("Answer Declar"), or what failed, "Nothing changed.", and Try again. On a phone the Conversation tab opens on it.
  const [firstDraft, setFirstDraft] = useState<NonNullable<typeof start>>()
  const [ending, setEnding] = useState<'question' | 'failed'>()
  // Declar asked back with choices (sc-change-question): the composer takes a typed answer too
  const lastTurn = conversation.thread?.messages.at(-1)
  const asksBack = !conversation.busy && lastTurn?.role === 'assistant' && (!!lastTurn.next?.some(step => step.action.startsWith('ask:')) || !!lastTurn.proposals?.some(id => { const item = workspace?.proposals.find(item => item.id === id); return partAsks(item) || partRuns(item) }))
  // Your first message with no agent picked (sc-blank-overview-agent-ask): it shows as yours, Declar asks which agent, and the
  // one you pick runs it (the blank turn's ways go once you have written, D108)
  const [agentAsk, setAgentAsk] = useState<{ repo: string; text: string; chips: string[]; images: NonNullable<Attached['image']>[] }>()
  const answerAgent = (id: Provider) => {
    if (!agentAsk) return
    const { text, chips, images } = agentAsk
    setAgentAsk(undefined); setProvider(id); void conversation.send(text, chips, undefined, id, undefined, images)
  }
  const [figmaFailed, setFigmaFailed] = useState<{ repo: string; path: string; brought: Extract<Brought, { files: unknown }>; error: string }>()
  const retryFigma = async () => {
    if (!figmaFailed) return
    const { path, brought } = figmaFailed
    try {
      const started = await files.start({ path } as Repo, brought.files, brought.read, brought.items)
      setFigmaFailed(undefined); go({ page: 'project', id: started.repo.id, area: 'changes' })
    } catch (e) { setFigmaFailed({ ...figmaFailed, error: (e as Error).message }) }
  }
  const describing = useRef(false)
  useEffect(() => {
    if (!firstDraft) return
    if (conversation.busy) { describing.current = true; setEnding(undefined); return }
    if (!describing.current) return
    describing.current = false; setDescribed(undefined)
    const said = conversation.thread?.messages.at(-1)
    const end = conversation.last?.error || conversation.last?.stopped || said?.error ? 'failed' : said?.role === 'assistant' && !said.proposals?.length ? 'question' : undefined
    setEnding(end)
    if (end) { setPhoneTab('conv'); if (end === 'question') setFocus(f => f + 1) } else setFirstDraft(undefined)
  }, [firstDraft, conversation.busy, conversation.last, conversation.thread])
  const failedLine = ending === 'failed' && firstDraft ? `I couldn’t draft from ${firstDraft.brief ? 'your description' : startText(firstDraft.references || []).replace(/^Start from /, '').replace(/\.$/, '')}: ${providerNames[conversation.engine]} stopped before it finished. Nothing changed.` : undefined
  // Declar's question carries no buttons: you answer it in your own words (sc-first-run-typed-question)
  const quiet = (state: typeof conversation) => state.thread ? { ...state, thread: { ...state.thread, messages: state.thread.messages.map((m, i, all) => i === all.length - 1 ? { ...m, next: undefined, question: undefined } : m) } } : state
  const tryAgain = () => { if (firstDraft) { setEnding(undefined); if (firstDraft.brief) setDescribed(firstDraft.repo); setStart({ ...firstDraft }) } }
  const applyDraft = async (id: string, say?: string) => {
    if (!workspace) return
    const origin = workspace.proposals.find(item => item.id === id)?.origin?.kind
    setWorkspace(await api.decision(workspace.repo.id, id, 'apply', say)); void loadProjects(); void conversation.reload(); refocus()
    if (origin === 'library') go({ page: 'project', id: workspace.repo.id, area: 'overview' })  // library-applied: version 1 on the Overview
  }
  // Import from Figma or a tokens file: after Declar's steps, the change it made opens, and its conversation
  useEffect(() => {
    const run = files.run
    if (!run || files.working || workspace?.repo.id !== run.repo) return
    files.finish(); void refresh(); void conversation.reload(run.thread.id)
    go({ page: 'project', id: run.repo, area: 'changes', view: 'all', entry: run.proposal.id })
  }, [files, workspace, refresh, conversation])
  // On a phone the change opens on the Page tab: Review from the conversation otherwise left it unseen behind Conversation
  // On a phone the change opens on the Page tab: Review from the conversation otherwise left it unseen behind Conversation
  // The project menu's Color (sc-project-color-menu): Default is the system's own color, as the sidebar square shows it; a
  // pick saves at once
  const colorFor = (id: string) => { const project = projects.find(p => p.id === id); return { mark: project?.mark, own: project?.colors[0] || 'var(--ink-4)',
    pick: (mark: MarkName | undefined) => void api.setMark(id, mark ?? null).then(() => loadProjects(), e => toast((e as Error).message)) } }
  const review = (id: string) => { go({ page: 'project', id: projectId, area: 'changes', view: 'all', entry: id }); if (compact) setPhoneTab('page') }
  const reject = async (id: string) => { if (!workspace) return; setWorkspace(await api.decision(workspace.repo.id, id, 'reject')) }
  // D132 (ah-reject-reason): Reject in the conversation turns the card Rejected, and the composer, focused, asks what was wrong
  // D133: every Reject, in the chat or on a page, asks "What was wrong? Optional" in the composer; a phone opens the Conversation tab on it (ah-page-reject-phone)
  // A Reject that leaves no system (an import, or the first change of a new project) asks nothing: there's no agent to tell yet
  const askWhy = (id: string, next?: Workspace) => { if (!next?.initialized) return; conversation.askReason(id); setPhoneTab('conv'); if (folded) setConvOpen(true); setFocus(f => f + 1) }
  const rejectInChat = async (id: string) => { if (!workspace) return; const next = await api.decision(workspace.repo.id, id, 'reject'); setWorkspace(next); askWhy(id, next) }
  // A component cleanup (D146): the answer goes as the person's message into the conversation its change is in, from the page or a
  // next step; and Undo right after Apply
  const parts: PartActions = { busy: conversation.busy,
    answer: (id, answer, label) => void answerPart(id, answer, label),
    undo: async id => { if (!workspace) return; setWorkspace(await changesApi.partUndo(workspace.repo.id, id)); void loadProjects(); void conversation.reload() } }
  const answerPart = async (id: string, answer: PartAnswer, label = partAnswers[answer]) => {
    if (!workspace || conversation.busy) return
    const repo = workspace.repo.id, change = workspace.proposals.find(item => item.id === id), from = change?.origin?.kind === 'color-roles' ? change.origin.thread : partOf(change)?.thread, talk = conversation.list.find(item => item.id === from)
    if (talk && talk.id !== conversation.thread?.id) conversation.show(talk)
    setPhoneTab('conv'); if (folded) setConvOpen(true)
    await conversation.send(label, [], undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { id, answer, ...(talk ? { thread: talk.id } : {}) })
    // Kept separate, or left as it was after its check: the change is gone, so its page gives way to Changes
    const next = await api.workspace(repo).catch(() => undefined), now = parse(location.hash)
    if (next && !next.proposals.some(item => item.id === id) && now.page === 'project' && now.id === repo && now.entry === id) { setWorkspace(next); go({ page: 'project', id: repo, area: 'changes' }) }
  }
  const undo = async (id: string) => { if (!workspace) return; setWorkspace(await changesApi.undo(workspace.repo.id, id)); void loadProjects() }

  canPublish.current = false
  if (loadError && !boot) return <Center><p>Couldn’t open Declar.</p><p className="dim">{loadError}</p><button className="d-btn" onClick={() => location.reload()}>Try again</button></Center>

  const accountMenu = overlay === 'account' && <AccountMenu github={github} close={close} onSettings={() => { close(); openSettings('Profile') }} onShortcuts={() => setOverlay('shortcuts')} inRail={route.page === 'project'} onConnect={() => void api.signIn('github').then(() => loadConnections())} />
  const global = <>
    {accountMenu}
    {overlay === 'search' && <Search close={close} projects={projects} workspace={workspace} threads={conversation.list} onEntry={isPublic ? showEntry : onEntry} />}
    {overlay === 'shortcuts' && <ShortcutsDialog close={close} />}
    {overlay === 'mac' && <MacDialog close={close} />}
    {overlay === 'new' && projectsRead && <NewProject close={close} initialWay={newWay} onWay={way => openNew(way)} />}
    {overlay === 'blank' && <StartBlank close={close} onBlank={async path => { const made = await api.createBlank(path); await loadProjects(); setOverlay(''); go({ page: 'project', id: made.repo.id, area: 'overview' }) }} />}
    {overlay === 'clone' && <CloneDialog close={close} onDone={path => void api.folder(path).then(found => openCode(found), () => openCode())} />}
    {overlay === 'code-import' && <CodeImportDialog initial={codeRepo} close={close} onImport={importCode} />}
    {overlay === 'duplicate' && duplicating && projectsRead && <DuplicateDialog entry={duplicating} initial={into} close={close}
      onDuplicated={(repo, proposal) => { close(); void loadProjects(); go({ page: 'project', id: repo.id, area: 'changes', view: 'all', entry: proposal.id }) }} />}
    {overlay === 'references' && projectsRead && <ReferencesDialog initial={into} seed={seed} close={() => { setSeed([]); close() }} onBack={() => setOverlay('new')} onDraft={draftFrom} />}
    {files.dialog && projectsRead && <ImportDialog state={files} onStarted={repo => { setOverlay(''); void loadProjects(); go({ page: 'project', id: repo.id, area: 'changes' }) }} />}
    {exporting && <Export workspace={exporting} close={() => setExporting(undefined)} />}
    {setting && <ProjectSettings workspace={setting} mark={projects.find(p => p.id === setting.repo.id)?.mark} close={() => setSetting(undefined)} saved={() => void loadProjects()}
      onAddMode={() => { const id = setting.repo.id; setSetting(undefined); go({ page: 'project', id, area: 'color' }); areaUi.setDialog('add-mode') }} />}
    {overlay === 'connect-app' && workspace && <ConnectApp workspace={workspace} thread={conversation.thread?.id} close={close} onExport={() => setOverlay('export')}
      onLinked={() => { setOverlay(''); void conversation.reload(); loadHome() }} onSaid={() => { void conversation.reload(); loadHome() }}
      onMoved={project => { setOverlay(''); void loadProjects(); go({ page: 'project', id: project, area: 'overview' }) }}
      onChange={(project, proposal) => { setOverlay(''); void loadProjects(); go({ page: 'project', id: project, area: 'changes', view: 'all', entry: proposal }) }} />}
    {deleting && <DeleteProject project={deleting === 'all' ? undefined : deleting} count={deleting === 'all' ? trash?.length : undefined} close={() => setDeleting(undefined)} onDelete={() => void deleteNow()} />}
    {overlay === 'project-context' && context && <ProjectMenu at={context.at} color={colorFor(context.id)}
      close={() => { setOverlay(o => o === 'project-context' ? '' : o); if (document.activeElement === document.body || !document.activeElement) context.row.focus() }}
      onOpen={() => go({ page: 'project', id: context.id, area: 'overview' })}
      onRename={() => isPublic ? openMac() : context.card ? setRenaming(context.id) : setSideRenaming(context.id)}
      onSettings={() => void api.workspace(context.id).then(setSetting, e => toast((e as Error).message))}
      onReveal={() => void api.reveal(context.id)}
      onExport={() => void api.workspace(context.id).then(setExporting, e => toast((e as Error).message))}
      onRemove={() => void remove(context.id, context.name)} />}
  </>
  // Each way in opens its own first step (D043), which chooses its folder (#209, #210, 13 Dec): code and Check at the Import
  // from code dialog, GitHub at Clone from GitHub, Figma at its import dialog, the Library at its page, references at their dialog.
  const openNew = (way?: Way) => {
    if (way === 'code') return openCode()
    // Start from GitHub (clone-github): clone a repo of yours, then Import from code opens on it
    if (way === 'github') { setOverlay('clone'); return }
    if (way === 'figma') { setOverlay(''); files.open(); return }
    if (way === 'library') { setInto(undefined); setOverlay(''); go({ page: 'library' }); return }
    if (way === 'references') { setInto(undefined); setOverlay('references'); return }
    if (way === 'blank') { setOverlay('blank'); return }
    setNewWay(way); setOverlay('new')
  }

  const sideFor = (on: 'home' | 'projects' | 'library' | 'search' | '', current?: string) =>
    <Sidebar onTheme={isPublic && compact ? flipTheme : undefined} on={on} projects={projects} current={current} account={account} accountOpen={overlay === 'account'}
      context={overlay === 'project-context' && !context?.card ? context?.id : undefined}
      renaming={sideRenaming} onRenamed={(project, name) => { setSideRenaming(undefined); if (name) void api.saveSettings(project.id, { name }).then(() => loadProjects(), e => toast((e as Error).message)) }}
      onContext={(project, at, row) => { setContext({ id: project.id, name: project.title, at: at!, row }); setOverlay('project-context') }}
      onAccount={() => setOverlay(o => o === 'account' ? '' : 'account')} onAddName={() => openSettings('Profile')} onSearch={() => { setSheet(false); setOverlay('search') }} />
  let screen: ReactNode
  // Nothing but the window until Boot says who this is: a first visit goes straight to Welcome, never past a flash of Home
  // (QA 15 Dec); a returning person waits one local fetch
  if (demoAway) screen = null
  else if (!isPublic && route.page !== 'welcome' && route.page !== 'first' && (!boot || !boot.onboarded)) screen = null
  else if (route.page === 'welcome') screen = <Welcome onStart={() => go({ page: 'first', step: 1 })} />
  // The first run waits for Boot: its questions are skipped by what the saved profile already answers
  else if (route.page === 'first') screen = !boot ? <div className="ob" /> : <FirstRun current={boot.current} noGit={isNoGitLine(boot.openError) ? boot.openError : undefined} onRecheck={loadConnections} connections={connections} provider={profile.provider} onProvider={setProvider} at={route.step}
    you={profile.name} onName={name => saveProfile({ ...profile, name })}
    go={(step, replace) => { const to = href({ page: 'first', step }); if (replace) history.replaceState(null, '', to); else location.hash = to; if (replace) dispatchEvent(new HashChangeEvent('hashchange')) }}
    noAgent={profile.noAgent} onSkipAgent={() => saveProfile({ ...profile, noAgent: true })} onEnd={endFirst}
    onFiles={found => files.open(found)} />
  else if (route.page === 'project') {
    const project = projects.find(p => p.id === route.id)
    const lib = workspace?.library ? library?.find(item => item.id === workspace.library) : undefined
    const color = lib?.strip[0] || squareOf(project)
    const rail = <Rail on={workspace?.library ? 'library' : 'projects'} account={account} onSearch={() => setOverlay('search')} onAccount={() => setOverlay(o => o === 'account' ? '' : 'account')} onConversation={() => setConvOpen(o => !o)} news={news} />
    if (!workspace || (pageHeld && !loadError)) {
      const held = loadError ? <><div className="d-pbar" /><CouldntOpen message={loadError} onRetry={() => location.reload()} /></> : <Loading id={route.id} area={route.area} view={route.view} bars={pageHeld} />
      // A phone opens in the phone shell from the first frame: no desktop layout flashes while the project loads
      screen = compact
        ? <PhoneShell tab={phoneTab} onTab={setPhoneTab} account={account} onAccount={() => setOverlay(o => o === 'account' ? '' : 'account')} sheet={sheet} onSheet={setSheet} side={sideFor('', route.id)}>{phoneTab === 'conv' ? <div className="fill" /> : <div className="ppane">{held}</div>}</PhoneShell>
        : <ProjectShell rail={rail} left={null}>{held}</ProjectShell>
    }
    else {
      // Blank: a system with nothing in it yet and nothing waiting (Start blank, D056), or a repo with no system file yet
      // (the first run's way skipped): both are sc-blank-overview, never a Declar Starter offer (build questions 15 Dec 13:50)
      const blank = !lib && (isBlank(workspace) || (!workspace.initialized && !workspace.proposals.some(p => p.status === 'pending')))
      // A way that edits the system writes the empty one first, in a repo that has none yet
      const ready = async () => workspace.initialized ? workspace : api.init(workspace.repo.id, 'blank', workspace.repo.name).then(next => { setWorkspace(next); return next })
      const importing = (imports.run?.status === 'starting' || imports.run?.status === 'capturing') && !imports.run.recapture && conversation.thread?.id === imports.run.thread
      const decide = (id: string) => async (decision: 'apply' | 'reject') => { const next = await api.decision(workspace.repo.id, id, decision); setWorkspace(next); void loadProjects(); refocus(); if (isPublic) { if (decision === 'apply') go({ page: 'project', id: workspace.repo.id, area: 'preview' }) } else await checker.start(false); // The conversation the change came from, with its Applied reply, stays on (or comes back to) the left, never an empty one
        // Read fresh: Apply can be pressed before this page has the import's run, and its cleanup then never started
        const [list, run] = await Promise.all([api.threads(workspace.repo.id), decision === 'apply' ? importApi.get(workspace.repo.id).then(r => r.run, () => imports.run) : imports.run])
        const from = list.find(item => item.messages.some(m => m.proposals?.includes(id))) ?? (run?.proposal === id ? list.find(item => item.id === run.thread) : undefined)
        const t = from ?? list.find(item => item.id === conversation.thread?.id); if (t) conversation.show(t)
        if (decision === 'reject') askWhy(id, next)
        // D124 (sc-clean-report): an import from code whose code writes its styles by hand: Declar's agent cleans it up next, in
        // the import's conversation, and its health report becomes the import's reply
        if (decision === 'apply' && from && run?.proposal === id && run.cleanup === 'due')
          void conversation.send('Clean up ' + workspace.repo.name + '’s colors: names for the ones its classes write by hand, as one change.', [], undefined, undefined, false, undefined, undefined, undefined, undefined, undefined, from.id) }
      const entry = route.area === 'changes' && route.entry ? workspace.proposals.find(p => p.id === route.entry) : undefined
      // A blank project's first message is a described look, as its turn invites (test round 7, Dana: it was refused)
      const describeSend: typeof conversation.send = (text, context, references, provider, _apart, images) => { setDescribed(workspace.repo.id); return conversation.send(text, context, references, provider, true, images, undefined, undefined, undefined, true) }
      // Check and Check again (16 Dec 12:34): sent as if "Check the system." were typed and sent. The message arrives in
      // the project's Check conversation, Declar's turn shows the paced steps, then the answer; the page updates alongside
      const askCheck = () => {
        if (isPublic) return openMac()
        go({ page: 'project', id: workspace.repo.id, area: 'overview', view: 'check' }); setPhoneTab('conv')
        if (conversation.busy) return
        const into = conversation.list.find(t => t.id === checker.run?.thread) ?? conversation.list.find(t => t.title === 'Check the system')
        void conversation.send('Check the system.', [], undefined, undefined, undefined, undefined, undefined, undefined, { into, work: async (update, signal) => {
          const done = await checker.start(true, false, label => update({ type: 'activity', text: 'Check: ' + label }), signal)
          // Stop: the turn reads "Stopped." as any stopped turn does, and the last results stay (coordinator 16 Dec 12:45)
          if (signal.aborted) return (await checkApi.stop(workspace.repo.id)).thread ?? undefined
          return done ? (await api.threads(workspace.repo.id)).find(t => t.id === done.thread) : undefined
        } })
      }
      // The pending change a turn drafted or revised, if it is still pending
      const revisedBy = (message?: { proposals?: string[] }) => message?.proposals?.map(id => workspace.proposals.find(item => item.id === id)).find(item => item?.status === 'pending')
      const nextStep = (action: string, message?: { proposals?: string[]; next?: TurnNext[] }) => {
        const part = partStep(action)
        if (action === 'mac') return openMac()
        if (action === 'duplicate' && lib) { setDuplicating(lib); setOverlay('duplicate') }
        // A blank system's first turn (D056): describe it, start from references, or connect the app that will use it
        else if (action === 'describe') setFocus(f => f + 1)
        else if (action === 'references') { setInto(workspace.repo); setOverlay('references') }
        else if (action === 'connect-app') void ready().then(() => setOverlay('connect-app'))
        // A new conversation's next steps (D086): review a pending change, fix a finding, or run Check
        // A cleanup that names more than colors asks to check it in the app first, in the conversation (sc-clean-change-run)
        else if (action.startsWith('review:')) { const id = action.slice(7), item = workspace.proposals.find(p => p.id === id); review(id); if (valuesAsk(item) && !valuesOf(item)!.asked) void answerPart(id, 'review') }
        else if (part) void answerPart(part.id, part.answer, message?.next?.find(step => step.action === action)?.label)
        // Review Overview, Dark (sc-review-changed): the screen that changed, on Screens
        // Try again on a redo that couldn't run (sc-review-rejected): the same note, sent again
        else if (action.startsWith('redo:')) { const note = imports.review?.notes[action.slice(5)]?.note; if (note) redo(action.slice(5), note) }
        else if (action.startsWith('screen:')) go({ page: 'project', id: workspace.repo.id, area: 'screens', view: action.slice(7) })
        // A finding that asks first (build questions, "Demo Check, contrast fix"): its options carry the answer
        else if (action.startsWith('finding-choice:')) { const [choice, ...rest] = action.slice(15).split(':'); const f = checker.run?.findings.find(item => item.id === rest.join(':')); if (f) void checker.fix(f.id, choice).then(change => review(change.id), e => toast((e as Error).message)) }
        else if (action.startsWith('finding-ask:')) { const f = checker.run?.findings.find(item => item.id === action.slice(12)); if (f) { setPhoneTab('conv'); void conversation.send(readableAsk(f), ['token:' + f.token], undefined, undefined, true) } }
        else if (action.startsWith('finding:')) { const f = checker.run?.findings.find(item => item.id === action.slice(8)); if (f) void checker.fix(f.id).then(change => review(change.id), e => toast((e as Error).message)) }
        // D100: See findings opens the Check that ran after the import, it doesn't run another
        // Capture screens (design answer 13 Dec 23:17): the import's screens, later, with the same steps; it asks first
        else if (action === 'capture') capturePage()
        else if (action === 'keep-sizes') void checker.keep().catch(e => toast((e as Error).message))
        else if (action === 'fix-all') void checker.fixAll().then(change => { if (change) review(change.id) }, e => toast((e as Error).message))
        else if (action === 'findings') go({ page: 'project', id: workspace.repo.id, area: 'overview', view: 'check' })
        else if (action === 'check') askCheck()
        else if (action === 'outside-agents') go({ page: 'settings', tab: 'outside-agents' })
        // Add tokens on a blank system: Color › Tokens with Add token open (sc-add-token), since there are no rows yet
        else if (action === 'add-token:color') void ready().then(() => { go({ page: 'project', id: workspace.repo.id, area: 'color', view: 'tokens' }); areaUi.setDialog('add-token:color') })
        // sc-review-big: the app's styles changed since the last capture, so the system may be behind its code (D091: merges)
        else if (action === 'import-code') openCode(workspace.repo)
        else if (action.startsWith('open:')) go({ page: 'project', id: workspace.repo.id, area: action.slice(5) as Area })
        // Apply and Undo revision act on the change this turn revised (journey sims round 4, Maya: they did nothing outside a
        // references draft); a references draft's own turn still finds it through draftOf
        else if (action === 'apply') { const draft = revisedBy(message) ?? draftOf(workspace); if (draft) void applyDraft(draft.id, 'Apply') }
        // D066: the draft goes back to before the last follow-up; still one change
        else if (action === 'undo-revision') { const draft = revisedBy(message) ?? draftOf(workspace); if (draft) void changesApi.undoRevision(workspace.repo.id, draft.id).then(setWorkspace).then(() => conversation.reload(), e => toast((e as Error).message)) }
        // Check's Try again: re-runs only the areas that couldn't be checked, and Declar answers in the same conversation
        else if (action === 'check-retry') void checker.start(false, true).then(() => conversation.reload())
        else if (action.startsWith('ask:')) void conversation.send(action.slice(4), [])
        // Check again (sc-clean-fix) and Try again (sc-clean-packages): the person changed something outside, so the ask is sent again
        else if (action.startsWith('again:')) void conversation.send(action.slice(6), [])
        else if (action.startsWith('url:')) open(action.slice(4), '_blank', 'noopener')
        // D097: a JavaScript tokens package that wasn't installed when screens were skipped
        else if (action === 'install-js') void importApi.answer(workspace.repo.id, { choice: 'install' }).then(() => conversation.reload(), e => toast((e as Error).message))
        else if (action === 'publish') setOverlay('publish')
        else if (action.startsWith('ready:')) void changesApi.ready(workspace.repo.id, Number(action.slice(6))).then(() => conversation.reload())
        else if (action === 'update-main') void changesApi.updateMain(workspace.repo.id, conversation.thread?.id).then(r => { void refresh(); void conversation.reload(r.thread) }, e => toast((e as Error).message))
      }
      const fromFile = (id: string) => workspace.proposals.find(item => item.id === id)?.origin?.kind === 'figma'
      const answerQuestion = (id: string, value: string) => void (fromFile(id) ? fileImportApi.answer(workspace.repo.id, id, value === 'keep' || value === 'leave' ? 'hidden' : 'modes', value) : api.answerLibrary(workspace.repo.id, id, value as 'all' | 'default')).then(() => { void refresh(); void conversation.reload() }, e => toast((e as Error).message))
      // With the conversation folded away, the change's open question shows on its page, above Apply (D055)
      const inline = (id: string) => { const open = folded ? conversation.list.flatMap(t => t.messages).find(m => m.question?.proposal === id && !m.question.answer)?.question : undefined; return open && <QuestionCard workspace={workspace} question={open} onAnswer={answerQuestion} /> }
      // A new conversation is never blank (D086): Declar's line and up to three next steps, for a system that has something in it
      const first = isPublic ? (lib ? libraryOpening(lib) : opening) : blank ? blankTurn(workspace.system.name || workspace.repo.name, homeInfo?.standalone === false, homeInfo?.unread, workspace.initialized ? undefined : homeInfo?.styles) : workspace.initialized && !blank && !lib ? opener({
        name: workspace.system.name || workspace.repo.name, version: version(workspace),
        pending: workspace.proposals.filter(item => item.status === 'pending').map(item => ({ id: item.id, title: item.title })),
        findings: (checker.run?.findings ?? []).filter(f => f.action && !checker.pendingFix(f)).map(f => ({ id: f.id, label: chipOf(f) })),
        noApp: !!homeInfo?.standalone && !homeInfo.apps.length
      }) : undefined
      const extras = turnExtras({ workspace, publish: true, onAnswer: answerQuestion, onNext: nextStep })
      const fileRun = files.run?.repo === workspace.repo.id ? files.run : undefined
      const left = <>
        <Conversation name={workspace.system.name || workspace.repo.name} color={color} menuOpen={overlay === 'project-menu'} onMenu={() => setOverlay(o => o === 'project-menu' ? '' : 'project-menu')}
          historyOpen={overlay === 'history'} onHistory={() => setOverlay(o => o === 'history' ? '' : 'history')} onNew={() => { conversation.fresh(); setFocus(f => f + 1) }}>
          {fileRun ? <ImportRunThread run={fileRun} /> : imports.run && conversation.thread?.id === imports.run.thread ? <ImportThread state={imports} workspace={workspace} agent={conversation.thread.provider} shown={entry?.id} onReview={review} onReject={id => void reject(id)}
            tail={(rest => rest.length || conversation.run?.own ? <Thread state={{ ...conversation, thread: { ...conversation.thread!, messages: rest }, run: conversation.run?.own ? conversation.run : undefined, last: conversation.last?.own ? conversation.last : undefined }} workspace={workspace} onReview={review} onReject={id => void rejectInChat(id)} extra={extras} parts={parts} onToken={onEntry} /> : null)(afterImport(conversation.thread.messages, imports.run.proposal))} />
          : imports.run?.recapture && conversation.thread?.id === imports.run.recapture.thread ? <><Thread state={conversation} workspace={workspace} shown={entry?.id} opener={first} onReview={review} onReject={id => void rejectInChat(id)} onUndo={id => void undo(id)} extra={extras} parts={parts} system={(d => d ? draftWorkspace(workspace, d).system : undefined)(draftOf(workspace))} onToken={onEntry} />
            <ImportThread state={imports} workspace={workspace} agent={conversation.thread.provider} onReview={review} onReject={id => void reject(id)} again /></>
          : figmaFailed?.repo === workspace.repo.id && !conversation.busy && !conversation.thread?.messages.length ? <Thread state={{ ...conversation, run: undefined, last: undefined, thread: { id: 'figma-failed', title: '', provider: conversation.engine, created: '', messages: [{ role: 'user', text: '', items: figmaFailed.brought.items }, { role: 'assistant', text: '', error: true, proposals: [], sources: [] }] } as unknown as typeof conversation.thread }}
            failed={{ line: `I couldn’t read ${figmaFailed.brought.read.name || figmaFailed.brought.items[0]?.name}: ${figmaFailed.error.replace(/\.$/, '')}. Nothing changed.`, retry: () => void retryFigma() }} workspace={workspace} onReview={review} onReject={id => void reject(id)} />
          : agentAsk?.repo === workspace.repo.id ? <>
            <Thread state={conversation} workspace={workspace} opener={first && { ...first, next: undefined }} onReview={review} onReject={id => void rejectInChat(id)} />
            <div className="d-you">{agentAsk.text}</div>
            <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div><div className="d-ans"><p>Which agent should I use for this? I run the one you pick on your own plan.</p></div>
              <div className="d-next">{providers.filter(id => connections?.[id]?.state === 'ready').map((id, i) => <button key={id} className={'d-btn ' + (i ? 'on-window' : 'primary')} onClick={() => answerAgent(id)}><AgentMark name={providerNames[id]} size={14} />{providerNames[id]}</button>)}</div></div>
          </>
          : <Thread state={startRun && start?.repo === workspace.repo.id ? { ...conversation, thread: undefined, last: undefined, busy: true, run: startRun } : ending === 'question' ? quiet(conversation) : conversation} failed={failedLine ? { line: failedLine, retry: tryAgain } : undefined} workspace={workspace} shown={entry?.id} opener={startRun && start?.repo === workspace.repo.id ? undefined : first} onReview={review} onReject={id => void rejectInChat(id)} onUndo={id => void undo(id)} extra={extras} parts={parts} system={(d => d ? draftWorkspace(workspace, d).system : undefined)(draftOf(workspace))} onToken={onEntry} />}
        </Conversation>
        {!(isPublic && compact) && <Composer key={workspace.repo.id} box={workspace.repo.id} noAgent={profile.noAgent && !isPublic} onAgent={setProvider} onAgentAsk={isPublic ? undefined : (text, chips, images) => { setAgentAsk({ repo: workspace.repo.id, text, chips, images }); setPhoneTab('conv') }} state={blank && !workspace.initialized && !conversation.thread ? { ...conversation, send: describeSend } : importing ? { ...conversation, busy: true, stop: () => void imports.stop() } : fileRun ? { ...conversation, busy: true, stop: () => { files.finish(); void reject(fileRun.proposal.id) } } : isPublic ? { ...conversation, send: conversation.send } : conversation} onFiles={found => files.open(found, workspace.repo)} connections={isPublic ? undefined : connections} placeholder={lib ? 'Ask about ' + lib.name : conversation.reasonFor ? 'What was wrong? Optional' : ending === 'question' ? 'Answer Declar' : asksBack && !isPublic ? 'Or type your answer' : ending === 'failed' || figmaFailed?.repo === workspace.repo.id ? 'Ask a follow-up' : blank ? 'Describe the look you want' : conversation.thread?.messages.length ? 'Ask a follow-up' : 'Ask, or describe a change'} attached={attached} setAttached={setAttached} focusKey={focus}
          onMention={() => setOverlay('search')} capped={capped} onCapped={setCapped} />}
      </>
      // An app's Preview is its Screens (sc-area-menu-app): an old link to Preview opens Screens
      const area = route.area === 'preview' && workspace.app ? 'screens' : route.area
      const n = counts(workspace)
      const draft = draftOf(workspace)
      // An area of the draft, before Apply (sc-references-draft-color): Apply draft sits where Publish does
      const draftArea = !!draft && isAreaPage(area)
      // Nothing to publish while the app's styles are still only in its code (sc-import-rejected)
      const unimported = blank && !workspace.initialized ? homeInfo?.styles : undefined
      const publish = draftArea ? <button className="d-btn primary" onClick={() => void applyDraft(draft.id, 'Apply')}>Apply draft</button> : lib ? <button className="d-btn primary" onClick={() => { setDuplicating(lib); setOverlay('duplicate') }}><Icon name="copy" size={14} />Duplicate</button>
        : workspace.initialized ? <button className="d-btn primary" disabled={allMerged(workspace)} onClick={() => setOverlay('publish')}>Publish</button> : null
      canPublish.current = !draftArea && !lib && workspace.initialized && !allMerged(workspace)
      const bar = <AreaBar id={workspace.repo.id} area={area} view={route.view} open={overlay === 'area'} onArea={() => setOverlay(o => o === 'area' ? '' : 'area')} right={compact ? null : publish} />
      // On a phone every applied change's bar holds Publish (sc-phone-change-applied): the page's own bar has none there
      const onPublish = entry && workspace.initialized && !isPublic && !allMerged(workspace) && entry.published?.state !== 'merged' ? () => setOverlay('publish') : undefined
      let page: ReactNode
      // The findings count follows the page (build questions 16 Dec 22:40): an area page counts only its own findings, contrast
      // with Color, and reads No findings when the area is clean, Other included (design, 16 Dec 22:42); every other page keeps
      // the whole system's count
      const ownFindings = (checker.run?.findings ?? []).filter(f => areaOfFinding(f) === area)
      const areaChecks = !checker.run ? undefined : countLabel(ownFindings.length, area === 'color' ? checker.run.typed : undefined)
      // Your words drafted it until the draft is read, also once the run is over (settling)
      const fromWords = described === workspace.repo.id || conversation.thread?.kind === 'described'
      // A draft about to start here (the first run's or the References dialog's) shows its stage from the first frame, not the
      // empty Overview until the conversation has loaded and sent (QA 16 Dec 14:08: a flash before "Reading your references")
      const starting = start?.repo === workspace.repo.id || settling(workspace)
      const refsRun = starting || conversation.busy && (conversation.run?.references || conversation.thread?.kind === 'references' || fromWords)
      if (fileRun) page = <>{bar}<div className="body"><ImportWorking run={fileRun} /></div></>
      else if (area === 'overview' && route.view === 'check') page = <>{bar}<CheckPage key={checkArea ?? 'All'} initialArea={checkArea} workspace={workspace} state={checker} onCheck={askCheck} agentBusy={conversation.busy} onReview={review} onAsk={(text, context) => { setPhoneTab('conv'); void conversation.send(text, context, undefined, undefined, true) }} /></>
      else if (area === 'preview') page = <>{bar}<PreviewPage system={workspace.system} compact={compact} id={workspace.repo.id} said={isPublic && !lib ? previewLine(workspace.proposals) : undefined} /></>
      else if (area === 'screens') page = <>{bar}{route.view ? <ScreenPage workspace={workspace} state={imports} id={route.view} checks={checker.label} onRedo={redo} redoing={redoing === route.view}
        onFix={async ids => { let last = ''; for (const id of ids) last = (await checker.fix(id)).id; if (last) review(last) }} /> : <ScreensPage workspace={workspace} state={imports} checks={checker.label} onImport={() => openCode(workspace.repo)}
          onAnswer={folded && !convOpen ? () => { if (imports.run) conversation.open(imports.run.recapture?.thread ?? imports.run.thread); captureOpened.current = true; setConvOpen(true); setPhoneTab('conv') } : undefined}
          onAgain={behind => { setOverlay(o => o === 'code-import' ? '' : o); // The import's own conversation stays as it was: with it open, Capture again opens its own
            // Capture from "Your app changed" says so in the conversation open, the import's own too (sc-review-changed)
            if (!imports.run) return captureScreens()
            const open = conversation.thread?.id
            return imports.again(open && (behind || open !== imports.run?.thread) ? open : undefined, behind) }} />}</>
      else if (entry && entry.id === imports.run?.proposal) page = <>{bar}<ImportProposal workspace={workspace} state={imports} proposal={entry} onDecide={decide(entry.id)} onPublish={onPublish} onUndo={() => undo(entry.id)}
        onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }} /><FloatBar checks={checker.label} /></>
      else if (entry?.origin?.kind === 'agent' || (entry?.origin?.kind === 'color-roles' && !!entry.origin.calls)) page = <>{bar}<AgentDraft onUndo={() => undo(entry.id)} using={providerNames[profile.provider]} workspace={workspace} proposal={entry} onPublish={onPublish} onDecide={decide(entry.id)} checks={checker.label} onRedraft={() => void conversation.send('Redraft “' + entry.title + '” on the current system.', [])} /></>
      else if (entry && isCodeChange(entry) && entry.origin?.kind !== 'part' && entry.origin?.kind !== 'check' && entry.origin?.kind !== 'color-roles') page = <>{bar}<CodeChange key={entry.id} workspace={workspace} proposal={entry} onPublish={onPublish} finding={checker.run?.fixes[entry.id]} onDecide={decide(entry.id)} onUndo={() => undo(entry.id)} onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }} checks={checker.label} /></>
      else if (area === 'overview' && lib) page = <>{bar}<PageHead title={workspace.system.name} line={libraryLine(lib)}
        acts={compact ? undefined : <a className="d-btn quiet" href={lib.source} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Source</a>} />
        <div className="body"><Overview workspace={workspace} onReview={review} grid shown={(['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity'] as Area[]).filter(a => n[a])} /></div></>
      else if (area === 'overview' && refsRun) page = <>{bar}<div className="body">{fromWords ? <ReferencesWorking described references={[]} drafting line={(conversation.run ?? conversation.last)?.steps.at(-1)?.text || 'Drafting the system'} />
        : <ReferencesWorking references={conversation.run?.references || conversation.thread?.references || start?.references || []} facts={conversation.thread?.facts} drafting={!!(conversation.run ?? conversation.last)?.steps.some(step => /Drafting/.test(step.text))}
        line={(conversation.run ?? conversation.last)?.steps.some(step => /Drafting/.test(step.text)) ? 'Drafting the system' : 'Reading your references'} />}</div></>
      // The draft opens as its change page too (D045, sc-references-draft): it was blank there (walkthrough B1, finding 5)
      else if (draft && (area === 'overview' || (area === 'changes' && entry?.id === draft.id))) page = <>{bar}<PageHead title={workspace.system.name || workspace.repo.name} line={draftLine(workspace)}
        acts={<button className={cx('d-ib', overlay === 'project-menu-page' && 'on')} title="Project menu" aria-label="Project menu" aria-haspopup="menu" aria-expanded={overlay === 'project-menu-page'} onClick={() => setOverlay(o => o === 'project-menu-page' ? '' : 'project-menu-page')}><Icon name="dots-three" /></button>} />
        <div className="body"><DraftOverview workspace={workspace} proposal={draft} applying={false} onApply={() => void applyDraft(draft.id, 'Apply')} onReject={() => void rejectInChat(draft.id)} /></div><FloatBar /></>
      else if (entry?.origin?.kind === 'figma') page = <>{bar}<FileImportProposal onUndo={() => undo(entry.id)} workspace={workspace} proposal={entry} onPublish={onPublish} onApply={() => void applyDraft(entry.id)} onReject={() => void rejectInChat(entry.id)} question={inline(entry.id)} onChanged={setWorkspace}
        onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }} /></>
      else if (area === 'changes' && entry && (isPlainChange(entry) || ((entry.origin?.kind === 'references' || entry.origin?.kind === 'described') && entry.id !== draftOf(workspace)?.id))) page = <>{bar}<PartOrChange agent={providerNames[profile.provider]} parts={parts} you={profile.name} workspace={workspace} proposal={entry} onPicked={setWorkspace} fromCheck={!!checker.run?.fixes[entry.id] || entry.author === 'Declar' && !!checker.run?.findings.some(f => f.kind === 'contrast' && !!f.token && entry.changes.some(c => c.kind === 'token' && c.id === f.token))} onDecide={decide(entry.id)} onUndo={() => undo(entry.id)} checks={checker.label}
        onPublish={onPublish}
        onReady={async number => { await changesApi.ready(workspace.repo.id, number); await refresh(); void conversation.reload() }}
        onRedraft={() => void conversation.send('Redraft “' + entry.title + '” on the current system.', [])} onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }} /></>
      else if (area === 'changes' && !route.entry) page = <>{bar}<ChangesPage workspace={workspace} checks={checker.label} /></>
      else if (area === 'changes' && entry?.origin?.kind === 'move-in') page = <>{bar}<MoveInChange onUndo={() => undo(entry.id)} workspace={workspace} proposal={entry} onPublish={onPublish} onDecide={decide(entry.id)} onChanged={setWorkspace}
        onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }}
        agentReady={connections?.[profile.provider as keyof typeof connections]?.state === 'ready'} /></>
      else if (area === 'changes' && entry?.origin?.kind === 'library') page = <>{bar}<LibraryProposal onUndo={() => undo(entry.id)} workspace={workspace} proposal={entry} onPublish={onPublish} onApply={() => void applyDraft(entry.id)}
        onRevert={async () => { await changesApi.revert(workspace.repo.id, entry.id); await refresh(); void conversation.reload(); go({ page: 'project', id: projectId, area: 'changes' }) }} onReject={() => void rejectInChat(entry.id)} question={inline(entry.id)}
        onKeep={(token, keep) => void api.keepLibraryToken(workspace.repo.id, entry.id, token, keep).then(() => refresh())} /></>
      // A blank system (sc-blank-overview, D056 as redone on #172-#175): Primer's Blankslate, the system's own parts drawn
      // empty, the name and one line, no buttons. Every way to start sits in the conversation only.
      else if (area === 'overview' && blank) page = <>{bar}
        <div className="body"><EngineBanner provider={profile.provider} connections={isPublic ? undefined : connections} onSwitch={setProvider} onSignIn={tool => void signIn(tool).then(loadConnections)} /></div>
        <div className="bs"><div className="bs-v" aria-hidden="true"><i className="sw" /><i>Aa</i><i className="co" /></div>
          <h2>{(workspace.system.name || workspace.repo.name) + (unimported ? ' has no system yet' : ' is empty')}</h2><p>{unimported ? 'Its styles are still in ' + unimported.file + '. Import them, or describe the look in the conversation.' : homeInfo?.unread ? 'Declar can’t read its styles yet. ' + describeLook : describeLook}</p></div>
        {!unimported && <FloatBar checks="No findings" />}</>
      else if (area === 'overview') page = <>{bar}<PageHead title={workspace.system.name || workspace.repo.name} rename={isPublic || !workspace.initialized ? undefined : name => api.saveSettings(workspace.repo.id, { name }).then(() => { void refresh(); void loadProjects() }, e => toast((e as Error).message))} line={homeLine(homeInfo, version(workspace)) ?? factsLine(workspace, isPublic)}
        acts={<><button className="d-btn quiet" disabled={!workspace.initialized || conversation.busy} title={conversation.busy ? busyNote : undefined} onClick={askCheck}><Icon name="list-checks" size={14} />Check</button><button className={cx('d-ib', overlay === 'project-menu-page' && 'on')} title="Project menu" aria-label="Project menu" aria-haspopup="menu" aria-expanded={overlay === 'project-menu-page'} onClick={() => setOverlay(o => o === 'project-menu-page' ? '' : 'project-menu-page')}><Icon name="dots-three" /></button></>} />
        <div className={cx('body', arrive && 'arrive')} onAnimationEnd={e => { if (e.target === e.currentTarget) setArrive(false) }}><EngineBanner provider={profile.provider} connections={isPublic ? undefined : connections} onSwitch={setProvider} onSignIn={tool => void signIn(tool).then(loadConnections)} /><AgentAtWork watch={watch} onDisconnect={agent => void disconnect(workspace.repo.id, agent)} />{<Overview workspace={workspace} onReview={review} onMake={isPublic ? undefined : () => { setPhoneTab('conv'); void conversation.send('Make tokens from them.', ['part:Color'], undefined, undefined, true) }} screens={screensCard(workspace.repo.id, imports)} findings={shownFindings(checker).length ? <FindingRows state={checker} onReview={review} /> : undefined}
            flagged={checker.run?.findings.reduce<Partial<Record<Area, number>>>((all, f) => { const a = areaOfFinding(f); return a ? { ...all, [a]: (all[a] || 0) + 1 } : all }, {})} />}</div>
        <FloatBar checks={checker.label} /></>
      else if (draft && draftArea) {
        const concept = draftWorkspace(workspace, draft)
        page = <DraftHead.Provider value={{ up: { text: 'The draft', to: href({ page: 'project', id: workspace.repo.id, area: 'overview' }) }, line: draftStatus(modesOf(concept.system), draft.revised?.at) }}>
          <AreaPage readOnly workspace={concept} route={route} bar={bar} compact={compact} ui={areaUi} onEntry={onEntry} onExport={() => setOverlay('export')} onReview={review} onRefresh={refresh} /></DraftHead.Provider>
      }
      else if (isAreaPage(area)) page = <AreaPage workspace={workspace} run={imports.run} route={route} bar={bar} compact={compact} ui={areaUi} onEntry={onEntry} onPicture={file => void onPicture(file)} onExport={() => setOverlay('export')} onReview={review} onRefresh={refresh}
        checks={areaChecks}
        check={checker} onAsk={(text, context) => { setPhoneTab('conv'); void conversation.send(text, context, undefined, undefined, true) }} />
      else page = <>{bar}<PageHead title={areas[area].title} line={areaLine(area, n)} /><div className="body" /><FloatBar checks={checker.label} /></>
      if (watch.problem) page = <><div className="d-pbar" /><CouldntOpen message={watch.problem} onRetry={() => { watch.retry(); void refresh() }} /></>
      // The findings count opens Check; from an area page, filtered to that area (build questions 16 Dec 17:05)
      const checkOf: Partial<Record<Area, string>> = { color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion' }
      // Color holds contrast: its count opens on Color, or on Contrast when only contrast fails; a filter Check has no tab for opens on All
      const openCheck = (only?: string) => { setCheckArea(only ?? (area === 'color' && ownFindings.length && !ownFindings.some(f => f.area === 'Color') ? 'Contrast' : checkOf[area])); go({ page: 'project', id: workspace.repo.id, area: 'overview', view: 'check' }) }
      // A Library system on a phone: Duplicate moves from the page bar to the bottom bar (sc-phone-library-system); its area pages keep none, as sc-phone-library-color and -contrast draw
      if (compact && lib && area === 'overview' && !watch.problem) page = <>{page}<ChangeBar label="Library actions">{publish}</ChangeBar></>
      page = <OpenCheck.Provider value={openCheck}><Notices repoId={workspace.repo.id} watch={watch} onReload={() => refresh()} />{page}</OpenCheck.Provider>
      const projectOver = <>
        {overlay === 'area' && <div style={{ position: 'absolute', left: 442, top: 44, zIndex: 5 }} className="area-pop"><AreaMenu id={workspace.repo.id} on={area} counts={n} close={close} app={!!workspace.app} /></div>}
        {/* One menu, two triggers, each with its own open state (13 Dec 21:21): only the one that opened it shows pressed */}
        {(overlay === 'project-menu' || overlay === 'project-menu-page') && <ProjectMenu color={lib ? undefined : colorFor(workspace.repo.id)} onDuplicate={lib ? () => { setDuplicating(lib); setOverlay('duplicate') } : undefined} close={close} onRename={() => setOverlay('rename')} onSettings={() => setOverlay('settings')} onReveal={() => void api.reveal(workspace.repo.id)} onExport={() => setOverlay('export')}
          onConnect={homeInfo?.standalone && !lib ? () => setOverlay('connect-app') : undefined}
          onRemove={() => void remove(workspace.repo.id, workspace.system.name || workspace.repo.name)} />}
        {(overlay === 'settings' || overlay === 'rename') && <ProjectSettings mark={projects.find(p => p.id === workspace.repo.id)?.mark} onDuplicate={lib ? () => { setDuplicating(lib); setOverlay('duplicate') } : undefined} workspace={workspace} close={close} saved={next => { setWorkspace(next); void loadProjects() }} focusName={overlay === 'rename'}
          onAddMode={() => { close(); areaUi.setDialog('add-mode') }} />}
        {overlay === 'export' && <Export workspace={workspace} close={close} />}
        {overlay === 'publish' && <PublishDialog workspace={workspace} thread={conversation.thread?.id} close={close} onRedraft={text => void conversation.send(text, [])} done={result => { close(); void refresh(); void conversation.reload(result.thread) }} />}
        {overlay === 'history' && <History threads={conversation.list} current={conversation.thread?.id} close={close} open={conversation.open} />}
        <AreaOver workspace={workspace} route={route} ui={areaUi} refresh={refresh} onReview={review} compact={compact} onAsk={entry => { onEntry(entry); setPhoneTab('conv') }}
          onSpot={(entry, picture) => { onEntry(entry); void onPicture(picture); if (compact) setPhoneTab('conv') }} />
        {global}
      </>
      // The demo's examples, where the conversation isn't beside the page: at the foot of the screens (D150)
      const tryIt = isPublic && !lib && <DemoTry items={nextFor(workspace.system)} busy={conversation.busy} onPick={nextStep} />
      // On a phone the demo's conversation shows once an example has run: before that it would be an empty page (D150)
      const shownTab = isPublic && compact && !conversation.thread && !conversation.busy ? undefined : phoneTab
      screen = compact
        ? <PhoneShell tab={shownTab} onTab={setPhoneTab} account={account} onAccount={() => setOverlay(o => o === 'account' ? '' : 'account')} sheet={sheet} onSheet={setSheet}
            side={sideFor('', project?.id)} over={projectOver}>{shownTab === 'conv' ? <div className="fill">{left}</div> : <div className="ppane">{page}</div>}
            {shownTab !== 'conv' && area === 'preview' && tryIt}</PhoneShell>
        : <div className={convOpen ? 'conv-open' : ''} style={{ display: 'contents' }} onClickCapture={e => { if (convOpen && (e.target as HTMLElement).closest('.shell > .left')) convClick.current = Date.now() }}><ProjectShell rail={rail} left={left} over={projectOver}>{page}{folded && !convOpen && area === 'preview' && tryIt}</ProjectShell></div>
    }
  } else {
    const on = route.page === 'home' ? 'home' : route.page === 'projects' || route.page === 'trash' ? 'projects' : route.page === 'library' ? 'library' : ''
    // On Settings its tabs take the sidebar's place (D064, Linear style): one menu on the left
    const side = route.page === 'settings' ? <SettingsSide tab={route.tab} onBack={backToApp} /> : sideFor(overlay === 'search' ? 'search' : on)
    // Guides, Settings and the Library have no New project button (sc-guides, sc-guide, sc-settings, sc-library)
    // On a phone the top bar carries the page's name and no New project (sc-phone-home, -projects, -library, -settings)
    const top = isPublic || compact || route.page === 'guides' || route.page === 'settings' || route.page === 'library' ? undefined : <NewProjectButton onClick={() => openNew()} />
    let body: ReactNode
    // Outside agents is the agents list itself (D082): each agent with Connect, What agents can do.
    // Outside agents is global (D106): each agent set up once for every project on this Mac, with or without a project yet
    const outside = <ConnectDialog projects={projects} initial="" close={() => undefined}
      onDrafted={(id, proposal) => { void refresh(); go({ page: 'project', id, area: 'changes', view: 'all', entry: proposal }) }} />
    if (route.page === 'settings') body = <SettingsPage tab={settingsSlugs[route.tab]} connections={connections} profile={profile} saveProfile={saveProfile} setTheme={setTheme} refresh={loadConnections} version={boot?.version ?? ''}
      onOpenChange={(project, proposal) => go({ page: 'project', id: project, area: 'changes', view: 'all', entry: proposal })}
      outside={outside} />
    else if (route.page === 'projects') body = <Projects projects={projects} trash={trash?.length} onNew={() => openNew()}
      context={overlay === 'project-context' && context?.card ? context.id : undefined}
      renaming={renaming} onRenamed={(project, name) => { setRenaming(undefined); if (name) void api.saveSettings(project.id, { name }).then(() => loadProjects(), e => toast((e as Error).message)) }}
      onContext={(project, at, row) => { if (overlay === 'project-context' && context?.id === project.id && !at) { setOverlay(''); return } setContext({ id: project.id, name: project.title, at, row, card: true }); setOverlay('project-context') }} />
    else if (route.page === 'trash') body = <Trash items={trash} compact={compact} onRestore={p => void restoreFromTrash(p)} onDelete={p => setDeleting(p)} onDeleteAll={() => setDeleting('all')} />
    else if (route.page === 'guides') body = <GuidesPage guide={route.guide} />
    else if (route.page === 'library') body = <LibraryPage items={library} onDuplicate={entry => { setDuplicating(entry); setOverlay('duplicate') }} />
    // Home is Home wherever Declar was started: a folder that isn't a Git repo is fine for looking around (15 Dec QA;
    // skipping the repo lands here, D068); only a project that can't be read says Couldn't open
    else body = <Home greet={greet ? profile.name.trim() || undefined : undefined} engine={engine} projects={projects} onWay={way => openNew(way)} onPrompt={(_, images) => { if (isPublic) { openMac(); return false } setSeed(images); openNew('references') }} onFiles={found => files.open(found)} />
    screen = compact
      ? <PhoneShell title={({ trash: 'Trash', home: 'Home', projects: 'Projects', library: 'Library', settings: 'Settings' } as Record<string, string>)[route.page]} account={account} onAccount={() => setOverlay(o => o === 'account' ? '' : 'account')} sheet={sheet} onSheet={setSheet} side={side} over={global}>
          <main className="apage">{top && <div className="d-top">{top}</div>}{body}</main></PhoneShell>
      : <AppShell side={side} top={top} over={global}>{body}</AppShell>
  }
  // Frame-scoped design styles (hub/frames.css): the screen and its open dialog opt in by frame id
  const frames = [route.page === 'welcome' && 'f-first-welcome', route.page === 'first' && 'f-first-launch f-first-run-done f-first-run-cases',
    route.page === 'project' && route.area === 'overview' && route.view === 'check' && checker.running && 'f-check-working',
    // Screens while the import waits (sc-adopt-permission, sc-adopt-wont-start) draw the same stage; frames.css carries it under figma-working
    route.page === 'project' && route.area === 'screens' && !route.view && (imports.run?.status === 'asking' || imports.run?.status === 'wont-start') && 'f-figma-working',
    // the same test as the page's stage, a draft about to start included, so the stage never paints a frame without its class
    route.page === 'project' && workspace && (start?.repo === workspace.repo.id || settling(workspace) || conversation.busy && (conversation.run?.references || conversation.thread?.kind === 'references' || described === workspace.repo.id)) && 'f-references-working',
    (overlay === 'settings' || overlay === 'rename' || !!setting) && 'f-properties', route.page === 'project' && route.area === 'changes' && 'f-spacing-change', overlay === 'export' && 'f-export', overlay === 'duplicate' && 'f-library-duplicate', (overlay === 'connect-app' || (route.page === 'settings' && route.tab === 'outside-agents')) && 'f-connect-agent', areaFrames(route, areaUi)].filter(Boolean).join(' ')
  return <div className={'d ' + frames + (isPublic ? ' demo-on' : '')}>
    <style>{themeCss}</style>
    {isPublic && !compact && <DemoBar onMac={openMac} onTheme={flipTheme} />}
    {screen}
    <Toasts />
  </div>
}

function areaLine(area: Area, n: ReturnType<typeof counts>) {
  const count = n[area as keyof typeof n] || 0
  if (area === 'changes') return count ? count + ' pending' : 'Nothing pending'
  if (area === 'components') return count + (count === 1 ? ' component' : ' components')
  if (area === 'guidelines') return count + (count === 1 ? ' guideline' : ' guidelines')
  if (area === 'screens') return ''
  return count + (count === 1 ? ' token' : ' tokens')
}

const Center = ({ children }: { children: ReactNode }) => <div className="d" style={{ height: '100vh', display: 'grid', placeContent: 'center', gap: 8, textAlign: 'center' }}>{children}</div>

void href
createRoot(document.getElementById('root')!).render(<App />)



