// Clone from GitHub (D069 as redone on 13 Dec cards, frame clone-github): your repos, through the gh sign-in Declar
// already uses for Publish. Declar holds no token; a repo already on this Mac says so, and the clone lands in a folder of its own.
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { localRepos } from './folders.ts'
import { command } from './process.ts'
import { getRepo, getSettings } from './store.ts'

const slugRe = /^[\w.-]+\/[\w.-]+$/
const slugOfUrl = (url: string) => url.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1]
const empty = (path: string) => !existsSync(path) || readdirSync(path).filter(name => name !== '.DS_Store').length === 0

export type GithubRepo = { slug: string; private: boolean; local?: string; /** false for a repo you can read but not push to (a pasted link) */ canPush?: boolean }
export type GithubRepos = { state: 'ready'; login: string; repos: GithubRepo[] } | { state: 'signed-out' | 'no-gh' | 'off' }

type Listed = { nameWithOwner: string; isPrivate: boolean }
const list = async (owner?: string) => JSON.parse(await command('gh', ['repo', 'list', ...(owner ? [owner] : []), '--limit', '100', '--json', 'nameWithOwner,isPrivate'], homedir(), 30000) || '[]') as Listed[]

/** Your repos on GitHub, then each organization's you belong to (build question 2, 13 Dec: grouped by owner, yours first), most
 *  recently pushed first; each one already on this Mac carries its folder ("Open instead"). */
export async function githubRepos(): Promise<GithubRepos> {
  if (getSettings().githubOff) return { state: 'off' }
  let login: string, listed: Listed[]
  try { login = (await command('gh', ['api', 'user', '--jq', '.login'], homedir(), 30000)).trim(); listed = await list() }
  catch (error) { return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'no-gh' : 'signed-out' } }
  // An organization that can't be read (single sign-on not granted, say) is left out rather than failing the list
  const orgs = (await command('gh', ['api', 'user/orgs', '--jq', '.[].login'], homedir(), 30000).catch(() => '')).split('\n').map(name => name.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b))
  for (const org of orgs) listed.push(...await list(org).catch(() => []))
  const here = new Map<string, string>()
  for (const repo of localRepos()) {
    const url = await command('git', ['config', '--get', 'remote.origin.url'], repo.path).catch(() => '')
    const slug = slugOfUrl(url)
    if (slug && !here.has(slug.toLowerCase())) here.set(slug.toLowerCase(), repo.path)
  }
  return { state: 'ready', login, repos: listed.filter(item => slugRe.test(item.nameWithOwner)).map(item => ({ slug: item.nameWithOwner, private: item.isPrivate, ...(here.has(item.nameWithOwner.toLowerCase()) ? { local: here.get(item.nameWithOwner.toLowerCase()) } : {}) })) }
}

/** A repo named by a pasted github.com link or owner/name: any repo you can read, yours or not (build questions, 13 Dec 11:55).
 *  One you can't push to says so; publishing it later makes a repo of your own (D073), as GitHub Desktop does. */
export async function githubRepo(text: string): Promise<GithubRepo | undefined> {
  const slug = slugOfUrl(text.trim()) ?? text.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$/)?.[1] ?? (slugRe.test(text.trim()) ? text.trim() : undefined)
  if (!slug || getSettings().githubOff) return undefined
  let found: { nameWithOwner: string; isPrivate: boolean; viewerPermission?: string }
  try { found = JSON.parse(await command('gh', ['repo', 'view', slug, '--json', 'nameWithOwner,isPrivate,viewerPermission'], homedir(), 30000)) } catch { return undefined }
  if (!slugRe.test(found.nameWithOwner)) return undefined
  const local = localRepos().length ? await localFor(found.nameWithOwner) : undefined
  return { slug: found.nameWithOwner, private: found.isPrivate, canPush: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(found.viewerPermission ?? ''), ...(local ? { local } : {}) }
}
async function localFor(slug: string) {
  for (const repo of localRepos()) {
    const url = await command('git', ['config', '--get', 'remote.origin.url'], repo.path).catch(() => '')
    if (slugOfUrl(url)?.toLowerCase() === slug.toLowerCase()) return repo.path
  }
}

/** Where a clone goes when the person doesn't choose: ~/Projects/<name>, or the first free <name>-N. */
export function clonePlace(slug: string, parent = join(homedir(), 'Projects')) {
  if (!slugRe.test(slug)) throw new Error('That isn’t a GitHub repo name.')
  const name = slug.split('/')[1]
  for (let n = 1; n < 100; n++) {
    const path = join(parent, n === 1 ? name : name + '-' + n)
    if (empty(path)) return { path }
  }
  throw new Error('Choose a folder to clone into.')
}

/** Clones one of your repos into an empty folder with gh, then opens it as a repo. */
export async function cloneRepo(input: { slug: string; path: string }) {
  if (!slugRe.test(input.slug)) throw new Error('That isn’t a GitHub repo name.')
  if (!isAbsolute(input.path)) throw new Error('Choose a folder to clone into.')
  const path = resolve(input.path)
  if (!empty(path)) throw new Error(basename(path) + ' already has files in it. Choose another folder.')
  // ~/Projects, the default's parent, is made when it isn't there yet
  if (dirname(path) === join(homedir(), 'Projects')) mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(dirname(path))) throw new Error('Declar can’t find ' + dirname(path) + '.')
  try { await command('gh', ['repo', 'clone', input.slug, path], dirname(path), 300000) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Declar clones with GitHub’s own command-line tool, gh, which isn’t on this computer.')
    throw new Error('GitHub couldn’t clone ' + input.slug + '. Check your sign-in and that the repo is yours, then try again.')
  }
  return getRepo(path)
}
