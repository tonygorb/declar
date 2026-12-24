// A scripted gh for tests and local QA (no network): records each call in $FAKE_GH_DIR/calls.jsonl and keeps pull requests in
// $FAKE_GH_DIR/state.json. Set $FAKE_GH_DIR/signed-out to answer like gh with no sign-in. Tests mark a pull request merged by
// writing its state there.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.FAKE_GH_DIR || join(process.cwd(), '.fake-gh')
mkdirSync(dir, { recursive: true })
const args = process.argv.slice(2)
appendFileSync(join(dir, 'calls.jsonl'), JSON.stringify(args) + '\n')
const file = join(dir, 'state.json')
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { next: Number(process.env.FAKE_GH_FIRST || 1), prs: [] }
// Whole or not at all: a test may read it at the same moment
const save = () => { const next = file + '.' + process.pid; writeFileSync(next, JSON.stringify(state, null, 2)); renameSync(next, file) }
const flag = name => args[args.indexOf(name) + 1]
const fail = message => { process.stderr.write(message + '\n'); process.exit(1) }
// gh auth login --web with no TTY (D115): prints the one-time code and the device page, then waits until the test writes
// $FAKE_GH_DIR/approve (the person pasting the code on GitHub); then it's signed in
if (args[0] === 'auth' && args[1] === 'login') {
  process.stderr.write('! One-time code (WDJB-MJHT) copied to clipboard\nOpen this URL to continue in your web browser: https://github.com/login/device\n')
  const until = Date.now() + 120000
  while (!existsSync(join(dir, 'approve')) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  if (!existsSync(join(dir, 'approve'))) fail('authentication timed out')
  rmSync(join(dir, 'approve'), { force: true }); rmSync(join(dir, 'signed-out'), { force: true })
  process.stderr.write('✓ Authentication complete.\n✓ Logged in as tester\n')
  process.exit(0)
}
if (existsSync(join(dir, 'signed-out'))) fail('You are not logged into any GitHub hosts. To log in, run: gh auth login')
const [a, b] = args
// state.delayMs: answer as slowly as a real gh on a big account (Clone's timing check, 13 Dec)
if (state.delayMs) {
  // Each slow call's start and end, so a test can see which calls ran at the same time without timing the whole read
  const start = Date.now()
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, state.delayMs)
  appendFileSync(join(dir, 'spans.jsonl'), JSON.stringify({ call: args.slice(0, 3).join(' '), start, end: Date.now() }) + '\n')
}
if (a === 'api' && b === 'user') console.log('tester')
// The organizations in state.orgs (none by default)
else if (a === 'api' && b === 'user/orgs') console.log((state.orgs ?? []).join('\n'))
else if (a === 'repo' && b === 'view' && !args.includes('nameWithOwner,isPrivate,viewerPermission')) console.log('main')
else if (a === 'pr' && b === 'create') {
  // state.failCreate: the branch is pushed but GitHub doesn't create the pull request (sc-publish-half)
  if (state.failCreate) fail('GraphQL: Something went wrong while executing your query. (createPullRequest)')
  const slug = flag('--repo'), number = state.next++
  const url = 'https://github.com/' + slug + '/pull/' + number
  state.prs.push({ number, url, title: flag('--title'), body: flag('--body'), headRefName: flag('--head'), baseRefName: flag('--base'), state: 'OPEN', isDraft: args.includes('--draft') })
  save(); console.log(url)
} else if (a === 'pr' && b === 'view') {
  const pr = state.prs.find(item => String(item.number) === args[2])
  if (!pr) fail('no pull requests found')
  // state.slowView: this answer, as it is now, takes that many milliseconds to arrive; the next ones don't
  const slow = state.slowView, answer = JSON.stringify(pr)
  if (slow) { delete state.slowView; save(); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, slow) }
  console.log(answer)
} else if (a === 'pr' && b === 'edit') {
  const pr = state.prs.find(item => String(item.number) === args[2])
  if (!pr) fail('no pull requests found')
  if (args.includes('--body')) pr.body = flag('--body')
  save(); console.log(pr.url)
} else if (a === 'pr' && b === 'ready') {
  const pr = state.prs.find(item => String(item.number) === args[2])
  if (!pr) fail('no pull requests found')
  pr.isDraft = false; save()
} else if (a === 'pr' && b === 'list') console.log('')
// Clone from GitHub: the repos in state.repos (or two defaults), and a clone that is a fresh repo with that origin
else if (a === 'repo' && b === 'list') {
  const owner = args[2] && !args[2].startsWith('-') ? args[2] : 'tester'
  const all = state.repos ?? [{ nameWithOwner: 'tester/app', isPrivate: true }, { nameWithOwner: 'tester/site', isPrivate: false }]
  console.log(JSON.stringify(all.filter(item => item.nameWithOwner.split('/')[0] === owner)))
}
// Publish to a new repo (D073): a bare repo under $FAKE_GH_DIR/remotes stands for github.com/owner/name; origin points there
else if (a === 'repo' && b === 'create') {
  const slug = args[2], source = flag('--source'), remote = flag('--remote') || 'origin'
  if ((state.created ?? []).some(item => item.slug === slug) || (state.repos ?? []).some(item => item.nameWithOwner === slug)) fail('GraphQL: Name already exists on this account (createRepository)')
  const bare = join(dir, 'remotes', slug + '.git')
  mkdirSync(bare, { recursive: true })
  execFileSync('git', ['init', '-q', '--bare', bare])
  const url = 'https://' + 'github.com/' + slug + '.git'
  execFileSync('git', ['remote', 'add', remote, url], { cwd: source })
  execFileSync('git', ['config', 'url.' + bare + '.insteadOf', url], { cwd: source })
  if (args.includes('--push')) execFileSync('git', ['push', '-q', '-u', remote, 'HEAD'], { cwd: source })
  state.created = [...(state.created ?? []), { slug, private: args.includes('--private') }]
  save()
  console.log('https://' + 'github.com/' + slug)
}
// A repo named by a link: state.public holds the ones you can read but not push to
else if (a === 'repo' && b === 'view') {
  const slug = args[2], all = [...(state.repos ?? [{ nameWithOwner: 'tester/app', isPrivate: true }, { nameWithOwner: 'tester/site', isPrivate: false }]), ...(state.public ?? [])]
  const found = all.find(item => item.nameWithOwner.toLowerCase() === slug.toLowerCase())
  if (!found) fail('GraphQL: Could not resolve to a Repository with the name \'' + slug + '\'.')
  console.log(JSON.stringify({ ...found, viewerPermission: (state.public ?? []).includes(found) ? 'READ' : 'ADMIN' }))
}
else if (a === 'repo' && b === 'clone') {
  const [slug, path] = args.slice(2)
  // A repo in state.repos with a local `source` clones from that folder (a stand-in repo with files of its own)
  const source = (state.repos ?? []).find(item => item.nameWithOwner === slug)?.source
  if (source) { execFileSync('git', ['clone', '-q', source, path]); execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/' + slug + '.git'], { cwd: path }) }
  else {
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/' + slug + '.git'], { cwd: path })
  writeFileSync(join(path, 'README.md'), '# ' + slug + '\n')
  }
}
else fail('fake gh: unknown command ' + args.join(' '))
