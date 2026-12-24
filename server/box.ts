// The temporary copy of an app runs shut in (component cleanup, 23 Dec): its server and its build can't call a database, any other
// service on this computer or the internet, can write only inside the copy, and can't read the person's own files or temp folders.
// Two things macOS has no wall for (tried on 24 Dec): a program in the copy can still read the environment of the person's other
// programs, and answer someone on the same network who calls it. So this lowers the risk of code made to hurt; it doesn't end it. An app often falls back to localhost for its
// database in code Git tracks, so leaving its secrets out isn't enough. macOS does the shutting in, for native code too; where there
// is nothing like it, an app isn't run at all.
import { execFile } from 'node:child_process'
import { existsSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, relative, sep } from 'node:path'
import { which } from './platform.ts'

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
/** Where the programs that run the app live, when that is inside a home or on another disk (nvm, volta), which the copy can't read:
 *  their own folder, never the home itself */
export function programs(home: string) {
  const out = new Set<string>()
  for (const file of [process.execPath, which('node'), which('npm')]) {
    if (!file || !existsSync(file)) continue
    for (const at of [file, realpathSync(file)]) {
      const top = relative(home, at).startsWith('..') && /^\/(Users|Volumes)\/[^/]+/.exec(at)?.[0]
      const deep = relative(top || home, at).split(sep)
      // ~/.nvm/versions/node/v24/bin/node: the version's folder. A program right in ~/bin: that folder only
      if (deep[0] !== '..' && deep.length > 1) out.add(deep.length > 3 ? dirname(dirname(at)) : dirname(at))
    }
  }
  return [...out]
}
/** `profile` lies outside `dirs`, so nothing in the copy can change it. `dirs` are all it may write to, `hidden` what it may not read
 *  though it isn't in the home; `ports` all it may call. `own` lets it also call the ports the system hands out, which Next's own
 *  helpers talk over, except the ones already taken: no database is ever given one of those */
export async function box(profile: string, dirs: string[], hidden: string[], ports: number[], own: boolean): Promise<Box> {
  if (own) { const busy = await taken(); for (let port = 49152; port <= 65535; port++) if (!busy.has(port) && !supabase(port)) ports.push(port) }
  const home = realpathSync(homedir()), lines: string[] = [], path = (p: string) => '(subpath ' + JSON.stringify(p) + ')'
  // In parts: a longer list than this doesn't compile
  for (let i = 0; i < ports.length; i += 500) lines.push('(allow network-outbound ' + ports.slice(i, i + 500).map(port => '(remote ip "localhost:' + port + '")').join(' ') + ')')
  writeFileSync(profile, ['(version 1)', '(allow default)', '(deny network-outbound)', ...lines,
    '(allow network-outbound ' + dirs.map(path).join(' ') + ')',
    '(deny file-write*)', '(allow file-write* ' + dirs.map(path).join(' ') + ' (regex #"^/dev/"))',
    '(deny file-read-data ' + ['/Users', '/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders', home, ...hidden].map(path).join(' ') + ')', '(allow file-read-data ' + [...dirs, ...programs(home)].map(path).join(' ') + ')',
    // Nor link one in, nor ask another program: no other app, no settings, no keychain; only looking up users and certificates
    '(deny file-link file-clone)', '(allow file-link file-clone ' + dirs.map(path).join(' ') + ')',
    '(deny process-info* (target others))', '(deny signal)', '(allow signal (target same-sandbox))',
    '(deny appleevent-send lsopen job-creation user-preference-read user-preference-write)',
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/usr/bin/security") (literal "/bin/launchctl"))',
    '(deny mach-lookup)', '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.opendirectoryd.membership") (global-name "com.apple.system.logger") (global-name "com.apple.system.notification_center") (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent") (global-name "com.apple.FSEvents"))', ''].join('\n'), { flag: 'wx', mode: 0o600 })
  return { wrap: start => ({ file: tool, args: ['-f', profile, start.file, ...start.args] }) }
}
