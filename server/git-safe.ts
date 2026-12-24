// Git runs programs a folder's own .git/config names, even for a plain list of files. A folder that came as a zip, or from someone
// else, can hold any config, and Declar reads a folder before the person has agreed to anything (security audit, 24 Dec). So the
// commands that only read never start one: no file watcher, no hook, no signature check, no diff program, no filter the folder set up
// itself, and no fetching of a part that is missing.
import { execFileSync } from 'node:child_process'

export const gitCommand = (args: string[]) => { let i = 0; while (args[i] === '-c') i += 2; return args[i] }
/** Settings for one Git command, as its environment: they win over the folder's own, and a name can hold any character */
function settings(list: [string, string][], env: NodeJS.ProcessEnv = process.env) {
  const from = Number(env.GIT_CONFIG_COUNT) || 0
  return { ...env, GIT_CONFIG_COUNT: String(from + list.length), ...Object.fromEntries(list.flatMap(([key, value], i) => [['GIT_CONFIG_KEY_' + (from + i), key], ['GIT_CONFIG_VALUE_' + (from + i), value]])) }
}
const always: [string, string][] = [['core.fsmonitor', 'false'], ['core.hooksPath', '/dev/null'], ['log.showSignature', 'false']]
/** These change the repo or call its remote, after the person asked for it. Every other command only reads */
const acts = new Set(['fetch', 'push', 'worktree', 'commit', 'add', 'init', 'apply', 'merge', 'stash'])
// A folder can say that parts of it are still on a server, and how to call that server: reading never does. GIT_ALLOW_PROTOCOL is for a Git
// older than GIT_NO_LAZY_FETCH
const reading = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_OPTIONAL_LOCKS: '0' }
const lfs = /^git-lfs (clean|smudge|filter-process)( --( %f)?)?( %f)?$/
/** The filters this folder's own config sets up, switched off. Git LFS's own commands stay */
function folderFilters(cwd: string): [string, string][] {
  let out: string
  try { out = execFileSync('git', ['config', '--show-scope', '-z', '--get-regexp', '^filter\\..*\\.(clean|smudge|process)$'], { cwd, env: { ...settings(always), ...reading }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 64 * 1024 * 1024 }) }
  // 1 is Git's answer for none. Any other end leaves it unknown, and then nothing is compared
  catch (error) { if ((error as { status?: number }).status === 1) return []; throw error }
  const parts = out.split('\0'), off: [string, string][] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const end = parts[i + 1].indexOf('\n'), key = end < 0 ? parts[i + 1] : parts[i + 1].slice(0, end), value = end < 0 ? '' : parts[i + 1].slice(end + 1)
    if ((parts[i] !== 'local' && parts[i] !== 'worktree') || lfs.test(value)) continue
    off.push([key, ''], [key.slice(0, key.lastIndexOf('.')) + '.required', 'false'])
  }
  return off
}
/** A Git command's arguments and environment, with nothing in the folder's config able to start a program while Declar reads */
export function safeGit(cwd: string | undefined, args: string[]): { args: string[]; env: NodeJS.ProcessEnv } {
  const name = gitCommand(args), at = args.indexOf(name)
  const compares = name === 'diff' || name === 'status'
  const add = [...(name === 'diff' || name === 'show' ? ['--no-ext-diff', '--no-textconv'] : []), ...(compares ? ['--ignore-submodules=dirty'] : [])]
  return { args: add.length ? [...args.slice(0, at + 1), ...add, ...args.slice(at + 1)] : args,
    env: { ...settings([...always, ...(compares ? folderFilters(cwd ?? process.cwd()) : [])]), ...(acts.has(name) ? {} : reading) } }
}
