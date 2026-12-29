/** Validation of a provider-switch review report, the one report a Feishu card may carry. */

/** The four sections a provider-switch review reports, in the order it must report them. */
export const REVIEW_SECTIONS = ['合规', '量级', '质量、兼容性', '过往供应商配置'] as const
/** The renderer's tables: one per section, and two in the volume section. */
export const REVIEW_TABLES = 5
const headings = (text: string): string[] => text.split(/\r?\n/).flatMap(line => /^##\s+(.+?)\s*$/.exec(line)?.[1] ?? [])
const tables = (text: string): number => text.split(/\r?\n/)
  .filter(line => /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line)).length

/**
 * Why `text` is not a complete provider-switch review, or `undefined` when it is one: each of the four sections appears
 * once, in order, and the report carries the renderer's five Markdown tables.
 */
export function providerReviewProblem(text: string): string | undefined {
  const found = headings(text)
  let previous = -1
  for (const section of REVIEW_SECTIONS) {
    const at = found.indexOf(section)
    if (at < 0) return `缺少「${section}」部分`
    if (found.indexOf(section, at + 1) >= 0) return `「${section}」出现多次`
    if (at <= previous) return `「${section}」未按顺序出现`
    previous = at
  }
  const count = tables(text)
  if (count < REVIEW_TABLES) return `只有 ${count} 张表，完整评审需要 ${REVIEW_TABLES} 张`
  return undefined
}
