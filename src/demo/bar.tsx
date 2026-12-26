// The browser demo's bar and its one dialog (D085, D150), as the design draws them. Light and dark sits in the bar, as
// the demo has no Settings. Below 600 there is no bar: the phone's top row has Get Declar, and its sidebar light and dark.
import { yours } from '../../shared/platform.ts'
import { CodeBlock } from '../app/code-block.tsx'
import { Icon } from '../app/icons.tsx'
import { Dialog } from '../app/shell.tsx'
import './demo.css'

export function DemoBar({ onMac, onTheme }: { onMac: () => void; onTheme: () => void }) {
  return <div className="demo" role="region" aria-label="Demo">
    <b>Demo</b><span>An example app. Reload to start over.</span><span className="sp" />
    <button className="d-ib" title="Light or dark" aria-label="Light or dark" onClick={onTheme}><Icon name="moon" /><Icon name="sun" /></button>
    <button className="d-btn primary" onClick={onMac}><Icon name="download-simple" size={14} />{'Run it on ' + yours}</button>
  </div>
}

const command = 'npx declarapp'
export function MacDialog({ close }: { close: () => void }) {
  return <Dialog title={'This runs on ' + yours} width={440} close={close}
    lede="The demo plays two examples. To use Declar on your own app, run this in its folder; Declar opens in your browser.">
    <div className="mac"><CodeBlock className="snip" text={command} lang="shell" /></div>
    <div className="acts"><button className="d-btn primary" onClick={close}>Done</button></div>
  </Dialog>
}
