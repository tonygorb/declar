// Guides (D061, design: sc-guides and the twelve sc-guide-<slug> pages). A page outside projects, like Library,
// opened from the account menu. guides-data.json is the design's GROUPS and G exported word for word (tools/guides.py), so the
// rows, steps and commands never drift from the design. Each step shows the real screen it happens on: the design draws it as a live
// frame; the app ships a capture of that same frame, Light and Dark (public/guides, research/build-questions.md).
import { useState } from 'react'
import data from './guides-data.json'
import { Brand, Icon, Tile } from './icons.tsx'
import { href } from './route.ts'
import './guides.css'

type Row = { icon: string | null; color: string; title: string; line: string }
type Step = { title: string; text: string; shot: string; command: string }
const groups = data.groups as [string, Row[]][]
const guides = data.guides as Record<string, { lead: string; steps: Step[] }>
const slug = (title: string) => title.toLowerCase().replace(/,/g, '').replace(/ /g, '-')
const flat = groups.flatMap(([, rows]) => rows)

function Mark({ icon, color, big }: Pick<Row, 'icon' | 'color'> & { big?: boolean }) {
  if (icon === null) return <span className={'oi br' + (big ? ' big' : '')}><Brand name="figma-color" size={18} /></span>
  return <span className={'oi' + (color === 'var(--ink)' ? ' ink' : '') + (big ? ' big' : '')}><Tile icon={icon} color={color} /></span>
}
function GuideRow({ item }: { item: Row }) {
  return <a className="gr" href={href({ page: 'guides', guide: slug(item.title) })}><Mark icon={item.icon} color={item.color} />
    <div><b>{item.title}</b><small>{item.line}</small></div><span className="cv"><Icon name="caret-right" size={14} /></span></a>
}
function Snip({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  // The run step is one line: the snip breaks it over two for reading, as the design's Connect dialog does
  const copy = () => void navigator.clipboard.writeText(command.replace(/ \\\n\s*/g, ' ')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400) })
  return <div className="snip">{command}<button className="d-ib" aria-label={copied ? 'Copied' : 'Copy'} title={copied ? 'Copied' : 'Copy'} onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={14} /></button></div>
}

export function GuidesPage({ guide }: { guide?: string }) {
  const item = guide ? flat.find(row => slug(row.title) === guide) : undefined
  if (item) {
    const { lead, steps } = guides[item.title]
    const k = flat.indexOf(item)
    // Next: the two guides after this one in the list, wrapping, so every page leads on
    const next = [1, 2].map(j => flat[(k + j) % flat.length])
    return <div className="gread">
      <a className="gup" href={href({ page: 'guides' })}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Guides</a>
      <div className="hd"><Mark icon={item.icon} color={item.color} big /><div><h1>{item.title}</h1><p className="lead">{lead}</p></div></div>
      {steps.map((step, i) => <section key={step.title} className="gstep"><div><span className="n">Step {i + 1}</span><b>{step.title}</b><p>{step.text}</p>{step.command && <Snip command={step.command} />}</div>
        <div className="gshot"><img className="l" src={`guides/${step.shot}.webp`} alt="" loading="lazy" /><img className="k" src={`guides/${step.shot}.dark.webp`} alt="" loading="lazy" /></div></section>)}
      <div className="gnext"><h2>Next</h2><div className="gl">{next.map(row => <GuideRow key={row.title} item={row} />)}</div></div>
    </div>
  }
  return <div className="gpage"><h1>Guides</h1><p className="lead">How to do each thing in Declar, step by step.</p>
    {groups.map(([name, rows]) => <section key={name}><h2>{name}</h2><div className="gl">{rows.map(row => <GuideRow key={row.title} item={row} />)}</div></section>)}
  </div>
}
