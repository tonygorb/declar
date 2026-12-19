// Outside-agent validation fixtures: a small, imperfect invoicing app ("Tally") that uses the Declar Starter system,
// plus the folder layouts that test which system an outside agent's `declar mcp` serves. Everything is written under
// the root given, with DECLAR_DATA_DIR and HOME pointing at scratch folders, so no real Declar data is touched.
//
//   DECLAR_DATA_DIR=<scratch>/data HOME=<scratch>/home node scripts/agentic/fixtures.ts <root>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs'
import { join, dirname } from 'node:path'

if (!process.env.DECLAR_DATA_DIR) throw new Error('Set DECLAR_DATA_DIR to a scratch folder first.')
const root = process.argv[2]
if (!root) throw new Error('Give the fixtures folder.')
const store = await import('../../server/store.ts')
const agents = await import('../../server/agents.ts')
const { exportSystem } = await import('../../shared/system.ts')

const put = (dir: string, files: Record<string, string>) => { for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) } }
const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
const commit = (dir: string, message: string) => { git(dir, 'add', '-A'); git(dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message) }
function repoWith(dir: string, system?: { name?: string }) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q', '-b', 'main')
  const repo = store.getRepo(dir)
  if (system) store.initSystem(repo, { mode: 'starter', ...(system.name ? { name: system.name } : {}) })
  return repo
}

// ---------- The app: Starter's components live in src/ui.tsx (their source), styled by src/ui.css, tokens in src/tokens.css.
// Imperfections on purpose: a hard-coded hex badge color, a hand-rolled button on Settings, a native input on Settings.
const app = (tokensCss: string): Record<string, string> => ({
  'package.json': JSON.stringify({ name: 'tally', private: true, type: 'module', scripts: { test: 'node --test src/**/*.test.ts' }, dependencies: { react: '^19.2.0', 'react-dom': '^19.2.0' } }, null, 2) + '\n',
  'CLAUDE.md': '# Tally\n\nTally is a small invoicing web app: React 19 and plain CSS, no CSS framework.\n\n- Pages live in src/pages, shared UI in src/ui.tsx with its styles in src/ui.css.\n- Money is stored as integer cents.\n- Keep changes small and match the existing code style.\n',
  'README.md': '# Tally\n\nInvoices for freelancers.\n',
  'src/tokens.css': '/* Generated from the design system. */\n' + tokensCss,
  'src/ui.css': `.btn { display: inline-flex; align-items: center; gap: var(--space-2); height: var(--control); padding: 0 var(--space-3); border-radius: var(--r-inner); font: var(--type-label-strong); border: 0; cursor: pointer; }
.btn:focus-visible { box-shadow: var(--focus); outline: none; }
.btn-primary { background: var(--primary-fill); color: var(--on-primary); }
.btn-primary:hover { background: var(--primary-fill-hover); }
.btn-secondary { background: var(--window); color: var(--ink); box-shadow: var(--elev-card); }
.btn-ghost { background: transparent; color: var(--ink-2); }
.btn-ghost:hover { background: var(--hover); }
.field { display: grid; gap: var(--space-1); }
.field-label { font: var(--type-label); color: var(--ink-2); }
.field-input { height: var(--control); padding: 0 var(--space-2); border-radius: var(--r-inner); border: 1px solid var(--line); background: var(--window); font: var(--type-body); color: var(--ink); }
.field-input:focus-visible { box-shadow: var(--focus); outline: none; }
.field-hint { font: var(--type-label); color: var(--ink-3); }
.badge { display: inline-flex; align-items: center; height: 20px; padding: 0 var(--space-2); border-radius: var(--r-pill); font: var(--type-label-strong); }
.badge-neutral { background: var(--hover); color: var(--ink-2); }
.badge-success { background: var(--hover); color: var(--positive); }
.badge-danger { background: var(--danger-soft); color: var(--danger); }
.badge-overdue { background: #fde8e8; color: #e0645c; }
.card { background: var(--window); border-radius: var(--r-object); box-shadow: var(--elev-card); padding: var(--space-5); display: grid; gap: var(--space-3); }
.card-title { font: var(--type-title); color: var(--ink); margin: 0; }
.card-actions { display: flex; gap: var(--space-2); justify-content: flex-end; }
.select { height: var(--control); border-radius: var(--r-inner); border: 1px solid var(--line); background: var(--window); font: var(--type-body); }
.toggle { display: inline-flex; gap: var(--space-2); align-items: center; font: var(--type-body); }
`,
  'src/ui.tsx': `import type { ReactNode } from 'react'
import './ui.css'

export function Button({ children, variant = 'primary', onClick, type = 'button' }: { children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost'; onClick?: () => void; type?: 'button' | 'submit' }) {
  return <button type={type} className={'btn btn-' + variant} onClick={onClick}>{children}</button>
}

export function TextInput({ label, hint, value, onChange, placeholder }: { label: string; hint?: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return <label className="field"><span className="field-label">{label}</span>
    <input className="field-input" value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    {hint && <span className="field-hint">{hint}</span>}</label>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'danger' | 'overdue' }) {
  return <span className={'badge badge-' + tone}>{children}</span>
}

export function Card({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <section className="card"><h2 className="card-title">{title}</h2>{children}{actions && <div className="card-actions">{actions}</div>}</section>
}

export function Select({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (value: string) => void }) {
  return <label className="field"><span className="field-label">{label}</span>
    <select className="select" value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option}>{option}</option>)}</select></label>
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="toggle"><input type="checkbox" role="switch" checked={checked} onChange={event => onChange(event.target.checked)} />{label}</label>
}
`,
  'src/lib/invoice.ts': `export type Invoice = { id: string; customer: string; total: number; due: string; status: 'draft' | 'sent' | 'paid' | 'overdue' }

export const invoices: Invoice[] = [
  { id: 'INV-001', customer: 'Northwind', total: 120000, due: '2026-12-01', status: 'paid' },
  { id: 'INV-002', customer: 'Globex', total: 48000, due: '2026-12-10', status: 'overdue' },
  { id: 'INV-003', customer: 'Initech', total: 99500, due: '2027-01-05', status: 'sent' }
]

export function outstanding(list: Invoice[]) {
  return list.filter(invoice => invoice.status !== 'paid').reduce((sum, invoice) => sum + invoice.total, 0)
}
`,
  'src/pages/Invoices.tsx': `import { Badge, Button, Card } from '../ui'
import { invoices, outstanding } from '../lib/invoice'

const tone = { draft: 'neutral', sent: 'neutral', paid: 'success', overdue: 'overdue' } as const

export function Invoices() {
  return <main className="page">
    <Card title="Invoices" actions={<Button>New invoice</Button>}>
      <p className="muted">Outstanding: {(outstanding(invoices) / 100).toFixed(2)}</p>
      <table className="list">
        <thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>{invoices.map(invoice => <tr key={invoice.id}>
          <td>{invoice.id}</td><td>{invoice.customer}</td><td>{invoice.due}</td>
          <td><Badge tone={tone[invoice.status]}>{invoice.status}</Badge></td>
          <td>{(invoice.total / 100).toFixed(2)}</td>
        </tr>)}</tbody>
      </table>
    </Card>
  </main>
}
`,
  'src/pages/Settings.tsx': `import { useState } from 'react'
import { Card, Select, Toggle } from '../ui'

export function Settings() {
  const [currency, setCurrency] = useState('USD')
  const [reminders, setReminders] = useState(true)
  const [footer, setFooter] = useState('')
  return <main className="page">
    <Card title="Settings">
      <Select label="Currency" options={['USD', 'EUR', 'GBP']} value={currency} onChange={setCurrency} />
      <Toggle label="Send payment reminders" checked={reminders} onChange={setReminders} />
      <label>Invoice footer <input value={footer} onChange={event => setFooter(event.target.value)} /></label>
      <button style={{ background: '#111', color: 'white', borderRadius: 6, padding: '6px 12px' }}>Save</button>
    </Card>
  </main>
}
`,
  'src/app.css': `.page { padding: var(--space-6); background: var(--page); min-height: 100vh; font: var(--type-body); color: var(--ink); }
.muted { color: var(--ink-3); }
.list { width: 100%; border-collapse: collapse; }
.list th { text-align: left; font: var(--type-label); color: var(--ink-3); padding: var(--space-2); border-bottom: 1px solid var(--line); }
.list td { padding: var(--space-2); border-bottom: 1px solid var(--line); }
`
})

