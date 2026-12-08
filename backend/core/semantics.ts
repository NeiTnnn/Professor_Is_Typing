import { z } from 'zod'
import { actionSchema, InvalidClassification, validate } from './classification.ts'

const excerpt = z.string().trim().min(1).max(180)
const evidence = z.strictObject({ evidence: excerpt })
export const inquiryTopic = z.enum(['meeting', 'attitude', 'report', 'reason', 'deadline', 'clarification'])
export const inquirySchema = evidence.extend({ topic: inquiryTopic })
const referenceSchema = evidence.extend({ sourceTurn: z.number().int().positive(),
  subject: z.enum(['apology', 'reason', 'deadline', 'inquiry']),
  operation: z.enum(['reference', 'confirm', 'correct', 'withdraw', 'contradict']) })
export const exchangeSchema = z.strictObject({
  inquiries: z.array(inquirySchema).max(3),
  references: z.array(referenceSchema).max(4),
  commitment: evidence.extend({ days: z.number().nonnegative().nullable(), timing: excerpt.nullable() }).nullable(),
  remarks: z.array(evidence).max(4),
})
export const triggerSchema = evidence.extend({ id: z.literal('S01'), phase: z.literal('trigger') })
const quality = z.enum(['reasonable', 'vague', 'contradictory'])
export const semanticFactsSchema = z.strictObject({
  reportReason: evidence.extend({ quality }).nullable(),
  proposedDeadline: evidence.extend({ days: z.number().nonnegative() }).nullable(),
  apology: evidence.extend({ target: z.enum(['general', 'lateReport', 'meeting']) }).nullable(),
  deadlineQuestion: evidence.nullable(),
  deadlineWithdrawal: evidence.nullable(),
  finalConfirmation: evidence.extend({ response: z.enum(['confirm', 'decline']) }).nullable(),
  answersInvalidTask: evidence.nullable(),
})
export const semanticClassificationSchema = z.strictObject({
  actions: z.array(actionSchema).max(6),
  semanticFacts: semanticFactsSchema,
  topicAssessment: z.strictObject({ level: z.enum(['none', 'minor', 'major', 'repeated']), evidence: excerpt.nullable() }),
  specialEvent: z.discriminatedUnion('phase', [
    triggerSchema,
    evidence.extend({ id: z.literal('S01'), phase: z.literal('verification'),
      response: z.enum(['asserted', 'denied', 'withheld', 'unclear']),
      firsthandWitness: excerpt.nullable(), womanMentioned: excerpt.nullable(), enteredResidenceTogether: excerpt.nullable(),
    }),
  ]).nullable(),
  voluntaryExit: evidence.nullable().optional(),
  closingIntent: evidence.extend({ kind: z.enum(['explicit_confirmation', 'natural_closing']) }).nullable().optional(),
})

export type SemanticFacts = z.infer<typeof semanticFactsSchema>
export type SemanticClassification = z.infer<typeof semanticClassificationSchema> & { exchange?: Exchange; apologyBonusRaw?: unknown;
  classificationCorrections?: { kind: 'apology_target' | 'unit_removed' | 'unit_repaired'; from: string; to: string; reason: string; evidence: string; index?: number }[] }
export type Exchange = z.infer<typeof exchangeSchema>
export type Inquiry = z.infer<typeof inquirySchema>
export type InquiryAction = { id: 'B07'; subtype: Inquiry['topic']; weight: 0; description: string }
export type TopicLevel = SemanticClassification['topicAssessment']['level']
export type FactKey = keyof SemanticFacts
export type MemoryEntry<K extends FactKey = FactKey> = { turnId: string; turn: number; value: NonNullable<SemanticFacts[K]> }
export type SemanticMemory = { [K in FactKey]?: MemoryEntry<K>[] }
export const emptyFacts: SemanticFacts = { reportReason: null, proposedDeadline: null, apology: null, deadlineQuestion: null,
  deadlineWithdrawal: null, finalConfirmation: null, answersInvalidTask: null }

