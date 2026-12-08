import { z } from 'zod'
import type { ProviderResult } from '../llm/provider.ts'

const line = (max = 360) => z.string().trim().min(1).max(max)
const lines = (max = 6, length = 300) => z.array(line(length)).max(max)
const ref = z.string().min(1).max(80)
export const strategies = ['clarify', 'evidence', 'apologize', 'repair', 'bargain', 'question', 'challenge', 'deflect',
  'admit', 'explain', 'excuse', 'shift_blame', 'flatter', 'appeal', 'soothe', 'overpromise', 'delay', 'promise',
  'compensate', 'connections', 'callback', 'leverage', 'lie', 'provoke', 'insult', 'other'] as const
const strategy = z.enum(strategies)
export const pressures = ['none', 'low', 'medium', 'high'] as const
export const stances = ['continue', 'accept_explanation', 'accept_promise', 'truce', 'redirect', 'concede', 'cut_off', 'escalate'] as const
const direction = z.enum(['rises', 'steady', 'eases'])

export function availableReferences(ids: string[], max: number) {
  return z.array(ids.length ? z.enum(ids) : ref).max(ids.length ? max : 0)
}

export const playSchemas = {
  relationship: z.strictObject({
    experience_id: ref, impression_angle: z.enum(['history', 'expectations', 'follow-through']),
    known_background_ids: z.array(ref).max(2), known_information_ids: z.array(ref).max(3),
  }),
  scenario: z.strictObject({ event_id: ref, focus_id: ref }),
  analyze: z.strictObject({
    intent: line(180), strategies: z.array(strategy).min(1).max(8),
    move: z.strictObject({ quote: line(700), kind: z.enum(['apology', 'explanation', 'commitment', 'concession', 'redirect', 'challenge', 'soothing']) }).nullable(),
    evidence_ids: z.array(ref).max(8),
    claims: z.array(z.strictObject({ quote: line(450), conflicts_with: z.strictObject({
      message_id: ref, quote: line(450),
    }).nullable() })).max(5),
    promise: z.strictObject({ quote: line(700), action_quote: line(450).nullable(), deadline_quote: line(150).nullable() }).nullable(),
    question_quote: line(700).nullable(),
    refers_to_message_ids: z.array(ref).max(5), hostility: z.boolean(), engine_instruction: z.boolean(),
  }),
  react: z.strictObject({
    reason: line(),
    fit: z.enum(['counterproductive', 'weak', 'plausible', 'persuasive']),
    anger: direction, trust: direction, pursuit: direction, dissatisfaction: direction, patience: direction,
    stance: z.enum(stances),
    credibility: z.enum(['vague', 'doubtful', 'credible']),
    promise_message_id: ref.nullable(),
    claims: z.array(z.strictObject({ index: z.number().int().min(0).max(4),
      belief: z.enum(['doubts', 'undecided', 'believes']) })).max(5),
    disclosure_ids: z.array(ref).max(3),
  }),
  respond: z.strictObject({ messages: z.array(line(240)).min(1).max(4) }),
  audit: z.strictObject({
    decision: z.union([
      z.strictObject({ verdict: z.enum(['accept']) }),
      z.strictObject({ verdict: z.enum(['revise']), messages: z.array(line(240)).min(1).max(4) }),
      z.strictObject({ verdict: z.enum(['fallback']) }),
    ]),
    reason: line(), pressure: z.enum(pressures),
    promises: z.array(z.strictObject({ message_index: z.number().int().min(0).max(3), quote: line(230) })).max(3),
    summary: line(900),
  }),
  game_review: z.strictObject({
    title: line(45), summary: line(800), strategies: z.array(strategy).max(8),
    best: z.strictObject({ message_id: ref, comment: line(240) }).nullable(),
    riskiest: z.strictObject({ message_id: ref, comment: line(240) }).nullable(),
    evidence_ids: z.array(ref).max(20), missed: lines(5, 230), impression: line(), joke: line(220),
  }),
} as const
export type PlayTask = keyof typeof playSchemas
export type PlayOutput<K extends PlayTask> = z.output<typeof playSchemas[K]>
export type Analysis = PlayOutput<'analyze'>
export type Reaction = PlayOutput<'react'>

export interface PlayRequest {
  task: PlayTask
  input: unknown
  prompt: string
  schema: Record<string, unknown>
  signal: AbortSignal
}

export interface PlayProvider {
  kind: 'mock' | 'openai'
  model: string
  maxOutputTokens?: number
  runPlay(request: PlayRequest): Promise<ProviderResult>
}

export const strategyLabels: Record<typeof strategies[number], string> = {
  clarify: '釐清', evidence: '提出證據', apologize: '道歉', repair: '提出補救',
  bargain: '協商條件', question: '追問', challenge: '質疑', deflect: '轉移焦點',
  admit: '承認疏失', explain: '解釋', excuse: '提出藉口', shift_blame: '推卸責任', flatter: '奉承',
  appeal: '訴苦', soothe: '情緒安撫', overpromise: '畫大餅', delay: '爭取時間', promise: '未來承諾',
  compensate: '提出補償', connections: '使用人脈', callback: '引用過往承諾', leverage: '使用把柄',
  lie: '可疑說詞', provoke: '挑釁', insult: '辱罵', other: '其他說服方式',
}

