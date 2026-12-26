// The browser demo's state (D085, D150): Declar Starter as it ships, and what the two examples do to it. It lives in this page's
// memory only, so a reload starts over; this browser keeps nothing but the theme.
import { starterSystem } from '../../shared/starter.ts'
import { defaultProfile, type Profile, type Repo, type Thread, type Workspace } from '../../shared/workspace.ts'

export const demoRepo: Repo = { id: 'example', path: 'declar/example', name: 'declar/example', branch: 'main' }
/** Who the demo's account is: a made-up person, from the example app's own screens */
export const demoPerson = { name: 'Lena Park' }
export type DemoState = { workspace: Workspace; threads: Thread[] }
const startState = (): DemoState => ({ workspace: { repo: demoRepo, initialized: true, revision: 'demo-start', system: structuredClone(starterSystem), proposals: [] }, threads: [] })
let now = startState()
/** A copy each time, as a server's answer is */
export const readState = (): DemoState => structuredClone(now)
export const saveState = (state: DemoState) => { now = structuredClone(state) }
export const startOver = () => { now = startState() }

const key = 'declar-profile'
/** The first demo kept a visitor's changes in their browser; they go, so the example is the same for everyone */
export const clearOld = () => { try { localStorage.removeItem('declar-demo-v1') } catch { /* storage is off */ } }

export function readProfile(): Profile {
  try { const theme = JSON.parse(localStorage.getItem(key) ?? '{}').theme; if (theme) return { ...defaultProfile, theme } } catch { /* the default */ }
  return defaultProfile
}
export function saveTheme(theme: Profile['theme']): Profile {
  try { localStorage.setItem(key, JSON.stringify({ theme })) } catch { /* it lasts until the page closes */ }
  return { ...defaultProfile, theme }
}
