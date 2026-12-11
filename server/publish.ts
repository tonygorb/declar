import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { gitSync, readSystem, publicationState, savePublication, systemFile } from './store.ts'
import { command } from './process.ts'

const active = new Set<string>()
const git = (repo: Repo, ...args: string[]) => command('git', args, repo.path, 45000)

async function target(repo: Repo) {
  const remote = await git(repo, 'remote', 'get-url', 'origin').catch(() => '')
  const match = remote.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/)
  if (!match) throw new Error('Add a GitHub repository as the origin remote.')
  const pushRemote = await git(repo, 'remote', 'get-url', '--push', 'origin')
  if (pushRemote !== remote) throw new Error('Set origin’s push URL to the same GitHub repository as its fetch URL.')
  const slug = match[1]
  const base = await command('gh', ['repo', 'view', slug, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'], repo.path)
  if (!base) throw new Error('Push an initial commit to GitHub.')
  return { slug, base }
}

export async function previewPublish(repo: Repo) {
  const { slug, base } = await target(repo)
  const state = readSystem(repo)
  if (!state.initialized) throw new Error('Create a system first.')
  const head = await git(repo, 'rev-parse', 'HEAD')
  const before = await git(repo, 'show', head + ':' + systemFile).catch(() => '')
  const after = readFileSync(join(repo.path, systemFile), 'utf8')
  const pending = publicationState(repo)
  return { slug, base, head, revision: state.revision, before, after, retry: pending?.revision === state.revision && pending?.repo === slug && pending?.base === base }
}

async function pullRequest(repo: Repo, slug: string, base: string, branch: string) {
  const existing = await command('gh', ['pr', 'list', '--repo', slug, '--state', 'open', '--head', branch, '--json', 'url', '--jq', '.[0].url // empty'], repo.path, 20000)
  if (existing) return existing
  return await command('gh', ['pr', 'create', '--repo', slug, '--draft', '--base', base, '--head', branch, '--title', 'Update design system', '--body', 'Review the design system changes from Declar.'], repo.path, 45000)
}

export async function publish(repo: Repo, expected: { revision: string; head: string; slug: string; base: string }) {
  if (active.has(repo.id)) throw new Error('A GitHub publication is already running.')
  active.add(repo.id)
  try {
    const preview = await previewPublish(repo)
    if (preview.revision !== expected.revision || preview.head !== expected.head || preview.slug !== expected.slug || preview.base !== expected.base) {
      throw new Error('The system or GitHub target changed. Review the updated diff before publishing.')
    }
    const pending = publicationState(repo)
    if (preview.retry && pending) return { url: await pullRequest(repo, pending.repo, pending.base, pending.branch) }
    if (preview.before.trimEnd() === preview.after.trimEnd()) throw new Error('There are no system changes to publish.')
    await git(repo, 'fetch', '--no-tags', 'origin', 'refs/heads/' + preview.base)
    if (gitSync(repo.path, 'rev-parse', 'FETCH_HEAD') !== preview.head) {
      throw new Error('Check out the latest commit on origin/' + preview.base + ' before publishing from Declar.')
    }
    const temp = mkdtempSync(join(tmpdir(), 'declar-pr-'))
    const checkout = join(temp, 'checkout')
    const branch = 'declar/system-' + randomUUID().slice(0, 12)
    let created = false
    try {
      await git(repo, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', checkout, preview.head)
      created = true
      const file = join(checkout, systemFile)
      if ([dirname(file), file].some(path => existsSync(path) && lstatSync(path).isSymbolicLink())) {
        throw new Error('The design-system path on the base branch must be a regular file inside the repository.')
      }
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, preview.after)
      await command('git', ['add', '--', systemFile], checkout)
      await command('git', ['-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'Update design system with Declar', '--', systemFile], checkout)
      await command('git', ['-c', 'core.hooksPath=/dev/null', 'push', 'origin', 'HEAD:refs/heads/' + branch], checkout, 45000)
      savePublication(repo, { branch, repo: preview.slug, base: preview.base, revision: preview.revision })
      try { return { url: await pullRequest(repo, preview.slug, preview.base, branch) } }
      catch { throw new Error('The branch was pushed. Open the publish dialog and retry draft PR creation.') }
    } finally {
      if (created) await git(repo, 'worktree', 'remove', '--force', checkout)
      rmSync(temp, { recursive: true, force: true })
    }
  } finally { active.delete(repo.id) }
}
