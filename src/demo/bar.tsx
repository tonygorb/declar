// The browser demo's bar and its one dialog (D085), as the design draws them (tools/demo.py BAR, BAR_CSS, demo_mac). Below
// 600 the bar keeps one row: Demo, Start over as an icon button, and "Run on your Mac" (design answer 2, 13 Dec 17:15).
import { yours } from '../../shared/platform.ts'
import { CodeBlock } from '../app/code-block.tsx'
import { useState } from 'react'
import { Icon } from '../app/icons.tsx'
import { Dialog, useCompact } from '../app/shell.tsx'
import './demo.css'

export function DemoBar({ onStartOver, onMac }: { onStartOver: () => void; onMac: () => void }) {
  const compact = useCompact()
  return <div className="demo" role="region" aria-label="Demo">
    <b>Demo</b>{!compact && <span>Your changes stay in this browser.</span>}<span className="sp" />
    {compact ? <button className="d-ib" aria-label="Start over" title="Start over" onClick={onStartOver}><Icon name="arrow-counter-clockwise" size={14} /></button>
      : <button className="lk" onClick={onStartOver}><Icon name="arrow-counter-clockwise" size={12} />Start over</button>}
    <button className="lk go" onClick={onMac}><Icon name="download-simple" size={12} />{(compact ? 'Run on ' : 'Run it on ') + yours}</button>
  </div>
}

const command = 'npx declarapp'
export function MacDialog({ close }: { close: () => void }) {
  const compact = useCompact()
  return <Dialog title={'This runs on ' + yours} width={440} close={close}
    lede={'Publishing, connecting an app and reading folders need Declar on your computer. Run this in your app’s folder; Declar opens in your browser.' + (compact ? ' Your changes stay in this browser.' : '')}>
    <div className="mac"><CodeBlock className="snip" text={command} lang="shell" /></div>
    <div className="acts"><button className="d-btn primary" onClick={close}>Done</button></div>
  </Dialog>
}
