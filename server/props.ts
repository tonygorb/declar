// A component's props and variants, read from its source file with react-docgen (MIT, the props reader Storybook uses; the maintainer's
// yes 14 Dec 09:36). Server only. Props fill sc-component's Props section (name, type, default); variants are the first prop
// typed as a union of string literals (TypeScript, Flow or PropTypes.oneOf), else a static `Component.variants = [...]` array,
// with the default from the prop's default value.
import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { builtinResolvers, defaultHandlers, parse, utils, type Documentation } from 'react-docgen'
import { parse as parseCode } from '@babel/parser'
import type { Repo } from '../shared/workspace.ts'
import { readSource } from './tools.ts'

export type Prop = { name: string; type: string; default?: string; required: boolean }
export type ComponentDoc = { props: Prop[]; variants?: { prop?: string; words: string[]; fallback?: string } }

type Handler = (doc: Parameters<typeof defaultHandlers[number]>[0], path: Parameters<typeof defaultHandlers[number]>[1]) => void
// `Button.variants = ['primary', 'secondary']`, a static the default handlers don't read (usability components-7871a2a, 1)
const variantsArray: Handler = (doc, path) => {
  const member = utils.getMemberValuePath(path, 'variants')
  if (!member) return
  const value = utils.resolveToValue(member)
  if (value.isArrayExpression()) doc.set('variants', value.get('elements').filter(e => e.isStringLiteral()).map(e => (e.node as { value: string }).value))
}

