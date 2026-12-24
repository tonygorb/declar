// Fetches a published npm package into a cache folder, so every Library system is built from the real published files.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cache = process.env.DECLAR_LIBRARY_CACHE || join(tmpdir(), 'declar-library-cache')

// The files the Library converters read from each package, kept in tests/fixtures/packages so the round-trip tests never
// need the network (npm run fixtures:library writes them from the registry)
export const fixtureFiles: Record<string, string[]> = {
  '@primer/primitives': ['package.json', 'LICENSE', 'dist/docs', 'dist/css/functional/size/size-fine.css', 'dist/css/functional/size/size-coarse.css', 'src/tokens/base/color'],
  tailwindcss: ['package.json', 'LICENSE', 'theme.css']
}
export const fixtureOf = (name: string, version: string) => fileURLToPath(new URL('../../tests/fixtures/packages/' + name.replace(/[@/]/g, '_') + '-' + version + '.tgz', import.meta.url))

/** Returns the folder holding the package's files (what `npm pack` puts under package/). With DECLAR_LIBRARY_OFFLINE set
 *  (the default test suite), only the pinned fixture is read, never the registry. */
export function fetchPackage(name: string, version: string) {
  const offline = !!process.env.DECLAR_LIBRARY_OFFLINE
  const folder = join(offline ? join(cache, 'fixtures') : cache, name.replace(/[@/]/g, '_') + '-' + version)
  const root = join(folder, 'package')
  if (offline && !existsSync(join(root, 'package.json'))) {
    const fixture = fixtureOf(name, version)
    if (!existsSync(fixture)) throw new Error('No fixture for ' + name + ' ' + version + ' in tests/fixtures/packages. Run npm run fixtures:library.')
    mkdirSync(folder, { recursive: true })
    execFileSync('tar', ['xzf', fixture, '-C', folder])
  }
  if (!existsSync(join(root, 'package.json'))) {
    mkdirSync(folder, { recursive: true })
    execFileSync('npm', ['pack', name + '@' + version, '--pack-destination', folder, '--silent'], { stdio: 'pipe', shell: process.platform === 'win32' })
    const archive = readdirSync(folder).find(file => file.endsWith('.tgz'))!
    execFileSync('tar', ['xzf', join(folder, archive), '-C', folder])
  }
  const info = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; license?: string }
  if (info.version !== version) throw new Error(name + ' came back as ' + info.version + ', not ' + version)
  return { root, license: info.license ?? '' }
}
