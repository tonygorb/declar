// Every test and e2e starts here (npm test imports it; each scripts/e2e-*.mjs imports it first). It keeps a run from ever
// reaching a real gh or agent, a real HOME, a Terminal or a browser:
// - PATH keeps only folders that hold none of gh, claude, codex, opencode, grok or ollama, plus a folder with node in it.
//   The stand-ins (tests/fixtures/bin) are what a test adds in front.
// - HOME is a scratch folder (a test may point it at its own scratch folder).
// - DECLAR_OPEN_LOG is set, so Declar writes the pages it would open to a file and never opens Terminal or a browser.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const realTools = ['gh', 'claude', 'codex', 'opencode', 'grok', 'ollama']
export const standInBin = join(dirname(new URL(import.meta.url).pathname), 'bin')

if (!process.env.DECLAR_SAFE_ENV) {
  const scratch = mkdtempSync(join(tmpdir(), 'declar-safe-'))
  const nodeBin = join(scratch, 'node-bin')
  mkdirSync(nodeBin); symlinkSync(process.execPath, join(nodeBin, 'node'))
  const kept = (process.env.PATH || '').split(':').filter(dir => dir && dir !== standInBin && !realTools.some(tool => existsSync(join(dir, tool))))
  process.env.PATH = [nodeBin, ...kept].join(':')
  // The design is read only, from the real home (logo.test.ts compares against it)
  process.env.DECLAR_HUB_HOME = process.env.DECLAR_HUB_HOME || process.env.HOME || ''
  process.env.HOME = join(scratch, 'home'); mkdirSync(process.env.HOME)
  process.env.DECLAR_OPEN_LOG = join(scratch, 'opened.txt')
  process.env.DECLAR_SAFE_ENV = scratch
  assertStandIns(process.env.PATH, [])
}

/** Fails the run if any real tool resolves on this PATH outside the stand-in folders */
export function assertStandIns(path, allowed = [standInBin]) {
  for (const tool of realTools) {
    const found = execFileSync('/bin/sh', ['-c', 'command -v ' + tool + ' || true'], { env: { PATH: path }, encoding: 'utf8' }).trim()
    if (found && !allowed.includes(dirname(found))) throw new Error('Unsafe test PATH: ' + tool + ' resolves to ' + found + ', outside the stand-ins')
  }
  return path
}
