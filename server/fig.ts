// A Figma .fig file (D019): a ZIP that holds canvas.fig, Figma's own binary ("fig-kiwi": a header, then a compressed kiwi
// schema and a compressed message encoded with it). Declar reads it with a small interpreter of the kiwi format
// (github.com/evanw/kiwi, its binary schema and message encoding), never by compiling the schema the file carries into code.
import { inflateRawSync, zstdDecompressSync } from 'node:zlib'
import { unzip } from './zip.ts'

type Field = { name: string; type: number; array: boolean; value: number }
type Definition = { name: string; kind: number; fields: Field[] }
const ENUM = 0, STRUCT = 1, MESSAGE = 2

class Reader {
  offset = 0
  data: Uint8Array
  constructor(data: Uint8Array) { this.data = data }
  byte() { if (this.offset >= this.data.length) throw new Error('The .fig file ends early.'); return this.data[this.offset++] }
  bytes(length: number) { if (this.offset + length > this.data.length) throw new Error('The .fig file ends early.'); const out = this.data.subarray(this.offset, this.offset + length); this.offset += length; return out }
  uint() { let value = 0, shift = 0, byte; do { byte = this.byte(); value |= (byte & 127) << shift; shift += 7 } while (byte & 128 && shift < 35); return value >>> 0 }
  int() { const value = this.uint(); return value & 1 ? ~(value >>> 1) : value >>> 1 }
  uint64() { let value = 0n, shift = 0n, byte; do { byte = this.byte(); value |= BigInt(byte & 127) << shift; shift += 7n } while (byte & 128 && shift < 70n); return value }
  int64() { const value = this.uint64(); return value & 1n ? ~(value >> 1n) : value >> 1n }
  float() {
    const first = this.byte()
    if (!first) return 0
    let bits = first | (this.byte() << 8) | (this.byte() << 16) | (this.byte() << 24)
    bits = (bits << 23) | (bits >>> 9)
    const view = new DataView(new ArrayBuffer(4)); view.setInt32(0, bits); return view.getFloat32(0)
  }
  string() { const start = this.offset; while (this.byte() !== 0) { /* to the terminator */ } return new TextDecoder().decode(this.data.subarray(start, this.offset - 1)) }
}

/** kiwi's binary schema: definitions, each an enum, struct or message with its fields */
function readSchema(data: Uint8Array): Definition[] {
  const read = new Reader(data)
  const count = read.uint()
  const definitions: Definition[] = []
  for (let i = 0; i < count; i++) {
    const name = read.string(), kind = read.byte(), fields: Field[] = []
    for (let n = read.uint(), j = 0; j < n; j++) fields.push({ name: read.string(), type: read.int(), array: !!(read.byte() & 1), value: read.uint() })
    definitions.push({ name, kind, fields })
  }
  for (const definition of definitions) for (const field of definition.fields)
    if (field.type >= definitions.length || field.type < -8) throw new Error('The .fig file’s schema points to a type it doesn’t define.')
  return definitions
}

// What Declar keeps of a node: enough to find the variables, their collections, modes and values. The rest of the document
// (layers, text, vectors, images) is read past, not kept, so a large file isn't held in memory as objects
const kept: Record<string, Set<string>> = {
  Message: new Set(['nodeChanges']),
  NodeChange: new Set(['guid', 'phase', 'parentIndex', 'type', 'name', 'description', 'isPublishable', 'isSoftDeleted', 'sourceLibraryKey', 'sortPosition',
    'variableSetModes', 'variableSetID', 'variableResolvedType', 'variableDataValues', 'variableScopes', 'codeSyntax'])
}

