// What the repo's code writes out for Elevation, Motion and Radius and borders (shared/check.ts codeValues, read by the server
// with Check's own scanner). The pages list it when the system has no tokens for the area yet (D053).
import { useEffect, useState } from 'react'
import type { CodeValues } from '../../shared/check.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { request } from '../api.ts'

// A project's code is read again when its system changes (a change was applied) or the page is opened again
export function useCode(workspace: Workspace): CodeValues | undefined {
  const { repo, revision, library } = workspace
  const live = repo.id !== 'example' && !library && workspace.initialized
  const [code, setCode] = useState<CodeValues>()
  useEffect(() => {
    setCode(undefined)
    if (!live) return
    let current = true
    void request<CodeValues>('/api/workspace/' + repo.id + '/code').then(next => { if (current) setCode(next) }, () => undefined)
    return () => { current = false }
  }, [repo.id, revision, live])
  return code
}
/** "src/styles.css", or "the code" when the values come from more than one file */
export const whereOf = (items: { file: string }[]) => { const files = [...new Set(items.map(item => item.file))]; return files.length === 1 ? files[0] : 'the code' }
