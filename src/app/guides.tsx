// Guides (D061, design: sc-guides, sc-guide). A page outside projects, like Library, opened from the account menu.
// The rows and the one written guide are the design's text word for word; a row whose guide the design has not written yet is a plain
// row with no link (research/build-questions.md), so Declar never shows a guide the design doesn't.
import { Brand, Icon, Tile } from './icons.tsx'
import { href } from './route.ts'
import './guides.css'

type Row = { icon: string | null; color: string; title: string; line: string; id?: string }
const row = (icon: string | null, color: string, title: string, line: string, id?: string): Row => ({ icon, color, title, line, id })
const outside = row('robot', '#52525B', 'Connect an outside agent', 'Claude Code, Codex or Cursor search, read and draft through Declar')
const exporting = row('export', '#52525B', 'Export', 'DTCG JSON, CSS variables or Figma variables')
const groups: [string, Row[]][] = [
  ['Get started', [row('terminal-window', '#52525B', 'Start Declar', 'One command in a terminal, no account'),
    row('plus', '#52525B', 'Start a design system', 'The six ways in, and which one fits'),
    row('app-window', '#2563EB', 'Start blank, then connect an app', 'A system before its app exists', 'start-blank')]],
  ['Bring a system in', [row('file-code', '#2563EB', 'Import from code', 'The styles and tokens your app already has'),
    row(null, 'figma', 'Import from Figma', 'A .fig file or a variables export, read on this computer'),
    row('images', '#9333EA', 'Start from references', 'Links or images become one draft'),
    row('books', '#EA580C', 'Start from the Library', 'Duplicate an open system and make it yours')]],
  ['Work on it', [row('sparkle', 'var(--ink)', 'Ask Declar to fix something', 'Every fix is a change you review'),
    row('seal-check', '#16A34A', 'Check your system', 'Findings by area, each with its fix'),
    row('git-pull-request', '#52525B', 'Publish to GitHub', 'A pull request with the system file and the code it touches'),
    exporting]],
  ['Agents', [outside]]
]

type Guide = { title: string; lead: string; steps: [string, string, string?][]; next: Row[] }
const written: Record<string, Guide> = {
  // The blank system's guide (D056): the same steps as its screens
  'start-blank': {
    title: 'Start blank, then connect an app',
    lead: 'Make a design system before its app exists, then let the app\'s agent build with it.',
    steps: [['Make a blank project', 'In New project, pick Blank and name it. Declar saves it in its own folder, ~/Projects/my-system, with no app needed.'],
      ['Describe the look', 'Tell Declar the look you want in the conversation, or start from references. Declar drafts every area as one change you review and apply.'],
      ['Connect your app', 'When the app exists, pick Connect an app. Choose the app\'s folder and the agent you build it with, then Connect.'],
      ['Or set it up by hand', 'Run this in your app\'s folder. The agent reads my-system through Declar.', 'claude mcp add declar --scope project \\\n  -- declar mcp --repo ~/Projects/my-system'],
      ['Build', 'Ask your agent to build. It uses my-system\'s tokens in whatever the app is written in, and anything it drafts waits in Changes for you.']],
    next: [outside, exporting]
  }
}

function Mark({ icon, color }: Pick<Row, 'icon' | 'color'>) {
  if (icon === null) return <span className="oi br"><Brand name="figma-color" size={18} /></span>
  return <span className={'oi' + (color === 'var(--ink)' ? ' ink' : '')}><Tile icon={icon} color={color} /></span>
}
function GuideRow({ item }: { item: Row }) {
  const inner = <><Mark icon={item.icon} color={item.color} /><div><b>{item.title}</b><small>{item.line}</small></div><span className="cv"><Icon name="caret-right" size={14} /></span></>
  return item.id && written[item.id] ? <a className="gr" href={href({ page: 'guides', guide: item.id })}>{inner}</a> : <div className="gr">{inner}</div>
}

export function GuidesPage({ guide }: { guide?: string }) {
  const open = guide ? written[guide] : undefined
  if (open) return <div className="gpage">
    <a className="gup" href={href({ page: 'guides' })}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Guides</a>
    <h1>{open.title}</h1><p className="lead">{open.lead}</p>
    <ol className="steps">{open.steps.map(([title, text, command]) => <li key={title}><div><b>{title}</b><p>{text}</p>{command && <div className="snip">{command}</div>}</div></li>)}</ol>
    <div className="gnext"><h2>Next</h2><div className="gl">{open.next.map(item => <GuideRow key={item.title} item={item} />)}</div></div>
  </div>
  return <div className="gpage"><h1>Guides</h1><p className="lead">How to do each thing in Declar, step by step.</p>
    {groups.map(([name, rows]) => <section key={name}><h2>{name}</h2><div className="gl">{rows.map(item => <GuideRow key={item.title} item={item} />)}</div></section>)}
  </div>
}
