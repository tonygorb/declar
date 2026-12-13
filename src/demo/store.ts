// The browser demo's state (D085): Declar Starter's workspace, its conversations and its last Check run, kept in this
// browser until Start over. At start there is no change, no conversation and no Check run (design answer 4, 13 Dec).
import type { CheckRun } from '../../shared/check-run.ts'
import { starterSystem } from '../../shared/starter.ts'
import { defaultProfile, type Profile, type Repo, type Thread, type Workspace } from '../../shared/workspace.ts'

export const demoRepo: Repo = { id: 'example', path: 'declar/example', name: 'declar/example', branch: 'main' }
export type DemoState = { workspace: Workspace; threads: Thread[]; check: CheckRun | null }
const key = 'declar-demo-v1'

export const startState = (): DemoState => ({
  workspace: { repo: demoRepo, initialized: true, revision: 'demo-start', system: structuredClone(starterSystem), proposals: [] },
  threads: [], check: null
})
export function readState(): DemoState {
  try { const value = localStorage.getItem(key); if (value) return JSON.parse(value) } catch { /* a damaged copy starts over */ }
  return startState()
}
export const saveState = (state: DemoState) => { localStorage.setItem(key, JSON.stringify(state)); return state }
/** Start over: this browser forgets the demo's changes, conversations and Check run */
export const forget = () => localStorage.removeItem(key)

export function readProfile(): Profile {
  try { const value = localStorage.getItem('declar-profile'); if (value) return { ...defaultProfile, ...JSON.parse(value) } } catch { /* the default */ }
  return defaultProfile
}
export const saveProfile = (profile: Profile) => { localStorage.setItem('declar-profile', JSON.stringify(profile)); return profile }
