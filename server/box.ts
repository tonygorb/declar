// The temporary copy of an app runs shut in (component cleanup, 23 Dec): its server and its build can't reach a database or any
// other service on this computer, nor the internet, and can write only inside the copy. An app often falls back to localhost for its
// database in code Git tracks, so leaving its secrets out isn't enough. macOS does the shutting in, for native code too; where there
// is nothing like it, an app isn't run at all.
import { execFile } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'

const tool = '/usr/bin/sandbox-exec'
export const canBox = () => process.platform === 'darwin' && existsSync(tool)
export type Box = { wrap: (start: { file: string; args: string[] }) => { file: string; args: string[] } }

/** Next's fonts come from Google at build time: the one thing outside that a copy may ask for */
const fonts = /^(fonts\.googleapis\.com|fonts\.gstatic\.com):443$/
export function fontDoor(): Promise<{ port: number; env: Record<string, string>; close: () => void }> {
  return new Promise((resolve, reject) => {
    const server = createServer((_, res) => { res.writeHead(403); res.end() })
    server.on('connect', (req, socket, head) => {
      socket.on('error', () => undefined)
      if (!fonts.test(req.url ?? '')) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
      const out = connect(443, req.url!.split(':')[0], () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) out.write(head); out.pipe(socket); socket.pipe(out) })
      out.on('error', () => socket.destroy()); socket.on('close', () => out.destroy())
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port, at = 'http://127.0.0.1:' + port
      resolve({ port, env: { http_proxy: at, https_proxy: at, HTTP_PROXY: at, HTTPS_PROXY: at, no_proxy: 'localhost,127.0.0.1,::1', NO_PROXY: 'localhost,127.0.0.1,::1' }, close: () => { server.close(); server.closeAllConnections() } })
    })
  })
}

/** The ports something on this computer already listens on */
const taken = () => new Promise<Set<number>>((resolve, reject) => execFile('/usr/sbin/netstat', ['-an', '-p', 'tcp'], { maxBuffer: 20_000_000 }, (error, out) =>
  error ? reject(error) : resolve(new Set([...out.matchAll(/^tcp\S*\s+\d+\s+\d+\s+\S+\.(\d+)\s+\S+\s+LISTEN/gm)].map(m => Number(m[1]))))))
/** Where Supabase's local database and its parts are, started or not */
const supabase = (port: number) => port >= 54320 && port <= 54330
/** `dirs` are all it may write to; `ports` all it may call. `own` lets it also call the ports the system hands out, which Next's own
 *  helpers talk over, except the ones already taken: no database is ever given one of those */
export async function box(profile: string, dirs: string[], ports: number[], own: boolean): Promise<Box> {
  if (own) { const busy = await taken(); for (let port = 49152; port <= 65535; port++) if (!busy.has(port) && !supabase(port)) ports.push(port) }
  const lines: string[] = [], path = (p: string) => '(subpath ' + JSON.stringify(p) + ')'
  // In parts: a longer list than this doesn't compile
  for (let i = 0; i < ports.length; i += 500) lines.push('(allow network-outbound ' + ports.slice(i, i + 500).map(port => '(remote ip "localhost:' + port + '")').join(' ') + ')')
  writeFileSync(profile, ['(version 1)', '(allow default)', '(deny network-outbound)', ...lines,
    '(allow network-outbound (literal "/private/var/run/mDNSResponder") ' + dirs.map(path).join(' ') + ')',
    '(deny file-write*)', '(allow file-write* ' + dirs.map(path).join(' ') + ' (regex #"^/dev/"))', ''].join('\n'))
  return { wrap: start => ({ file: tool, args: ['-f', profile, start.file, ...start.args] }) }
}
