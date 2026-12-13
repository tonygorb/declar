// Runs in the JS tokens sandbox (D097): imports one package entry and prints its exported plain objects as JSON, every leaf
// that is a string or a number, by its path. No getter is called, no function or class is run, nothing is written.
import { pathToFileURL } from 'node:url'

const entry = process.argv[2]
const out = {}
const plain = value => { if (!value || typeof value !== 'object' || Array.isArray(value)) return false; const proto = Object.getPrototypeOf(value); return proto === Object.prototype || proto === null }
function walk(value, path, into, seen) {
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) { into[path] = value; return }
  if (!plain(value) || seen.has(value)) return
  seen.add(value)
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const described = Object.getOwnPropertyDescriptor(value, key)
    if (!described || !('value' in described)) continue
    walk(described.value, path ? path + '.' + key : key, into, seen)
  }
}
try {
  const loaded = await import(pathToFileURL(entry).href)
  // A CommonJS entry arrives as its default export; its own names are the exports
  const names = Object.keys(loaded).filter(name => name !== 'default' && name !== 'module.exports')
  const source = names.length ? loaded : (plain(loaded.default) ? loaded.default : {})
  for (const name of Object.keys(source)) {
    const described = Object.getOwnPropertyDescriptor(source, name)
    const value = described && 'value' in described ? described.value : source[name]
    const leaves = {}
    walk(value, '', leaves, new Set())
    if (Object.keys(leaves).length) out[name] = leaves
  }
  process.stdout.write(JSON.stringify({ exports: out }))
} catch (error) {
  process.stdout.write(JSON.stringify({ error: String(error && error.message || error).split('\n')[0] }))
}
