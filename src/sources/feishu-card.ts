/** Feishu Card 2.0 rendering of a structured Markdown report, with each Markdown table as a native table. */

/** One Markdown table: its header cells and body rows, already trimmed. */
interface Table { header: string[]; rows: string[][] }
type Block = { kind: 'text'; lines: string[] } | { kind: 'table'; table: Table }

const separator = (cells: string[]): boolean => cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell))
const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())

/** Splits a Markdown report into prose blocks and tables, so a table never shares an element with its heading. */
function blocks(text: string): Block[] {
  const lines = text.split(/\r?\n/)
  const out: Block[] = []
  let prose: string[] | undefined
  const flush = () => { if (prose?.join('\n').trim()) out.push({ kind: 'text', lines: prose }); prose = undefined }
  for (let at = 0; at < lines.length;) {
    if (!(lines[at] ?? '').trim().startsWith('|')) { (prose ??= []).push(lines[at++] ?? ''); continue }
    const raw: string[] = []
    while (at < lines.length && (lines[at] ?? '').trim().startsWith('|')) raw.push(lines[at++] ?? '')
    const parsed = raw.map(cells).filter(row => row.length > 1)
    const header = parsed[0]
    if (parsed.length < 2 || !header || !separator(parsed[1] ?? [])) { (prose ??= []).push(...raw); continue }
    flush()
    out.push({ kind: 'table', table: { header, rows: parsed.slice(2) } })
  }
  flush()
  return out
}

/** A card table element; `lark_md` keeps links and emphasis inside cells (a card allows at most five tables). */
function tableElement(table: Table): Record<string, unknown> {
  const width = Math.max(table.header.length, ...table.rows.map(row => row.length))
  const name = (at: number) => `c${at}`
  const columns = Array.from({ length: width }, (_, at) => ({
    name: name(at), display_name: table.header[at] || `列${at + 1}`, data_type: 'lark_md', horizontal_align: 'left', width: 'auto',
  }))
  const rows = table.rows.map(row => Object.fromEntries(Array.from({ length: width }, (_, at) => [name(at), row[at] ?? ''])))
  return { tag: 'table', page_size: 10, row_height: 'auto', freeze_first_column: false, columns, rows }
}

/**
 * Renders a structured Markdown report as a Feishu Card 2.0: the first `#` heading becomes the card title, prose stays
 * Markdown in a markdown element, and every Markdown table becomes a native table. A table beyond the card's five-table
 * limit is kept as Markdown text rather than dropped.
 */
export function markdownCard(text: string): Record<string, unknown> {
  const titleLine = text.split(/\r?\n/).find(line => /^#\s/.test(line))
  const title = titleLine ? /^#\s+(.*)$/.exec(titleLine)?.[1] : undefined
  const elements: Record<string, unknown>[] = []
  let tables = 0
  for (const block of blocks(text)) {
    if (block.kind === 'table') {
      if (tables < 5) { elements.push(tableElement(block.table)); tables++ }
      else elements.push({ tag: 'markdown', content: [block.table.header, ['---'], ...block.table.rows].map(row => `| ${row.join(' | ')} |`).join('\n') })
      continue
    }
    const content = block.lines.filter(line => line !== titleLine).join('\n').trim()
    if (content) elements.push({ tag: 'markdown', content })
  }
  return {
    schema: '2.0',
    config: { update_multi: true, width_mode: 'fill', ...title ? { summary: { content: title } } : {} },
    ...title ? { header: { title: { tag: 'plain_text', content: title }, template: 'blue' } } : {},
    body: { direction: 'vertical', padding: '12px 12px 20px 12px', elements },
  }
}
