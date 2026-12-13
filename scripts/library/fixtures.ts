// Writes tests/fixtures/packages/<package>-<version>.tgz: the files each Library converter reads, taken from the package
// as published on the registry, so `npm test` checks the round trip without the network. Run: npm run fixtures:library
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchPackage, fixtureFiles, fixtureOf } from './fetch.ts'
import { version as primer } from './primer.ts'
import { version as tailwind } from './tailwind.ts'

delete process.env.DECLAR_LIBRARY_OFFLINE
// 11.0.0 is the older Primer the update test (D072 PRD acceptance 4) puts 11.10.1 onto
for (const [name, version] of [['@primer/primitives', primer], ['@primer/primitives', '11.0.0'], ['tailwindcss', tailwind]] as const) {
  const { root } = fetchPackage(name, version)
  const out = fixtureOf(name, version)
  mkdirSync(dirname(out), { recursive: true })
  execFileSync('tar', ['czf', out, '-C', dirname(root), ...fixtureFiles[name].map(file => join('package', file))], { env: { ...process.env, COPYFILE_DISABLE: '1' } })
  console.log('wrote', out)
}