/** Decodes a kiwi message of the root type with the schema, as plain objects (no prototype: keys are the file's) */
function readMessage(definitions: Definition[], data: Uint8Array, root = 'Message') {
  const read = new Reader(data)
  const byName = new Map(definitions.map(definition => [definition.name, definition]))
  const value = (field: Field): unknown => {
    switch (field.type) {
      case -1: return !!read.byte()
      case -2: return read.byte()
      case -3: return read.int()
      case -4: return read.uint()
      case -5: return read.float()
      case -6: return read.string()
      case -7: return read.int64()
      case -8: return read.uint64()
      default: return decode(definitions[field.type])
    }
  }
  const one = (field: Field) => {
    if (!field.array) return value(field)
    const length = read.uint()
    if (field.type === -2) return read.bytes(length)
    const list: unknown[] = []
    for (let i = 0; i < length; i++) list.push(value(field))
    return list
  }
  const decode = (definition: Definition): unknown => {
    if (definition.kind === ENUM) { const n = read.uint(); return definition.fields.find(field => field.value === n)?.name ?? n }
    const out: Record<string, unknown> = Object.create(null)
    if (definition.kind === STRUCT) { for (const field of definition.fields) out[field.name] = one(field); return out }
    if (definition.kind !== MESSAGE) throw new Error('The .fig file’s schema has a kind Declar can’t read.')
    for (;;) {
      const id = read.uint()
      if (id === 0) return out
      const field = definition.fields.find(item => item.value === id)
      if (!field) throw new Error('The .fig file has a field its schema doesn’t name.')
      const value = one(field)
      if (!kept[definition.name] || kept[definition.name].has(field.name)) out[field.name] = value
    }
  }
  const type = byName.get(root)
  if (!type) throw new Error('The .fig file has no ' + root + '.')
  return decode(type) as Record<string, unknown>
}

// The document decompresses to about five times its size (figma/sds: 3.6 MB to 17.8 MB); past this it isn't read
const largest = 512 * 1024 * 1024
const inflate = (chunk: Uint8Array) => {
  try { return chunk[0] === 0x28 && chunk[1] === 0xb5 && chunk[2] === 0x2f && chunk[3] === 0xfd ? zstdDecompressSync(chunk, { maxOutputLength: largest }) : inflateRawSync(chunk, { maxOutputLength: largest }) }
  catch { throw new Error('This .fig file is damaged or larger than Declar reads.') }
}

/** canvas.fig: "fig-kiwi", a version, then length-prefixed chunks (the schema, then the message) */
export function readCanvas(data: Uint8Array) {
  const magic = new TextDecoder().decode(data.subarray(0, 8))
  if (magic !== 'fig-kiwi') throw new Error('This isn’t a Figma file Declar can read.')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const chunks: Uint8Array[] = []
  for (let offset = 12; offset + 4 <= data.length;) {
    const length = view.getUint32(offset, true)
    chunks.push(data.subarray(offset + 4, offset + 4 + length))
    offset += 4 + length
  }
  if (chunks.length < 2) throw new Error('This .fig file has no document.')
  const schema = readSchema(new Uint8Array(inflate(chunks[0])))
  return readMessage(schema, new Uint8Array(inflate(chunks[1])))
}

/** A dropped .fig: the ZIP, its canvas.fig decoded */
export function readFig(file: Uint8Array) {
  // Only the document and its name: the images inside are never inflated
  const entries = unzip(file, 512 * 1024 * 1024, name => name === 'canvas.fig' || name === 'meta.json')
  const canvas = entries.find(entry => entry.name === 'canvas.fig')
  if (!canvas) throw new Error('This .fig file has no canvas.fig inside.')
  const meta = entries.find(entry => entry.name === 'meta.json')
  let name = ''
  try { name = meta ? String(JSON.parse(new TextDecoder().decode(meta.data)).file_name ?? '') : '' } catch { /* the name is optional */ }
  return { name, message: readCanvas(canvas.data) }
}

// ---------- Variables, as Figma's own "Export modes" writes them
type Guid = { sessionID: number; localID: number }
type Node = Record<string, any>
const idOf = (guid: Guid | undefined) => guid ? guid.sessionID + ':' + guid.localID : ''
const byPosition = (a: string | undefined, b: string | undefined) => (a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0
const unsafeKey = new Set(['__proto__', 'constructor', 'prototype'])
const exportType: Record<string, string> = { COLOR: 'color', FLOAT: 'number', STRING: 'string', BOOLEAN: 'boolean' }
const hex = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).padStart(2, '0').toUpperCase()

/** The file's local variables (not deleted, not a library's) as Figma's Export modes files: one per collection and mode,
 *  with the collection named, so the reader of exported files (readFigma) reads a .fig the same way */
