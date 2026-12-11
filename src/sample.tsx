import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Settings2 } from 'lucide-react'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import { api } from './api.ts'
import { Button, Status, TextInput } from './ui.tsx'
import { starterSystem } from '../shared/starter.ts'
import { writeCss } from '../shared/system.ts'
import './styles.css'

function SampleApp() {
  const [system, setSystem] = useState(starterSystem)
  const [ready, setReady] = useState(false)
  const [name, setName] = useState('Studio')
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void api.boot().then(boot => api.workspace(new URLSearchParams(location.search).get('workspace') || boot.current.id))
      .then(({ system, initialized }) => { if (initialized) setSystem(system) })
      .catch(issue => setError(issue.message)).finally(() => setReady(true))
  }, [])
  function save(event: FormEvent) {
    event.preventDefault()
    if (name.trim()) setSaved(name.trim())
  }
  return <main className="standalone-sample">
    <style>{writeCss(system)}</style>
    <Settings2 size={27} />
    <h1>Workspace settings</h1>
    <p>Sample app using {system.name}.</p>
    <form className="settings-section" onSubmit={save}>
      <TextInput label="Workspace name" value={name} onChange={setName} />
      <div className="specimen-actions"><Button tone="primary" type="submit" disabled={!ready || !name.trim()}>Save changes</Button><Button onClick={() => { setName(saved || 'Studio'); setSaved('') }}>Cancel</Button></div>
      {saved && <Status>Saved {saved}.</Status>}
      {error && <Status error>{error}</Status>}
    </form>
    <a className="external" href="./">Back to Declar</a>
  </main>
}

createRoot(document.getElementById('root')!).render(<SampleApp />)
