// Fetches a published npm package into a cache folder, so every Library system is built from the real published files.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const cache = process.env.DECLAR_LIBRARY_CACHE || join(tmpdir(), 'declar-library-cache')

/** Returns the folder holding the package's files (what `npm pack` puts under package/). */
export function fetchPackage(name: string, version: string) {
  const folder = join(cache, name.replace(/[@/]/g, '_') + '-' + version)
  const root = join(folder, 'package')
  if (!existsSync(join(root, 'package.json'))) {
    mkdirSync(folder, { recursive: true })
    execFileSync('npm', ['pack', name + '@' + version, '--pack-destination', folder, '--silent'], { stdio: 'pipe' })
    const archive = readdirSync(folder).find(file => file.endsWith('.tgz'))!
    execFileSync('tar', ['xzf', join(folder, archive), '-C', folder])
  }
  const info = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; license?: string }
  if (info.version !== version) throw new Error(name + ' came back as ' + info.version + ', not ' + version)
  return { root, license: info.license ?? '' }
}
