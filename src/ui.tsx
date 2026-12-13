import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { logoPath } from './app/hub/logo.ts'
import { ArrowUpRight, BadgeCheck, Check, ChevronDown, CircleAlert, Command, X } from 'lucide-react'

export function Logo({ size = 30 }: { size?: number }) {
  // D013 final: the D on a tile, the design's path (src/app/hub/logo.ts)
  return <span className="logo" style={{ width: size, height: size }} aria-hidden="true"><svg viewBox="0 0 140 124" fill="currentColor"><path d={logoPath} /></svg></span>
}

export function Button({ tone = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  return <button type="button" className={'button ' + tone + ' ' + className} {...props} />
}

export function IconButton({ children, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className="icon-button" title={label} aria-label={label} {...props}>{children}</button>
}

export function Badge({ tone = 'neutral', children }: { tone?: 'success' | 'neutral' | 'accent'; children: ReactNode }) {
  return <span className={'badge ' + tone}>{tone === 'success' && <span className="status-dot" />}{children}</span>
}

export function Revision({ value }: { value: string }) {
  return <code title={value}>{value === 'example-start' ? value : value.slice(0, 8)}</code>
}

export function TextInput({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return <label className="field"><span>{label}</span><input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} /></label>
}

export function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return <label className="field"><span>{label}</span><span className="select-wrap"><select value={value} onChange={e => onChange(e.target.value)}>
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select><ChevronDown size={15} /></span></label>
}

export function Toggle({ label }: { label: string }) {
  const [checked, set] = useState(true)
  return <button type="button" role="switch" aria-checked={checked} className="toggle-row" onClick={() => set(!checked)}><span>{label}</span><span className={'toggle ' + (checked ? 'on' : '')}><i /></span></button>
}

export function Card({ title }: { title: string }) {
  return <div className="specimen-card"><BadgeCheck size={18} /><div><strong>{title}</strong><p>Manage this workspace.</p></div></div>
}

export function Status({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={'status ' + (error ? 'error' : '')} role={error ? 'alert' : 'status'}>{error ? <CircleAlert size={17} /> : <Check size={17} />}<span>{children}</span></div>
}

export function Shortcut({ keyName }: { keyName: string }) {
  return <kbd><Command size={11} />{keyName}</kbd>
}

export function External({ href, children }: { href: string; children: ReactNode }) {
  return <a className="external" href={href} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={14} /></a>
}

export function Modal({ title, description, close, children }: { title: string; description?: string; close: () => void; children: ReactNode }) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close(); trigger?.focus() }
  }, [])
  return <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={e => { e.preventDefault(); close() }}>
    <div className="dialog-shell">
      <div className="dialog-heading"><div><h2 id={titleId}>{title}</h2>{description && <p>{description}</p>}</div><IconButton label="Close dialog" onClick={close}><X size={18} /></IconButton></div>
      {children}
    </div>
  </dialog>
}