const unquote = (text: string) => text.replace(/^['"`](.*)['"`]$/, '$1')
type Raw = { tsType?: { name: string; raw?: string; elements?: { name: string; value?: string }[] }; flowType?: Raw['tsType']; type?: { name: string; value?: unknown; raw?: string }; required?: boolean; defaultValue?: { value: string } }
function typeOf(prop: Raw): string {
  const t = prop.tsType ?? prop.flowType
  if (t) return t.name === 'union' && t.elements?.every(e => e.name === 'literal') ? t.elements.map(e => unquote(e.value ?? '')).join(' · ') : t.raw ?? t.name
  if (prop.type?.name === 'enum' && Array.isArray(prop.type.value)) return (prop.type.value as { value: string }[]).map(v => unquote(v.value)).join(' · ')
  return prop.type?.raw ?? prop.type?.name ?? '—'
}
function wordsOf(prop: Raw): string[] | undefined {
  const t = prop.tsType ?? prop.flowType
  if (t?.name === 'union' && t.elements?.length && t.elements.every(e => e.name === 'literal' && /^['"][\w-]+['"]$/.test(e.value ?? ''))) return t.elements.map(e => unquote(e.value!))
  if (prop.type?.name === 'enum' && Array.isArray(prop.type.value)) { const words = (prop.type.value as { value: string }[]).map(v => v.value); if (words.every(w => /^['"][\w-]+['"]$/.test(w))) return words.map(unquote) }
  return undefined
}

/** The component's own docs from a file's text: the definition named `name`, else the file's only one */
export function docOf(text: string, filename: string, name: string, /** What was read from this same text a moment ago: a file of many parts is read once */ once?: Map<string, Documentation[]>): ComponentDoc | undefined {
  let found = once?.get(text)
  if (!found) try { found = parse(text, { filename, resolver: new builtinResolvers.FindAllDefinitionsResolver(), handlers: [...defaultHandlers, variantsArray], babelOptions: { babelrc: false, configFile: false } }); once?.set(text, found) } catch { once?.set(text, []); return undefined }
  const doc = (found.find(d => (d as { displayName?: string }).displayName === name) ?? (found.length === 1 ? found[0] : undefined)) as (Documentation & { props?: Record<string, Raw>; variants?: string[] }) | undefined
  if (!doc) return undefined
  const entries = Object.entries(doc.props ?? {})
  const props = entries.map(([key, p]) => ({ name: key, type: typeOf(p), required: !!p.required, ...(p.defaultValue ? { default: unquote(p.defaultValue.value) } : {}) }))
  const union = entries.map(([key, p]) => [key, p, wordsOf(p)] as const).find(([, , words]) => words)
  let variants: ComponentDoc['variants']
  if (union) variants = { prop: union[0], words: union[2]!, ...(union[1].defaultValue && union[2]!.includes(unquote(union[1].defaultValue.value)) ? { fallback: unquote(union[1].defaultValue.value) } : {}) }
  else if (doc.variants?.length) { const words = doc.variants; const at = entries.find(([, p]) => p.defaultValue && words.includes(unquote(p.defaultValue.value))); variants = { ...(at ? { prop: at[0], fallback: unquote(at[1].defaultValue!.value) } : {}), words } }
  // A prop backed by a static variants array reads like a union (recheck-93877f4, 1)
  if (variants?.prop && !union) { const prop = props.find(item => item.name === variants!.prop); if (prop && prop.type === '—') prop.type = variants.words.join(' · ') }
  return { props, ...(variants ? { variants } : {}) }
}

/** A component's docs from its source file in the repo (readSource checks it's a source file inside the repo) */
export function componentDoc(repo: Repo, source: string, name: string): ComponentDoc | undefined {
  const read = readSource(repo, source, name)
  if (!/\.(tsx?|jsx?|mjs)$/i.test(read.file)) return undefined
  const text = read.truncated ? readFileSync(resolve(realpathSync(repo.path), read.file), 'utf8') : read.text
  return docOf(text, read.file, name)
}

type Node = { type: string; [key: string]: unknown }
const keyOf = (p: Node) => String((p.key as Node).name ?? (p.key as Node).value)
const objectAt = (node: Node | undefined, key: string) => (node?.type === 'ObjectExpression' ? (node.properties as Node[]).find(p => p.type === 'ObjectProperty' && keyOf(p) === key)?.value : undefined) as Node | undefined
/** The looks a component takes, prop by prop, as its file writes them: cva's (or tailwind-variants') variants with their defaults,
 *  whatever the file's spacing. When a file has several, the one named after the component (badgeVariants for Badge). */
export function choicesOf(text: string, name: string): { prop: string; words: string[]; fallback?: string; /** The name its looks are kept under */ named?: string }[] {
  if (!/\b(cva|tv)\s*\(/.test(text)) return []
  let tree: Node
  try { tree = parseCode(text, { sourceType: 'module', errorRecovery: true, plugins: ['typescript', 'jsx', 'decorators-legacy'] }).program as unknown as Node } catch { return [] }
  const found: { named: string; config: Node }[] = []
  const visit = (node: Node, named: string) => {
    const here = node.type === 'VariableDeclarator' ? String((node.id as Node).name ?? '') : named
    if (node.type === 'CallExpression' && /^(cva|tv)$/.test(String((node.callee as Node).name ?? ''))) {
      const config = (node.arguments as Node[]).find(a => a.type === 'ObjectExpression' && objectAt(a, 'variants'))
      if (config) found.push({ named: here, config })
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'loc' && !key.endsWith('Comments')) for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object' && 'type' in child) visit(child as Node, here)
  }
  visit(tree, '')
  // A file with several parts keeps looks for one of them: a part has only the ones its own code reads
  const body = (tree.body as Node[]).map(node => ({ node, own: (node.declaration as Node | undefined) ?? node })).find(({ own }) => (own.id as Node | undefined)?.name === name || (own.declarations as Node[] | undefined)?.some(d => (d.id as Node).name === name))?.node
  const own = body ? text.slice(body.start as number, body.end as number) : undefined, read = own === undefined ? found : found.filter(f => !f.named || f.named.toLowerCase().replace(/(variants?|styles?|classes)$/, '') === name.toLowerCase() || new RegExp('\\b' + f.named.replace(/\$/g, '\\$') + '\\b').test(own))
  const picked = read.find(f => f.named.toLowerCase().startsWith(name.toLowerCase())) ?? (read.length === 1 ? read[0] : undefined), config = picked?.config
  if (!config) return []
  const usual = objectAt(config, 'defaultVariants')
  return (objectAt(config, 'variants')!.properties as Node[]).filter(p => p.type === 'ObjectProperty' && (p.value as Node).type === 'ObjectExpression').map(p => {
    const fallback = objectAt(usual, keyOf(p))
    return { prop: keyOf(p), ...(picked!.named ? { named: picked!.named } : {}), words: ((p.value as Node).properties as Node[]).filter(q => q.type === 'ObjectProperty').map(keyOf), ...(fallback?.type === 'StringLiteral' ? { fallback: fallback.value as string } : {}) }
  }).filter(choice => choice.words.length > 1 && !choice.words.every(word => /^(true|false)$/.test(word)))
}
