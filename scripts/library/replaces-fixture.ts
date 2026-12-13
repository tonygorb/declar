// Writes the store's Primer 11.0.0 to 11.10.1 replaces (PRD section 4 ruling, confirmed 13 Dec 21:22) for the design to draw
// sc-library-replaces from: each token's name, area, the themes it changes in, its definition before and after as written,
// and its value before and after with every alias followed, in Light and Dark (or in the first theme it changes in when it
// changes in neither).  node scripts/library/replaces-fixture.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as primer from './primer.ts'
import { areaOf } from '../../shared/check.ts'
import { cssName, modesOf } from '../../shared/system.ts'
import { resolvedAt, updatePlan, valueAt } from '../../shared/update.ts'

const older = primer.convert('11.0.0').system, newer = primer.convert().system
const plan = updatePlan(older, newer)
const modes = modesOf(newer), first = modes[0]
const at = (mode: string) => mode === first ? undefined : mode
const tokens = plan.replaces.map(item => {
  const entry = newer.tokens[item.id] ?? newer.unread?.[item.id] ?? older.tokens[item.id] ?? older.unread?.[item.id]
  const shown = item.modes.some(mode => mode === 'Light' || mode === 'Dark') ? ['Light', 'Dark'] : [item.modes[0]]
  return {
    id: item.id, name: cssName(item.id).replace(/^--/, ''), area: areaOf(item.id, entry as { type: string }), type: (entry as { type: string }).type,
    themes: item.modes,
    definition: Object.fromEntries(item.modes.map(mode => [mode, { before: JSON.parse(valueAt(older, item.id, at(mode))), after: JSON.parse(valueAt(newer, item.id, at(mode))) }])),
    value: Object.fromEntries(shown.map(mode => [mode, { before: JSON.parse(resolvedAt(older, item.id, at(mode))), after: JSON.parse(resolvedAt(newer, item.id, at(mode))) }]))
  }
})
const areas: Record<string, number> = {}
for (const token of tokens) areas[token.area] = (areas[token.area] ?? 0) + 1
const lightDark = tokens.filter(token => token.themes.some(mode => mode === 'Light' || mode === 'Dark')).length
const out = {
  from: 'Primer 11.0.0 (@primer/primitives)', to: 'Primer ' + primer.version,
  rule: 'Each token’s own source definition, as written, in every theme; an alias compares as its alias text; formatting is never a change (PRD section 4, 13 Dec 21:07).',
  counts: { replaced: tokens.length, added: plan.added.length, unchanged: plan.unchanged.length, kept: plan.kept.length, areas, tabs: { 'Light and Dark': lightDark, 'All themes': tokens.length } },
  themes: modes, tokens
}
const file = join(import.meta.dirname, '../../tests/fixtures/library/primer-replaces-37.json')
mkdirSync(join(file, '..'), { recursive: true })
writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
console.log(file, tokens.length, areas, lightDark)
