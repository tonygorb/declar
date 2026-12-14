// Export saves into the person's Downloads folder and can show the file there (sc-export-done, card 14 Dec 20:19;
// design questions 19:40). The browser demo keeps a plain browser download.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, isAbsolute } from 'node:path'

export const downloadsDir = () => join(homedir(), 'Downloads')

/** A free name in the folder, never overwriting a file already there: "declar.resolver (1).json", as Chrome names a repeat */
export function freeName(dir: string, name: string) {
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
  let next = name
  for (let n = 1; existsSync(join(dir, next)); n++) next = `${stem} (${n})${ext}`
  return next
}

/** Writes an export into Downloads under its own name (no folders in it), and returns the name it got */
export function saveDownload(name: string, text: string, dir = downloadsDir()) {
  const clean = basename(name).replace(/[\u0000-\u001f]/g, '')
  if (!clean || clean.startsWith('.')) throw new Error('An export needs a file name.')
  mkdirSync(dir, { recursive: true })
  const saved = freeName(dir, clean)
  writeFileSync(join(dir, saved), text)
  return { name: saved, path: join(dir, saved) }
}

/** Shows a file Declar saved in Downloads in the platform's file manager; anything outside Downloads is refused */
export function revealDownload(name: string, dir = downloadsDir()) {
  const path = join(dir, basename(name)), inside = relative(dir, path)
  if (!inside || inside.startsWith('..') || isAbsolute(inside) || !existsSync(path)) throw new Error('That export isn’t in Downloads any more.')
  const [cmd, args] = process.platform === 'darwin' ? ['open', ['-R', path]] : process.platform === 'win32' ? ['explorer', ['/select,' + path]] : ['xdg-open', [dirname(path)]]
  spawn(cmd, args as string[], { stdio: 'ignore', detached: true }).unref()
  return { revealed: true }
}
