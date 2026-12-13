// Dev only: gives a test repo a genuine Duplicate of an older Primer release, so the Replaces view (sc-library-replaces) can be
// reached by hand. The Library ships only the pinned release; this runs the same Duplicate, themes answer and Apply as the app,
// with Primer 11.0.0 read from tests/fixtures/packages. It refuses a data folder that isn't a test one.
//   node scripts/library/seed-release.ts <test data dir> <repo folder>
// Then open the repo in Declar (DECLAR_DATA_DIR=<test data dir>), and Duplicate Primer from the Library: it opens Replaces.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const [data, folder] = process.argv.slice(2).map(arg => resolve(arg))
if (!data || !folder) { console.error('Usage: node scripts/library/seed-release.ts <test data dir> <repo folder>'); process.exit(1) }
// Never the real data folder, and never a project that has a system already
if (data === resolve(homedir(), '.declar') || data.startsWith(resolve(homedir(), '.declar') + '/')) { console.error('That is the real Declar data folder. Use a test one.'); process.exit(1) }
if (existsSync(join(folder, '.declar', 'system.json'))) { console.error(folder + ' already has a system. Use a new folder.'); process.exit(1) }
process.env.DECLAR_DATA_DIR = data
// The 11.0.0 package is a fixture in the repo: read it, never the registry, so the script runs offline
process.env.DECLAR_LIBRARY_OFFLINE ??= '1'

const store = await import('../../server/store.ts')
const library = await import('../../server/library.ts')
const { convert } = await import('./primer.ts')

try {
  mkdirSync(folder, { recursive: true })
  if (!existsSync(join(folder, '.git'))) execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: folder })
  const repo = store.getRepo(folder)
  const at = '11.0.0'
  const entry = library.libraryEntry('primer')
  const release = { entry: { ...entry, package: '@primer/primitives ' + at, source: 'https://www.npmjs.com/package/@primer/primitives/v/' + at }, system: convert(at).system }
  const { proposal } = library.duplicateLibrary(repo, 'primer', 'claude', 'Seed', release)
  library.answerLibrary(repo, proposal.id, 'all', release)
  store.decideProposal(repo, proposal.id, 'apply')
  console.log(`${repo.name} (${repo.id}) has Primer ${at}, recorded as ${JSON.stringify(store.readSystem(repo).system.library)}. Duplicate Primer from the Library to open Replaces.`)
} catch (error) {
  console.error('Couldn’t seed Primer 11.0.0: ' + ((error as Error).message.split('\n')[0] || 'unknown error') + '.')
  process.exit(1)
}