export function figVariables(message: Record<string, unknown>) {
  const nodes = (Array.isArray(message.nodeChanges) ? message.nodeChanges : []) as Node[]
  const live = (node: Node) => node.phase !== 'REMOVED' && !node.isSoftDeleted && !node.sourceLibraryKey
  const sets = nodes.filter(node => node.type === 'VARIABLE_SET' && live(node)).sort((a, b) => byPosition(a.parentIndex?.position, b.parentIndex?.position))
  const setIds = new Set(sets.map(set => idOf(set.guid)))
  const vars = nodes.filter(node => node.type === 'VARIABLE' && live(node) && setIds.has(idOf(node.variableSetID?.guid)))
    .sort((a, b) => byPosition(a.sortPosition, b.sortPosition))
  const byId = new Map(vars.map(v => [idOf(v.guid), v]))
  const setOf = new Map(sets.map(set => [idOf(set.guid), set]))
  const modesOf = (set: Node) => [...(set.variableSetModes ?? [])].sort((a: Node, b: Node) => byPosition(a.sortPosition, b.sortPosition)) as Node[]
  const dataIn = (v: Node, mode: string) => (v.variableDataValues?.entries ?? []).find((entry: Node) => idOf(entry.modeID) === mode)?.variableData as Node | undefined
  // An alias's value as the export writes it: the value it resolves to, in the target's mode of the same name, else its first
  const resolve = (v: Node, modeName: string, seen = new Set<string>()): unknown => {
    if (seen.has(idOf(v.guid))) return undefined
    seen.add(idOf(v.guid))
    const set = setOf.get(idOf(v.variableSetID?.guid))!
    const modes = modesOf(set)
    const mode = modes.find(m => m.name === modeName) ?? modes[0]
    const data = mode && dataIn(v, idOf(mode.id))
    const target = data?.value?.alias && byId.get(idOf(data.value.alias.guid))
    return target ? resolve(target, modeName, seen) : plain(v, data)
  }
  const plain = (v: Node, data: Node | undefined): unknown => {
    const value = data?.value ?? {}
    if (v.variableResolvedType === 'COLOR' && value.colorValue) {
      const { r, g, b, a } = value.colorValue
      return { colorSpace: 'srgb', components: [r, g, b], alpha: a, hex: '#' + hex(r) + hex(g) + hex(b) }
    }
    if ('floatValue' in value) return value.floatValue
    if ('textValue' in value) return value.textValue
    if ('boolValue' in value) return value.boolValue
    return undefined
  }
  const files: { name: string; text: string; collection: string }[] = []
  for (const set of sets) {
    for (const mode of modesOf(set)) {
      const root: Node = Object.assign(Object.create(null), { $extensions: { 'com.figma.modeName': mode.name } })
      for (const v of vars.filter(item => idOf(item.variableSetID?.guid) === idOf(set.guid))) {
        const data = dataIn(v, idOf(mode.id))
        const alias = data?.value?.alias ? idOf(data.value.alias.guid) : undefined
        const target = alias ? byId.get(alias) : undefined
        const extensions: Node = { 'com.figma.variableId': 'VariableID:' + idOf(v.guid), 'com.figma.scopes': v.variableScopes ?? ['ALL_SCOPES'] }
        if (v.isPublishable === false) extensions['com.figma.hiddenFromPublishing'] = true
        const web = (v.codeSyntax?.entries ?? []).find((entry: Node) => entry.platform === 'WEB')?.value
        if (typeof web === 'string') extensions['com.figma.codeSyntax'] = { WEB: web }
        let value: unknown
        if (alias) {
          const into = target && setOf.get(idOf(target.variableSetID?.guid))
          extensions['com.figma.aliasData'] = { targetVariableId: 'VariableID:' + alias, targetVariableName: target?.name ?? '', targetVariableSetId: into ? 'VariableCollectionId:' + idOf(into.guid) : '', targetVariableSetName: into?.name ?? '' }
          value = target ? (into === set ? '{' + String(target.name).split('/').join('.') + '}' : resolve(target, mode.name)) : undefined
        } else value = plain(v, data)
        if (value === undefined) continue
        let at = root
        const path = String(v.name).split('/')
        if (path.some(part => unsafeKey.has(part))) continue
        for (const part of path.slice(0, -1)) at = (Object.hasOwn(at, part) ? at[part] : (at[part] = Object.create(null)))
        at[path[path.length - 1]] = { $type: exportType[v.variableResolvedType] ?? 'string', $value: value, ...(v.description ? { $description: v.description } : {}), $extensions: extensions }
      }
      files.push({ name: mode.name + '.tokens.json', text: JSON.stringify(root), collection: set.name })
    }
  }
  return files
}
