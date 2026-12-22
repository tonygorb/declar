// The lines of a file's code edits as a diff shows them, each with its number before (a) and after (b)
export type CodeEdit = { line: number; before: string; after: string }
export type DiffLine = { a?: number; b?: number; mark: '+' | '-' | ' '; text: string }

/** An edit's lines that really change: an edit that adds a line after one keeps that one as it reads, so it isn't shown as
 *  removed and added again (test round 9, Mo: "- --radius: 0.6rem;" then "+ --radius: 0.6rem;") */
const changedLines = (e: { before: string; after: string }) => {
  const before = e.before.split('\n'), after = e.after.split('\n')
  let top = 0, end = 0
  while (top < before.length && top < after.length && before[top] === after[top]) top++
  while (end < before.length - top && end < after.length - top && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { before, after, top, end }
}
/** How many lines the edits add and take away: [added, removed] */
export const lineCount = (edits: { before: string; after: string }[]) => edits.map(changedLines).reduce(([a, r], e) => [a + e.after.length - e.top - e.end, r + e.before.length - e.top - e.end], [0, 0])
/** One list per edit, in the edits' order: each line it reads now, then each it reads after. Takes all of a file's edits: the lines
 *  that earlier ones add or take away move the later ones, as codeContext in server/store.ts counts them */
export function diffLines(edits: CodeEdit[]): DiffLine[][] {
  const to = new Map<CodeEdit, number>()
  let shift = 0
  for (const edit of [...edits].sort((a, b) => a.line - b.line)) {
    to.set(edit, edit.line + shift)
    shift += edit.after.split('\n').length - edit.before.split('\n').length
  }
  return edits.map(edit => {
    const { before, after, top, end } = changedLines(edit), at = to.get(edit)!
    const same = (i: number, j: number): DiffLine => ({ a: edit.line + i, b: at + j, mark: ' ', text: before[i] })
    return [
      ...before.slice(0, top).map((_, i) => same(i, i)),
      ...before.slice(top, before.length - end).map((text, i): DiffLine => ({ a: edit.line + top + i, mark: '-', text })),
      ...after.slice(top, after.length - end).map((text, i): DiffLine => ({ b: at + top + i, mark: '+', text })),
      ...before.slice(before.length - end).map((_, i) => same(before.length - end + i, after.length - end + i))]
  })
}
export type Around<L = { a: number }> = { above?: L; below?: L }
/** The unchanged line above and below each edit, once each and in the file's order: two edits side by side shared theirs, and one's
 *  line below was the other's own changed line (22 Dec, Scira: 449, 450, 449, 450). `edits` come sorted by line */
export function nearby<L extends { a: number }>(edits: { line: number; before: string }[], around: (Around<L> | undefined)[]): Around<L>[] {
  let shown = 0
  return edits.map((edit, i) => {
    const { above, below } = around[i] ?? {}, last = edit.line + edit.before.split('\n').length - 1, next = edits[i + 1]?.line ?? Infinity
    const out = { ...(above && above.a > shown ? { above } : {}), ...(below && below.a < next ? { below } : {}) }
    shown = out.below ? out.below.a : last
    return out
  })
}
