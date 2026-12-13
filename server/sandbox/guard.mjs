// Loaded before a package's code in the JS tokens sandbox (D097, docs/js-tokens.md). On Node 24 the permission model doesn't
// cover the network, so this takes away every way a package reaches it from JavaScript: the fetch family is deleted and the
// network modules resolve to one that throws. Node 25 and later also deny the network under --permission; on macOS the
// process runs under sandbox-exec with the network denied as well.
import { registerHooks } from 'node:module'

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) { try { delete globalThis[name] } catch {} }
const network = new Set(['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns', 'dns/promises', 'inspector', 'child_process', 'worker_threads', 'cluster'])
const refused = 'data:text/javascript,' + encodeURIComponent("throw new Error('The network is off while Declar reads tokens.')")
registerHooks({
  resolve(specifier, context, next) {
    const bare = specifier.replace(/^node:/, '')
    if (network.has(bare)) return { url: refused, shortCircuit: true, format: 'module' }
    return next(specifier, context)
  }
})
