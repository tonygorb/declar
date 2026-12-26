// The browser demo's server (D085, D150): what the app reads about Declar Starter and the Library, answered in this browser. Its two
// examples play here too (play.ts); every other route that would change something, or needs the computer, opens "This runs on your Mac".
import { codeValues } from '../../shared/check.ts'
import { cardColors, validateSystem } from '../../shared/system.ts'
import type { LibraryData, LibraryEntry } from '../../server/library.ts'
import type { Connections, Profile, Project, Provider, Workspace } from '../../shared/workspace.ts'
import libraryIndex from '../../library/index.json' with { type: 'json' }
import { MacOnly, openMac } from './mac.ts'
import { play, playStream } from './play.ts'
import { clearOld, demoRepo, readProfile, readState, saveTheme } from './store.ts'

const onMac = (): never => { openMac(); throw new MacOnly() }
const unavailable = { state: 'unavailable' as const }
const project = (): Project => {
  const { system, proposals } = readState().workspace
  return { ...demoRepo, title: system.name, initialized: true, colors: cardColors(system), pending: proposals.filter(p => p.status === 'pending').length }
}

// The Library's systems, read from the files the app ships (server/library.ts), each fetched when it is opened
const library = (libraryIndex as LibraryEntry[]).map(entry => ({ ...entry, workspace: 'library-' + entry.id }))
const systems = new Map<string, Promise<LibraryData>>()
const readLibrary = (id: string) => {
  if (!systems.has(id)) systems.set(id, (async () => {
    const res = await fetch(new URL(`../../library/${id}.json.gz`, import.meta.url))
    if (!res.ok) throw new Error('This system didn’t load. Reload the page to try again.')
    // Some hosts send a .gz file as it is, others let the browser unpack it first: gzip starts with 1f 8b
    const file = await res.blob(), [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
    const raw = await new Response(a === 0x1f && b === 0x8b ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file).json() as LibraryData
    return { system: validateSystem(raw.system), groups: raw.groups }
  })().catch(error => { systems.delete(id); throw error }))
  return systems.get(id)!
}
const libraryWorkspace = async (entry: typeof library[number]): Promise<Workspace> => ({
  repo: { id: entry.workspace, path: 'declar/library/' + entry.id, name: entry.name, branch: 'main' }, initialized: true, revision: entry.package, system: (await readLibrary(entry.id)).system, proposals: [], library: entry.id
})

const scoped = /^\/api\/workspace\/([^/]+)(?:\/([a-z-]+))?$/
/** One request, as server/http.ts answers it */
export function demoRequest(path: string, payload?: unknown): unknown {
  const p = new URL(path, location.origin).pathname
  if (p === '/api/boot') { clearOld(); return { current: demoRepo, recent: [], profile: readProfile(), dataPath: 'In this browser', version: '0.1.0', onboarded: true } }
  // Light and dark is part of looking around; an agent is not
  if (p === '/api/profile' && payload) {
    const { theme, ...rest } = payload as Profile, { theme: _, ...now } = readProfile()
    return JSON.stringify(rest) === JSON.stringify(now) ? saveTheme(theme) : onMac()
  }
  if (p === '/api/onboarded') return null
  if (p.startsWith('/api/usage/')) return { provider: p.slice(11) as Provider, meters: [] }
  const match = p.match(scoped)
  if (payload !== undefined) {
    const done = match?.[1] === demoRepo.id ? play(match[2] ?? '', payload as Record<string, unknown>) : undefined
    return done === undefined ? onMac() : done
  }
  if (p === '/api/projects') return [project()]
  if (['/api/repos', '/api/runs', '/api/agents'].includes(p)) return []
  if (p === '/api/library') return library
  if (p === '/api/connections') return { claude: unavailable, codex: unavailable, opencode: unavailable, grok: unavailable, github: unavailable } satisfies Connections
  const shipped = library.find(entry => entry.workspace === match?.[1])
  if (!match || (match[1] !== demoRepo.id && !shipped)) return onMac()
  const action = match[2] ?? ''
  if (!action) return shipped ? libraryWorkspace(shipped) : readState().workspace
  if (action === 'threads') return shipped ? [] : readState().threads
  if (action === 'check') return null
  if (action === 'code') return codeValues([])
  if (action === 'import') return { run: null }
  return onMac()
}

/** A route that answers one JSON line at a time: the two scripted messages play here, any other message opens the dialog */
export async function demoStream<T>(path: string, payload: unknown, apply: (event: T) => void, signal?: AbortSignal): Promise<void> {
  const match = new URL(path, location.origin).pathname.match(scoped)
  if (match?.[1] !== demoRepo.id || !await playStream(match[2] ?? '', (payload ?? {}) as Record<string, unknown>, apply, signal)) onMac()
}
