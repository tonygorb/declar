// D118 (design sc-std-color, sc-std-typography … sc-std-opacity): a part's values that live in the code only, read at their exact
// values from the app's classes (server/standard.ts). The banner says what isn't a token yet and offers the one next step,
// "Make tokens from them", which is asked of Declar in the conversation, as the frames' thread shows.
import { useEffect, useState } from 'react'
import type { CodeValue, Part, PartReading } from '../../shared/standard.ts'
import type { StandardRead } from '../../server/standard.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { request } from '../api.ts'
import { EmptyRow } from './areas-code.tsx'
import { plural } from './model.ts'

// The last reading of each project, kept across pages: each foundation page read the code again on opening and showed "No
// tokens yet" for seconds first (test round 7, Sam and Nia)
const lastRead = new Map<string, StandardRead & { repo?: string }>()
export function useStandard(workspace: Workspace): StandardRead | undefined {
  const { repo, revision, library } = workspace
  const live = repo.id !== 'example' && !library && workspace.initialized
  const [read, setRead] = useState<StandardRead & { repo?: string } | undefined>(() => lastRead.get(repo.id))
  useEffect(() => {
    // A new version keeps the last reading until the next one arrives: clearing it showed "No tokens yet" and every count at 0
    // for a moment after each Apply, as if the code had been thrown away (test round 6, Sam). Another project starts empty.
    setRead(was => was?.repo === repo.id ? was : lastRead.get(repo.id))
    if (!live) return
    let current = true
    void request<StandardRead>('/api/workspace/' + repo.id + '/standard').then(next => { lastRead.set(repo.id, { ...next, repo: repo.id }); if (current) setRead({ ...next, repo: repo.id }) }, () => undefined)
    return () => { current = false }
  }, [repo.id, revision, live])
  return live && read?.repo === repo.id ? read : undefined
}

export const partOf = (read: StandardRead | undefined, part: Part) => read?.parts.find(p => p.part === part)
const count = (reading?: PartReading) => reading ? reading.groups.reduce((n, g) => n + g.values.length, 0) : 0
const uses = (reading?: PartReading) => reading ? reading.groups.reduce((n, g) => n + g.values.reduce((m, v) => m + v.uses, 0), 0) : 0

const icons: Record<Part, string> = { Color: 'palette', Typography: 'text-aa', Spacing: 'ruler', 'Radius and borders': 'corners-out', Elevation: 'stack', Motion: 'wave-sine', Layout: 'layout', 'Z-index': 'stack-simple', Opacity: 'drop-half', Components: 'squares-four' }

/** The line a part's page and its overview card add: "22 more in the code", "15 steps in the code" */
export function codeLine(reading: PartReading | undefined, tokens: number) {
  const n = count(reading)
  if (!reading || !n) return ''
  if (reading.part === 'Color') return tokens ? n + ' more in the code' : plural(n, 'color') + ' in the code'
  const g = (title: string) => reading.groups.find(x => x.title.startsWith(title))?.values.length ?? 0
  const parts: Record<string, string> = {
    Typography: [reading.family ? '1 family' : '', g('Sizes') && plural(g('Sizes'), 'size'), g('Weights') && plural(g('Weights'), 'weight')].filter(Boolean).join(', '),
    Spacing: plural(g('Steps'), 'step'), Elevation: plural(g('Shadows'), 'shadow'), Motion: plural(n, 'value'),
    'Radius and borders': [g('Radius') && plural(g('Radius'), 'radius', 'radii'), g('Border') && plural(g('Border'), 'border width')].filter(Boolean).join(' and '),
    Layout: [g('Breakpoints') && plural(g('Breakpoints'), 'breakpoint'), g('Widths') && plural(g('Widths'), 'width'), g('Grids') && plural(g('Grids'), 'grid')].filter(Boolean).join(', '),
    'Z-index': plural(g('Layers'), 'layer'), Opacity: [g('Opacity') && plural(g('Opacity'), 'opacity', 'opacities'), g('Color alphas') && plural(g('Color alphas'), 'alpha')].filter(Boolean).join(' and ')
  }
  return (parts[reading.part] ?? plural(n, 'value')) + ' in the code'
}