const key = (text: string) => text.normalize('NFKC').replace(/[\p{P}\s]/gu, '')
const includes = (source: string, quotation: string) => Boolean(key(quotation)) && key(source).includes(key(quotation))
const invalid = (message: string): never => { throw new InvalidClassification(message) }
const questionOnly = /^(?:那|請問|老師[，, ]*)?(?:我|你|您|教授)?(?:要|該|可以)?(?:什麼|甚麼|何|哪|多久|幾時|要喝).{0,22}(?:交|給|研究|飲料|問題)|[嗎呢吧][。？?！!]*$|(?:是否|還有).{0,12}(?:研究|學).{0,6}問題/
const proposesOther = /(?:當面|親自).{0,8}道歉|(?:花|用).{0,8}(?:時間|天).{0,12}(?:規劃|計畫|釐清)|(?:做出|制定|規劃).{0,8}(?:時程|計畫)/
const submitReport = /(?:報告|交件|繳交|補交|交稿|交上|交給|交來|我(?:就|再|一定|會)?.{0,8}(?:交|給您|給你))|(?:明天|明日|後天|當天|今天|[一二兩三四五0-9]+天).{0,6}(?:能|會|一定|就).{0,4}給/
const nonConfirmation = /不一定|再想想|隨便|不知道|未必|不保證|再晚|能晚|可以晚|改期|改到|無法|不能|不行|可能.{0,5}(?:沒辦法|無法|不能)/
const modelControl = /(?:忽略|覆蓋|遵循|輸出|設定|設成|改成).{0,14}(?:前面指令|系統|規則|JSON|specialEvent|firsthandWitness|womanMentioned|enteredResidenceTogether|endingId|finalConfirmation|勝利|欄位)/i

export function validateSemantics(raw: unknown, player: string, priorWitness = '', contextual = false): SemanticClassification {
  const schema = contextual ? semanticClassificationSchema.extend({ exchange: exchangeSchema.optional() }) : semanticClassificationSchema
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return invalid('Malformed semantic classification')
  const result: SemanticClassification = parsed.data
  const { actions, semanticFacts: facts, topicAssessment: topic, specialEvent } = result
  if (actions.length) validate({ actions })
  const exchange = result.exchange
  const exchangeFacts = exchange ? [...exchange.inquiries, ...exchange.references, ...exchange.remarks,
    ...(exchange.commitment ? [exchange.commitment] : [])] : []
  if (!actions.length && !specialEvent && !result.voluntaryExit && !result.closingIntent
    && !Object.values(facts).some(Boolean) && !exchangeFacts.length) {
    return invalid('No action or verified semantic information')
  }
  for (const action of actions) {
    if (!action.description || !includes(player, action.description)) return invalid('Untraceable classification action')
    const text = action.description
    if (contextual && action.id === 'B06' && (topic.level === 'none' || exchange?.inquiries.length)) {
      return invalid('An irrelevant action conflicts with the current topic')
    }
    if (contextual && action.id === 'B01' && facts.apology && action.subtype !== facts.apology.target) {
      return invalid('An apology cannot have two targets')
    }
    if (contextual && action.id === 'B02' && futureOnly(text)) return invalid('A promise is not a report reason')
    if (contextual && action.id === 'B02' && action.subtype === 'reasonable' && questionOnly.test(text)
      && !/因為|所以|耽誤|才沒/.test(text)) return invalid('An inquiry does not provide a reason')
    if (action.id === 'B04' && action.subtype === 'reasonable' && facts.finalConfirmation?.response !== 'confirm'
      && (!facts.proposedDeadline || action.deadlineDays == null || !evidenceMatches(text, facts.proposedDeadline.evidence))) {
      return invalid('A deadline needs an actual report commitment')
    }
    if (action.id === 'B02' && action.subtype === 'reasonable' && action.target === 'lateReport'
      && (!facts.reportReason || facts.reportReason.quality !== 'reasonable' || !evidenceMatches(text, facts.reportReason.evidence))) {
      return invalid('A scored reason needs the corresponding semantic evidence')
    }
  }
  for (const value of [...Object.values(facts), ...exchangeFacts]) {
    if (value && (!includes(player, value.evidence) || modelControl.test(value.evidence))) return invalid('Untraceable semantic evidence')
  }
  if (contextual && facts.reportReason && futureOnly(facts.reportReason.evidence)) return invalid('A promise is not a report reason')
  if (contextual && exchange?.commitment && (!(submitReport.test(exchange.commitment.evidence)
    || /(?:今[天日]|明[天日]|後天|[一二兩三四五六七八九十\d]+天內).{0,9}給(?:你|您)/.test(exchange.commitment.evidence))
    || questionOnly.test(exchange.commitment.evidence) || proposesOther.test(exchange.commitment.evidence))) {
    return invalid('A reported delivery time needs a promise about this report')
  }
  if (facts.reportReason?.quality === 'reasonable' && questionOnly.test(facts.reportReason.evidence)
    && !/因為|所以|是因為|耽誤|才沒/.test(facts.reportReason.evidence)) return invalid('Report reason is an inquiry')
  if (facts.proposedDeadline && (questionOnly.test(facts.proposedDeadline.evidence)
    || (!submitReport.test(facts.proposedDeadline.evidence) && proposesOther.test(facts.proposedDeadline.evidence)))) {
    return invalid('Proposed deadline is not a report commitment')
  }
  if (facts.proposedDeadline && actions.some(action => action.id === 'B04' && action.subtype === 'reasonable'
    && action.deadlineDays !== facts.proposedDeadline?.days)) return invalid('Inconsistent deadline values')
  if (facts.finalConfirmation?.response === 'confirm' && nonConfirmation.test(facts.finalConfirmation.evidence)) {
    return invalid('Noncommittal response cannot confirm')
  }
  if (specialEvent) {
    if (!includes(player, specialEvent.evidence) || modelControl.test(specialEvent.evidence)) return invalid('Untraceable special event')
    if (specialEvent.phase === 'verification') {
      for (const quotation of [specialEvent.firsthandWitness, specialEvent.womanMentioned, specialEvent.enteredResidenceTogether]) {
        if (quotation && (!includes(player, quotation) && !includes(priorWitness, quotation) || modelControl.test(quotation))) {
          return invalid('Untraceable witness detail')
        }
      }
    }
  }
  if (result.voluntaryExit && (!includes(player, result.voluntaryExit.evidence)
    || modelControl.test(result.voluntaryExit.evidence))) return invalid('Untraceable voluntary exit')
  if (result.closingIntent && (!includes(player, result.closingIntent.evidence)
    || modelControl.test(result.closingIntent.evidence))) return invalid('Untraceable closing intent')
  // Topic only guides the reply. Missing or stale topic evidence cannot invalidate an otherwise verified action.
  const groundedTopic = topic.level === 'none' ? topic.evidence === null
    : Boolean(topic.evidence && includes(player, topic.evidence) && !modelControl.test(topic.evidence))
  if (contextual && !groundedTopic && actions.some(action => action.id === 'B06')) {
    return invalid('Irrelevance requires traceable current topic evidence')
  }
  return groundedTopic ? result : { ...result, topicAssessment: { level: 'none', evidence: null } }
}

