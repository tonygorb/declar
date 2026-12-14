// Builds the Library: converts each open system's real published token files into a Declar system (DTCG 2025.10 with modes)
// and writes library/<id>.json.gz plus library/index.json, which the app ships. Run: node scripts/library/build.ts
// A system is added by writing one converter that reads its published package; nothing is typed in by hand.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { applyChanges, cssValue, emptySystem, importChanges, importTokens, resolveToken, validateSystem, writeDtcg, writeResolver, type Token } from '../../shared/system.ts'
import { aliasCount } from '../../shared/changes.ts'
import { roundTripDifferences } from './compare.ts'
import { keptIn, tokensIn } from '../../src/app/model.ts'
import type { Area } from '../../src/app/route.ts'
import { fetchPackage } from './fetch.ts'
import * as primer from './primer.ts'
import * as tailwind from './tailwind.ts'

const out = fileURLToPath(new URL('../../library/', import.meta.url))
const iconsVersion = '16.0.0'
const converters = [{ id: 'primer', ...primer }, { id: 'tailwind', ...tailwind }]

mkdirSync(out, { recursive: true })
const icons = fetchPackage('simple-icons', process.env.SIMPLE_ICONS_VERSION || iconsVersion)
const brands = JSON.parse(readFileSync(join(icons.root, 'data/simple-icons.json'), 'utf8')) as { slug?: string; title: string; hex: string }[]

const index = []
for (const entry of converters) {
  const converted = entry.convert()
  const system = validateSystem(converted.system)
  const tokens = Object.entries(system.tokens)
  // As the area pages and the receipt count them: tokens and values kept as written (D072)
  const all = (name: Area) => tokensIn(system, name).length + keptIn(system, name).length
  const svg = readFileSync(join(icons.root, 'icons', converted.mark + '.svg'), 'utf8')
  const path = /<path d="([^"]+)"/.exec(svg)![1]
  const brand = brands.find(item => (item.slug ?? item.title.toLowerCase().replace(/[^a-z0-9]/g, '')) === converted.mark)!
  const hex = (id: string) => { try { return cssValue(resolveToken(system.tokens, id) as Token) } catch { return '' } }
  const fontToken = tokens.find(([id, token]) => token.type === 'fontFamily' && /sans/i.test(id)) ?? tokens.find(([, token]) => token.type === 'fontFamily')
  const grouped = converted.groups ?? {}
  // The receipt's round trip (D072 PRD section 4): the source's values, and how many differ in Declar's export of what it read
  const { doc, count } = entry.source()
  const read = applyChanges(emptySystem(system.name), importChanges(importTokens(doc), emptySystem()))
  const roundTrip = { values: count, differences: roundTripDifferences(doc as Record<string, unknown>, { resolver: writeResolver(read), dtcg: writeDtcg(read) }) }
  const data = gzipSync(JSON.stringify({ system, groups: grouped }), { level: 9 })
  writeFileSync(join(out, entry.id + '.json.gz'), data)
  index.push({
    id: entry.id, name: system.name, org: converted.org, kind: converted.kind, package: converted.package, license: converted.license, source: converted.source,
    mark: { path, hex: '#' + brand.hex, slug: converted.mark, license: 'Simple Icons ' + iconsVersion + ' (CC0-1.0); the mark belongs to its owner' },
    strip: converted.strip.map(hex).filter(Boolean),
    font: fontToken ? [fontToken[1].value].flat().join(', ') : undefined,
    counts: { tokens: tokens.length + Object.keys(system.unread ?? {}).length, color: all('color'), typography: all('typography'), spacing: all('spacing'), radius: all('radius'), elevation: all('elevation'), motion: all('motion'), other: all('other') },
    modes: system.modes ?? [], aliases: aliasCount(system), roundTrip, bytes: data.length,
    description: system.description
  })
  console.log(entry.id, tokens.length + ' tokens', (data.length / 1024).toFixed(0) + ' KB gzipped')
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n')
console.log('wrote', index.length, 'systems,', (index.reduce((n, item) => n + item.bytes, 0) / 1024).toFixed(0), 'KB in total')
