/** A provider-switch review reaches the original request thread as one Feishu card, outside the IM word limit. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { providerReviewProblem } from '../src/core/index.ts'
import { Commands } from '../src/infra/commands.ts'
import { IM_WORDS } from '../src/infra/text.ts'
import { markdownCard } from '../src/sources/feishu-card.ts'
import { feishu, startRuntime, type Host } from './fixtures/host.ts'

let h: Host
beforeEach(async () => { h = await startRuntime() })
afterEach(async () => { await h.stop() })
/** The Skill's own renderer output for synthetic data: four sections, five tables (volume has two). */
const review = readFileSync(join(import.meta.dirname, 'fixtures', 'provider-review.md'), 'utf8')
const without = (section: string) => review.replace(new RegExp(`## ${section}[\\s\\S]*?(?=\\n## |\\n是否变更)`), '')
const lark = () => vi.mocked(Commands.prototype.lark)
const cardCalls = () => lark().mock.calls.filter(([args]) => args.includes('--msg-type'))
async function at(ms: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms })
  try { await h.runtime.pump(); await h.runtime.sendReplies() } finally { vi.useRealTimers() }
}

it('renders the renderer output as a card with its four sections and all five tables', () => {
  expect(providerReviewProblem(review)).toBeUndefined()
  const card = markdownCard(review) as { schema: string; header: { title: { content: string } }; body: { elements: { tag: string; content?: string }[] } }
  expect(card.schema).toBe('2.0')
  expect(card.header.title.content).toBe('模型供应商变更清单')
  expect(card.body.elements.filter(element => element.tag === 'table')).toHaveLength(5)
  const flow = card.body.elements.filter(element => element.tag === 'markdown').map(element => element.content).join('\n')
  for (const section of ['合规', '量级', '质量、兼容性', '过往供应商配置']) expect(flow).toContain(section)
  expect(JSON.stringify(card)).toContain('24h')
  expect(JSON.stringify(card)).toContain('30d')
})

it('refuses a report without a compliance section or with out-of-order sections before recording anything', async () => {
  const { ticket, sessionId } = await h.acceptedTicket(feishu('1', '@bot 评估供应商变更'))
  expect(providerReviewProblem(without('合规'))).toMatch(/缺少「合规」/)
  // A card reports only what had data, so a section with none is left out and the review is still complete.
  expect(providerReviewProblem(without('质量、兼容性'))).toBeUndefined()
  const swapped = review.replace('## 合规', '## TEMP').replace('## 量级', '## 合规').replace('## TEMP', '## 量级')
  expect(providerReviewProblem(swapped)).toMatch(/「量级」未按顺序出现/)
  await expect(h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: without('合规'), card: 'provider-switch-review' }))
    .rejects.toThrow(/缺少「合规」/)
  expect(h.runtime.store.tickets.get(ticket.id)!.ended).toBeUndefined()
  expect(cardCalls()).toHaveLength(0)
})

it('sends only an explicitly submitted review as a card, never an ordinary table report or reply', async () => {
  const { sessionId } = await h.acceptedTicket(feishu('1', '@bot 评估供应商变更'))
  lark().mockClear()
  const result = await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: review, card: 'provider-switch-review' }) as { card?: string }
  expect(result.card).toBe('pending')
  await h.runtime.sendReplies()
  expect(cardCalls()).toHaveLength(1)
  const args = cardCalls()[0]![0]
  expect(args[args.indexOf('--message-id') + 1]).toBe('om_1')
  expect(args).toContain('--reply-in-thread')
  expect(args[args.indexOf('--msg-type') + 1]).toBe('interactive')
  expect(args).not.toContain('--markdown')
  expect(JSON.parse(String(args[args.indexOf('--content') + 1]))).toMatchObject({ schema: '2.0' })

  const plain = await h.acceptedTicket(feishu('2', '@bot 另一个改动'))
  lark().mockClear()
  expect(await h.runTool(plain.sessionId, 'orchestrator_report', { state: 'ready', summary: review })).not.toHaveProperty('card')
  await h.runtime.sendReplies()
  expect(cardCalls()).toHaveLength(0)
  await expect(h.runTool(h.runtime.masterId, 'orchestrator_reply', { ticket_id: plain.ticket.id, purpose: 'result', text: review }))
    .rejects.toThrow(`maximum is ${IM_WORDS}`)
})

it('deduplicates the same review submitted twice and retries a failed send once', async () => {
  const { ticket } = await h.acceptedTicket(feishu('1', '@bot 评估供应商变更'))
  lark().mockClear()
  expect(h.runtime.engine.reportCard(ticket.id, review)).toBe('pending')
  expect(h.runtime.engine.reportCard(ticket.id, review)).toBe('pending')
  await h.runtime.sendReplies()
  expect(cardCalls()).toHaveLength(1)

  const failed = await h.acceptedTicket(feishu('2', '@bot 第二个'))
  lark().mockClear()
  lark().mockRejectedValueOnce(new Error('lark down'))
  expect(h.runtime.engine.reportCard(failed.ticket.id, review)).toBe('pending')
  await h.runtime.sendReplies()
  expect(cardCalls()).toHaveLength(1)
  await at(5000)
  expect(cardCalls()).toHaveLength(2)
})

it('accepts the employee entry card: a manual ZDR guide and only the tables that had data', () => {
  const guide = '## 合规\n\n> 请在飞书 [provider_ZDR合同1221](https://example.feishu.cn/wiki/x?sheet=y) 中手动查询供应商的 ZDR 状态。'
  const tables = (count: number) => Array.from({ length: count }, () => '| a | b |\n| --- | --- |\n| 1 | 2 |').join('\n\n')
  const section = (title: string, count: number) => `## ${title}\n\n${tables(count)}`
  const card = (...sections: string[]) => ['# 模型供应商变更清单', '', guide, '', ...sections, '',
    '是否变更及变更范围由负责人决定.', ''].join('\n')
  expect(providerReviewProblem(card(section('量级', 2), section('质量、兼容性', 1), section('过往供应商配置', 1)))).toBeUndefined()
  // Capacity or profile data alone keeps 量级 at one table, and a section with nothing to show is left out entirely.
  expect(providerReviewProblem(card(section('量级', 1), section('质量、兼容性', 1)))).toBeUndefined()
  // The card the entry renders when nothing had data: the manual guide and the closing line only.
  expect(providerReviewProblem(card())).toBeUndefined()
  expect(providerReviewProblem(card().replace(guide, ''))).toMatch(/缺少「合规」/)
  expect(providerReviewProblem(card(section('合规', 0)))).toMatch(/「合规」出现多次/)
  const outOfOrder = ['# 模型供应商变更清单', '', section('量级', 1), '', '## 合规', '', '> 请手动查询 ZDR 状态', ''].join('\n')
  expect(providerReviewProblem(outOfOrder)).toMatch(/「量级」未按顺序出现/)
})
