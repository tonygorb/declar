// Reads the files in a ZIP archive (Figma's "Export modes" zips one <mode>.tokens.json per mode; a .fig file is a ZIP too).
// Only what those need: stored and deflated entries, read through the central directory.
import { inflateRawSync } from 'node:zlib'

export type ZipEntry = { name: string; data: Uint8Array }

const isZip = (bytes: Uint8Array) => bytes.length > 22 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
export { isZip }
/** Never opened past the limit: the size a ZIP file says a file has can be anything */
function open(raw: Uint8Array, limit: number) {
  try { return new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(1, limit) })) }
  catch (error) { throw (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? new Error('This ZIP file is larger than Declar reads.') : error }
}

/** Every file in the archive, folders left out. Throws when the archive is not one Declar can read. */
export function unzip(bytes: Uint8Array, limit = 64 * 1024 * 1024, only?: (name: string) => boolean): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // The end of central directory record sits in the last 64 KB + 22 bytes
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('This ZIP file is damaged.')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const out: ZipEntry[] = []
  let total = 0, read = 0
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('This ZIP file is damaged.')
    const method = view.getUint16(at + 10, true)
    const compressed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extra + comment
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || (only && !only(name))) continue
    total += size
    if (total > limit) throw new Error('This ZIP file is larger than Declar reads.')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const raw = bytes.subarray(start, start + compressed)
    if (method === 0) out.push({ name, data: raw })
    else if (method === 8) out.push({ name, data: open(raw, limit - read) })
    else throw new Error(name + ' is compressed in a way Declar can’t read.')
    read += out[out.length - 1].data.length
  }
  return out
}