function banner(reading: PartReading, tokens: number) {
  const n = count(reading)
  const g = (title: string) => reading.groups.find(x => x.title.startsWith(title))?.values.length ?? 0
  const none = (word: string) => 'No ' + word + ' tokens yet. '
  // A part with tokens already: what its classes use besides them (sc-std-radius: "2 radii and 4 border widths aren’t tokens yet.")
  if (tokens && reading.part !== 'Color') return codeLine(reading, tokens).replace(/ in the code$/, '').replace(/, ([^,]*)$/, ' and $1') + (n === 1 ? ' isn’t a token yet.' : ' aren’t tokens yet.')
  switch (reading.part) {
    // In 5 words, the uses after (design 6cc39bd, 20 Dec comment 18)
    case 'Color': return plural(n, 'color') + ' aren’t tokens yet. They’re used ' + uses(reading) + ' times.'
    case 'Typography': return none('type') + 'Your classes use ' + [reading.family?.name, g('Sizes') && plural(g('Sizes'), 'size'), g('Weights') && plural(g('Weights'), 'weight')].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1') + '.'
    case 'Spacing': return none('spacing') + 'Tailwind’s one unit is used at ' + plural(g('Steps'), 'step') + '.'
    case 'Radius and borders': return [g('Radius') && plural(g('Radius'), 'radius', 'radii'), g('Border') && plural(g('Border'), 'border width')].filter(Boolean).join(' and ') + ' aren’t tokens yet.'
    case 'Elevation': return none('elevation') + 'Your classes use ' + g('Shadows') + ' of Tailwind’s shadows.'
    case 'Motion': return none('motion') + 'Your classes use ' + plural(n, 'motion value') + '.'
    case 'Layout': return none('layout') + 'Your classes use ' + codeLine(reading, tokens).replace(/ in the code$/, '').replace(/, ([^,]*)$/, ' and $1') + '.'
    case 'Z-index': return none('z-index') + 'Your classes use ' + plural(g('Layers'), 'layer') + '.'
    case 'Opacity': return none('opacity') + 'Your classes use ' + codeLine(reading, tokens).replace(/ in the code$/, '') + '.'
    default: return ''
  }
}

function specimen(part: Part, v: CodeValue) {
  switch (part) {
    case 'Color': return <span className="sw" style={{ background: v.css }} />
    case 'Spacing': return <span className="spb" style={{ width: Math.max(2, parseFloat(v.css ?? '0') * 1.5) }} />
    case 'Opacity': return v.css ? <span className="opd" style={{ opacity: Number(v.css) }} /> : <span className="opd" style={{ opacity: Number(v.key.slice(1)) / 100 }} />
    default: return null
  }
}
// Shadows and radii read as tiles, as the part's tokens do (sc-std-elevation, sc-std-radius)
const tile = (part: Part, title: string) => part === 'Elevation' || title.startsWith('Radius')
function Tile({ part, v }: { part: Part; v: CodeValue }) {
  return <div className="ovk"><div className="t s">{part === 'Elevation' ? <span className="shv" style={{ boxShadow: v.css }} /> : <span className="crn" style={{ borderRadius: v.css }} />}</div>
    <b>{v.key}</b><small title={v.value}>{v.value} · used {v.uses}×</small></div>
}

/** A part's code-only values: the banner, then each group's rows in scale order (colors by use), name kept as the class writes it */
export function CodeOnly({ reading, tokens, onMake }: { reading?: PartReading; tokens: number; onMake?: () => void }) {
  if (!reading || !count(reading)) return null
  const fam = reading.family?.name
  return <div className="std">
    <EmptyRow icon={icons[reading.part]} text={banner(reading, tokens)} action={onMake ? 'Make tokens from them' : undefined} onAction={onMake} />
    {reading.part === 'Typography' && reading.family && <><h2 className="ovs">Family<small>1</small></h2>
      <div className="sl"><div className="fam"><span className="sp1" style={{ fontFamily: fam + ', system-ui', fontSize: 32, lineHeight: '40px' }}>Aa Bb Cc 0123456789</span><small>{fam} · {reading.family.from}</small><small className="u">every page</small></div></div></>}
    {reading.groups.map(group => <div key={group.title}>
      <h2 className="ovs">{group.title}<small>{group.values.length}</small></h2>
      {group.note && <p className="gnote">{group.note}</p>}
      {tile(reading.part, group.title) ? <div className="ovg2 ovg4">{group.values.map(v => <Tile key={v.key} part={reading.part} v={v} />)}</div>
      : <div className={'sl' + (reading.part === 'Typography' ? ' ty' : '')}>{group.values.map(v => reading.part === 'Typography'
        ? <div key={v.key}><span className="sp1" style={{ fontFamily: fam ? fam + ', system-ui' : undefined, ...(group.title.startsWith('Sizes') ? { fontSize: v.css, lineHeight: v.note ? v.note + 'px' : undefined } : { fontSize: 20, lineHeight: '28px', fontWeight: Number(v.css) }) }}>Build your SaaS</span>
          <small>{v.key} · {v.value}</small><small className="u">used {v.uses}×</small></div>
        : <div key={v.key}><span className="nm">{specimen(reading.part, v)}<b>{v.key}</b></span><small title={v.value}>{v.value}</small><small className="u">used {v.uses}×</small></div>)}</div>}
    </div>)}
  </div>
}
