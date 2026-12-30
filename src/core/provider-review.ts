/** Validation of a provider-switch review report, the one report a Feishu card may carry. */

/**
 * The four sections a provider-switch review reports, in the order it must report them, with the tables each renders.
 * A section renders what it has: the employee entry's 合规 section is the manual ZDR lookup guide without a table, the
 * other three are left out when they have no data, and 量级 carries the client profile, the supplier capacity table, or
 * both.
 */
export const REVIEW_SECTIONS = [['合规', [0, 1]], ['量级', [1, 2]], ['质量、兼容性', [1]], ['过往供应商配置', [1]]] as const
/** The most tables a complete review renders. */
export const REVIEW_TABLES = 5
interface Heading { title: string; at: number }
const headings = (text: string): Heading[] => text.split(/\r?\n/).flatMap((line, at) => {
  const title = /^##\s+(.+?)\s*$/.exec(line)?.[1]
  return title ? [{ title, at }] : []
})
const tables = (lines: string[], from: number, to: number): number => lines.slice(from, to)
  .filter(line => /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line)).length

/**
 * Why `text` is not a provider-switch review, or `undefined` when it is one: 合规 comes first, every section appears at
 * most once and in order, and each carries the tables it renders. The sections after 合规 may be absent because a card
 * reports only what had data, so an entry whose profile, capacity or history could not be read is still complete.
 */
export function providerReviewProblem(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const found = headings(text)
  // Order and uniqueness first: a section out of place is named as such, not by another section's table count.
  let previous = -1
  for (const [title] of REVIEW_SECTIONS) {
    const at = found.findIndex(item => item.title === title)
    if (at < 0) {
      if (title === '合规') return '缺少「合规」部分'
      continue
    }
    if (found.filter(item => item.title === title).length > 1) return `「${title}」出现多次`
    if (at <= previous) return `「${title}」未按顺序出现`
    previous = at
  }
  let total = 0
  for (const [title, expected] of REVIEW_SECTIONS) {
    const at = found.findIndex(item => item.title === title)
    if (at < 0) continue
    const start = found[at]!.at
    const count = tables(lines, start + 1, found.find(item => item.at > start)?.at ?? lines.length)
    if (!(expected as readonly number[]).includes(count)) return `「${title}」应当有 ${expected.join(' 或 ')} 张表，实际 ${count} 张`
    total += count
  }
  if (total > REVIEW_TABLES) return `有 ${total} 张表，完整评审最多 ${REVIEW_TABLES} 张`
  return undefined
}
