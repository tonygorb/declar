// The font picker's catalog (build questions 16 Dec 17:45, Components › Overlays "Font picker"): Google Fonts from the
// shipped list (shared/open-fonts.json), Fontshare through unifont (MIT; its fontshare provider lists the families), and the
// families installed on this Mac, read from the name table of each font file. A stand-in catalog (DECLAR_FONT_CATALOG, a
// JSON file of { fontshare, mac }) replaces the last two in tests, so a test never reaches the network or reads this Mac's fonts.
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import openFonts from '../shared/open-fonts.json' with { type: 'json' }

/** load: the picker may load web fonts to draw their names (off with a stand-in catalog: no network in tests) */
export type FontCatalog = { google: string[]; fontshare: string[]; mac: string[]; load: boolean }
const sorted = (names: Iterable<string>) => [...new Set(names)].sort((a, b) => a.localeCompare(b, 'en'))

let fontshare: Promise<string[]> | undefined
async function fontshareFamilies() {
  try {
    const { createUnifont, providers } = await import('unifont')
    const unifont = await createUnifont([providers.fontshare()])
    return sorted(await unifont.listFonts() ?? [])
  } catch { return [] }
}

/** The family name of each face in a TrueType, OpenType or collection file: name ID 16 (typographic family), else 1 */
export function familiesIn(data: Buffer): string[] {
  const face = (at: number) => {
    const tables = data.readUInt16BE(at + 4)
    for (let i = 0; i < tables; i++) {
      const record = at + 12 + i * 16
      if (data.toString('latin1', record, record + 4) !== 'name') continue
      const table = data.readUInt32BE(record + 8)
      const count = data.readUInt16BE(table + 2), strings = table + data.readUInt16BE(table + 4)
      const names: Record<number, string> = {}
      for (let n = 0; n < count; n++) {
        const entry = table + 6 + n * 12
        const platform = data.readUInt16BE(entry), encoding = data.readUInt16BE(entry + 2), language = data.readUInt16BE(entry + 4), id = data.readUInt16BE(entry + 6)
        if (id !== 1 && id !== 16) continue
        const start = strings + data.readUInt16BE(entry + 10), end = start + data.readUInt16BE(entry + 8)
        // Windows Unicode in US English first, then Mac Roman in English
        if (platform === 3 && (encoding === 1 || encoding === 10) && language === 0x409) names[id] = Buffer.from(data.subarray(start, end)).swap16().toString('utf16le')
        else if (platform === 1 && encoding === 0 && language === 0 && names[id] === undefined) names[id] = data.toString('latin1', start, end)
      }
      return names[16] ?? names[1]
    }
    return undefined
  }
  try {
    if (data.toString('latin1', 0, 4) === 'ttcf') {
      const n = data.readUInt32BE(8)
      return Array.from({ length: n }, (_, i) => face(data.readUInt32BE(12 + i * 4))).filter((name): name is string => !!name)
    }
    const name = face(0)
    return name ? [name] : []
  } catch { return [] }
}
function macFamilies() {
  const dirs = ['/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Library/Fonts', join(homedir(), 'Library', 'Fonts')]
  const names: string[] = []
  for (const dir of dirs) {
    let files: string[] = []
    try { files = readdirSync(dir) } catch { continue }
    for (const file of files) {
      if (!/\.(ttf|otf|ttc)$/i.test(file)) continue
      // Copy only the file's header and name table would need seeking; the files are small enough to read whole
      try { names.push(...familiesIn(Buffer.from(readFileSync(join(dir, file))))) } catch { /* unreadable */ }
    }
  }
  // Names that start with a dot are the system's private faces (.SF NS), not for apps to name
  return sorted(names.filter(name => name.trim() && !name.startsWith('.')))
}
let mac: string[] | undefined

export async function fontCatalog(): Promise<FontCatalog> {
  const google = Object.keys((openFonts as { fonts: Record<string, string> }).fonts)
  const stand = process.env.DECLAR_FONT_CATALOG
  if (stand) {
    const given = JSON.parse(readFileSync(stand, 'utf8')) as Partial<FontCatalog>
    return { google: given.google ?? google, fontshare: given.fontshare ?? [], mac: given.mac ?? [], load: false }
  }
  fontshare ??= fontshareFamilies()
  mac ??= process.platform === 'darwin' ? macFamilies() : []
  return { google, fontshare: await fontshare, mac, load: true }
}