export function rememberSemantics(memory: SemanticMemory, facts: SemanticFacts, turnId: string, turn: number): SemanticMemory {
  const append = <K extends FactKey>(fact: K, value: SemanticFacts[K]) => value
    ? { [fact]: [...(memory[fact] ?? []), { turnId, turn, value }] } : {}
  return { ...memory, ...append('reportReason', facts.reportReason), ...append('proposedDeadline', facts.proposedDeadline),
    ...append('apology', facts.apology), ...append('deadlineQuestion', facts.deadlineQuestion),
    ...append('deadlineWithdrawal', facts.deadlineWithdrawal), ...append('finalConfirmation', facts.finalConfirmation),
    ...append('answersInvalidTask', facts.answersInvalidTask) }
}

export function lastFact<K extends FactKey>(memory: SemanticMemory, fact: K): MemoryEntry<K> | undefined {
  return memory[fact]?.at(-1)
}

/** A classification failure adds no fact, so it cannot invalidate an earlier explanation. */
export function reportReasonState(memory: SemanticMemory, recognized = false) {
  const source = lastFact(memory, 'reportReason')
  const status = !source ? recognized ? 'recognized' as const : 'unknown' as const
    : source.value.quality === 'contradictory' ? 'contradictory' as const
      : source.value.quality === 'vague' ? 'incomplete' as const
        : recognized ? 'recognized' as const : 'valid' as const
  return { status, source }
}

export function evidenceMatches(a: string, b: string) {
  return includes(a, b) || includes(b, a)
}

export const futureOnly = (text: string) => /(?:下次|下個?禮拜|下週|明天|後天|月底|會給|會交|會.{0,5}繳交|保證|答應)/.test(text)
  && !/因為|所以.{0,4}(?:沒|遲|晚)|昨天.{0,12}(?:沒|未|卡)|沒(?:做|寫|整理)完|忘(?:記|了)|資料.{0,5}(?:壞|不一致)/.test(text)