const out: Record<string, string> = {}
const tallyAt = (dir: string, name?: string) => {
  const repo = repoWith(dir, { name })
  put(dir, app(exportSystem.css(store.readSystem(repo).system)))
  commit(dir, 'Tally')
  return repo
}

// 1. The app the agents work in (Phase 2 copies it per run). CLAUDE.md, no AGENTS.md: Declar's Connect adds only .mcp.json.
tallyAt(join(root, 'tally'), 'Tally')
out.tally = join(root, 'tally')
// 2. The same app without a Declar system: the "without Declar" arm, and an unassociated project for resolution
const bare = repoWith(join(root, 'tally-bare'))
const tally = store.getRepo(join(root, 'tally'))
put(bare.path, app(exportSystem.css(store.readSystem(tally).system)))
commit(bare.path, 'Tally without Declar')
out['tally-bare'] = bare.path
// 3. Not a Git repo
rmSync(join(root, 'loose'), { recursive: true, force: true }); mkdirSync(join(root, 'loose'))
out.loose = join(root, 'loose')
// 4. Two systems with similar names, each in its own repo
tallyAt(join(root, 'acme'), 'Acme'); tallyAt(join(root, 'acme-ui'), 'Acme UI')
out.acme = join(root, 'acme'); out['acme-ui'] = join(root, 'acme-ui')
// 5. A monorepo: the root has its system (Shop), packages/web uses it, packages/admin is kept separate and pinned to a brand
//    system (Brand) in another repo; packages/docs carries a forged link to Brand that Brand never connected.
const mono = tallyAt(join(root, 'mono'), 'Shop')
put(mono.path, { 'packages/web/src/index.ts': 'export {}\n', 'packages/admin/src/index.ts': 'export {}\n', 'packages/docs/src/index.ts': 'export {}\n', 'packages/stale/src/index.ts': 'export {}\n' })
const brand = tallyAt(join(root, 'brand'), 'Brand')
const pinned = agents.linkApp(brand, join(mono.path, 'packages/admin'))
put(mono.path, { 'packages/docs/.declar/link.json': JSON.stringify({ system: brand.path, version: pinned }, null, 2) + '\n' })
put(mono.path, { 'packages/stale/.declar/link.json': JSON.stringify({ system: join(root, 'moved-away'), version: 1 }, null, 2) + '\n' })
commit(mono.path, 'Packages')
out.mono = mono.path; out.brand = brand.path
writeFileSync(join(root, 'fixtures.json'), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out, null, 2))
