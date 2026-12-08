import { z } from 'zod'
import type { Action } from './classification.ts'
import { InvalidClassification } from './classification.ts'
import { emptyFacts, evidenceMatches, exchangeSchema, inquirySchema, validateSemantics } from './semantics.ts'
import type { SemanticClassification } from './semantics.ts'
import type { ClassificationContext } from './conversation.ts'

const quote = z.string().trim().min(1).max(120)
const span = { evidence: quote }
const scored = { ...span, weight: z.number().nonnegative() }
const unit = z.discriminatedUnion('kind', [
  z.strictObject({ ...scored, kind: z.literal('B01'), target: z.enum(['general', 'meeting', 'lateReport']) }),
  z.strictObject({ ...scored, kind: z.literal('B02'), quality: z.enum(['reasonable', 'vague', 'contradictory']),
    target: z.enum(['lateReport', 'meeting', 'other']), relevant: z.boolean() }),
  z.strictObject({ ...scored, kind: z.literal('B03'), style: z.enum(['natural', 'excessive']) }),
  z.strictObject({ ...scored, kind: z.literal('B04'), days: z.number().nonnegative().nullable(), timing: quote }),
  z.strictObject({ ...scored, kind: z.literal('B05'), style: z.enum(['provocation', 'directInsult']) }),
  z.strictObject({ ...scored, kind: z.literal('B06') }),
  inquirySchema.extend({ kind: z.literal('B07') }),
  exchangeSchema.shape.references.element.extend({ kind: z.literal('reference') }),
  z.strictObject({ ...span, kind: z.literal('confirmation'), response: z.enum(['confirm', 'decline']) }),
  z.strictObject({ ...span, kind: z.literal('withdrawal') }),
  z.strictObject({ ...span, kind: z.literal('invalidTaskAnswer') }),
  z.strictObject({ ...span, kind: z.literal('improvement') }),
])
export const contextualClassificationSchema = z.strictObject({
  units: z.array(unit).min(1).max(12),
  topic: z.enum(['none', 'minor', 'major', 'repeated']),
  topicEvidence: quote.nullable(),
})
export const narrativeClassificationSchema = contextualClassificationSchema.extend({ apologyBonus: z.number().nullable() })
export const releaseClassificationSchema = narrativeClassificationSchema.extend({
  units: z.array(unit).max(12),
  voluntaryExit: z.strictObject({ evidence: quote }).nullable(),
  closingIntent: z.strictObject({ kind: z.enum(['explicit_confirmation', 'natural_closing']), evidence: quote }).nullable(),
})
export type ContextualClassification = z.infer<typeof contextualClassificationSchema>

const currentEvidence = (source: string, evidence: string) => source.normalize('NFKC').replace(/[\p{P}\s]/gu, '')
  .includes(evidence.normalize('NFKC').replace(/[\p{P}\s]/gu, ''))
const exitDecision = /(?:我(?:已經|現在|決定|要|不想再|不願再)?|本人)(?:[^。！？?]{0,12})(?:退出(?:您的?|你的)?實驗室|(?:不想再|不願再|不再)當(?:您的?|你的)?學生|不再接受(?:您的?|你的)?指導|換(?:一位|個)?指導教授|換教授|不幹了)/u
const exitUncertain = /(?:如果|假如|要是|可能|考慮|曾經|以前|會怎樣|怎麼辦|是不是|希望我|叫我|想先離開|不想退出|不要退出|不會退出|朋友|別人)/u
const unambiguousInsult = /^(?:少狗叫|吵什麼吵|吵甚麼吵|你給我閉嘴|你根本不配當教授)[。！!\s]*$/u
export function inferredDirectInsult(text: string): string | null {
  return unambiguousInsult.test(text.normalize('NFKC').trim()) ? text.trim() : null
}
export function inferredVoluntaryExit(text: string): { evidence: string } | null {
  return exitDecision.test(text) && !exitUncertain.test(text) ? { evidence: text.trim().slice(0, 120) } : null
}
export function inferredClosingIntent(text: string): { kind: 'explicit_confirmation' | 'natural_closing'; evidence: string } | null {
  const normalized = text.normalize('NFKC')
  if (/(?:再想想|不一定|不想|不要|不能|沒辦法|可不可以再晚|改(?:期|天)|晚(?:一|兩|幾)天|隨便|反悔)/u.test(normalized)) return null
  if (/(?:請問)?還有(?:什麼|甚麼|其他)(?:事情|事|問題)(?:嗎|要談)?|那我先(?:去忙|去準備|走了)|謝謝(?:您|老師|教授)/u.test(normalized)) {
    return { kind: 'natural_closing', evidence: text.trim().slice(0, 120) }
  }
  if (/(?:沒問題|好的(?:老師|教授)?|我知道了|我會遵守(?:約定|承諾)|我一定會準時交)/u.test(normalized)) {
    return { kind: 'explicit_confirmation', evidence: text.trim().slice(0, 120) }
  }
  return null
}
export const contradictsClosing = (text: string) => /(?:再想想|不一定|不想|不要|不能|沒辦法|可不可以再晚|改(?:期|天)|晚(?:一|兩|幾)天|隨便|反悔)/u
  .test(text.normalize('NFKC'))

export function convertReleaseClassification(raw: unknown, context: ClassificationContext, maxDays: number): SemanticClassification {
  // Keep the envelope and terminal events strict. Only independent ordinary units may be discarded.
  const parsed = releaseClassificationSchema.extend({ units: z.array(z.unknown()).max(12) }).safeParse(raw)
  if (!parsed.success) throw new InvalidClassification('Malformed release units')
  const { voluntaryExit, closingIntent, ...legacy } = parsed.data
  const current = context.currentPlayerMessage
  if (voluntaryExit && !currentEvidence(current, voluntaryExit.evidence)) throw new InvalidClassification('Untraceable voluntary exit')
  if (closingIntent && !currentEvidence(current, closingIntent.evidence)) throw new InvalidClassification('Untraceable closing intent')
  const corrections: NonNullable<SemanticClassification['classificationCorrections']> = []
  const independent = new Set(['B01', 'B02', 'B03', 'B04', 'B07', 'improvement', 'invalidTaskAnswer'])
  const protectedDecision = Boolean(voluntaryExit || closingIntent || context.awaitingConfirmation && inferredClosingIntent(current)
    || legacy.units.some(item => item && typeof item === 'object' && 'kind' in item
      && (item.kind === 'confirmation' || item.kind === 'withdrawal'
        || item.kind === 'reference' && 'operation' in item && item.operation !== 'reference')))
  const retained: ContextualClassification['units'] = []
  for (const [index, candidate] of legacy.units.entries()) {
    const checked = unit.safeParse(candidate)
    const kind = candidate && typeof candidate === 'object' && 'kind' in candidate ? String(candidate.kind) : ''
    try {
      if (!checked.success) throw new InvalidClassification('Malformed unit')
      let item = checked.data
      if (!currentEvidence(current, item.evidence)) {
        if (protectedDecision) throw new InvalidClassification('Unit evidence must come from the current player message')
        // A copied historical reason may only become a non-scoring reference when the
        // player actually restates that same known reason in this turn. Never copy its award.
        const repeated = item.kind === 'B02' && item.target === 'lateReport'
          && repeatedReason(context, item.evidence)
        if (!repeated) throw new InvalidClassification('Unit evidence must come from the current player message')
        item = { kind: 'reference', subject: 'reason', operation: 'reference', sourceTurn: repeated.turn,
          evidence: repeated.evidence }
        corrections.push({ kind: 'unit_repaired', index, from: 'B02', to: 'reference',
          reason: 'historical_reason_restatement_with_current_evidence', evidence: repeated.evidence })
      }
      if (item.kind === 'B03' && topicClarification(current)) {
        item = { kind: 'B07', topic: 'clarification', evidence: current.trim().slice(0, 120) }
        corrections.push({ kind: 'unit_repaired', index, from: 'B03', to: 'B07',
          reason: 'topic_question_without_affirmation', evidence: item.evidence })
      }
      if (item.kind === 'B03' && !affirmation(item.evidence)) throw new InvalidClassification('Praise needs an actual affirmative evaluation')
      if (item.kind === 'B07' && ['clarification', 'attitude', 'meeting'].includes(item.topic)
        && meetingInquiry(current, context)) item = { ...item, topic: 'meeting' }
      // Validate ordinary meanings as well as their shapes, before the combined consistency check.
      // Reference/correction/confirmation dependencies and B06 conflicts remain all-or-nothing.
      if (independent.has(item.kind)) {
        const single = convertContextualClassification({ ...legacy, units: [item] }, context, maxDays)
        const { classificationCorrections: ignoredCorrections, apologyBonusRaw: ignoredBonus, ...meaning } = single
        validateSemantics(meaning, current, '', true)
      }
      retained.push(item)
    } catch (error) {
      if (!(error instanceof InvalidClassification) || !independent.has(kind) || protectedDecision) throw error
      const evidence = checked.success ? checked.data.evidence : ''
      corrections.push({ kind: 'unit_removed', index, from: kind, to: 'discarded', reason: error.message, evidence })
    }
  }
  if (legacy.units.length && !retained.length) throw new InvalidClassification('No safely separable valid units')
  // Repair only grounded target/date omissions; never upgrade the model's reason quality.
  const units = retained.map(item => {
    if (item.kind === 'B02' && item.target === 'other' && item.relevant
      && context.currentTopic === 'reason' && context.lastProfessorQuestion?.topic === 'reason'
      && /沒(?:有)?寫|忘記寫|沒寫完|來不及寫/.test(item.evidence)
      && !/會議|開會|論文|作業|信件|日記/.test(current)) return { ...item, target: 'lateReport' as const }
    if (item.kind === 'improvement' && context.currentTopic === 'deadline'
      && exactReportDays(item.evidence) !== null
      && /(?:可以|能|會|肯定).{0,6}(?:給您|給你|交)/.test(item.evidence)
      && !/[？?]|如果|假如|可不可以|能不能|是不是|不(?:能|會|交)|下次/.test(current)) {
      return { kind: 'B04' as const, evidence: item.evidence, timing: item.evidence,
        days: exactReportDays(item.evidence), weight: 1 }
    }
    return item
  })
  const semantic = units.length ? convertContextualClassification({ ...legacy, units }, context, maxDays)
    : { actions: [], semanticFacts: { ...emptyFacts },
      exchange: { inquiries: [], references: [], commitment: null, remarks: [] },
      topicAssessment: { level: legacy.topic, evidence: legacy.topicEvidence }, specialEvent: null,
      apologyBonusRaw: legacy.apologyBonus } as SemanticClassification
  if (corrections.length) semantic.classificationCorrections = [...semantic.classificationCorrections ?? [], ...corrections]
  const directInsult = inferredDirectInsult(current)
  if (directInsult && semantic.actions.length <= 1 && !semantic.semanticFacts.apology
    && !semantic.semanticFacts.reportReason && !semantic.semanticFacts.proposedDeadline) {
    semantic.actions = [{ id: 'B05', subtype: 'directInsult', weight: 1, description: directInsult }]
    if (semantic.exchange) semantic.exchange.inquiries = []
    semantic.topicAssessment = { level: 'none', evidence: null }
  }
  const inferredExit = inferredVoluntaryExit(current)
  const inferredClose = context.awaitingConfirmation ? inferredClosingIntent(current) : null
  return { ...semantic,
    voluntaryExit: inferredExit ?? (!exitUncertain.test(current) ? voluntaryExit : null),
    closingIntent: contradictsClosing(current) ? null : inferredClose ?? closingIntent,
  }
}

const shortAcknowledgment = /^\s*(?:(?:好(?:的)?|沒問題)[，、 ]*(?:徐)?(?:老師|教授)?(?:[，、。\s]+我(?:一定)?會(?:準時交|遵守(?:約定|承諾)))?|謝謝(?:徐)?(?:老師|教授)?[，、。\s]+我(?:一定)?會(?:準時交|遵守(?:約定|承諾))|我(?:一定)?會(?:準時交|遵守(?:約定|承諾)))[。！!\s]*$/u
const explicitConfirmation = /^\s*(?:(?:好(?:的)?|沒問題)[，、。\s]*(?:徐)?(?:老師|教授)?[，、。\s]*)?我(?:一定)?會(?:準時交(?:報告)?|遵守.{0,16}(?:承諾|約定))[。！!\s]*$/u
const deadlineInquiryOnly = /^\s*(?:那(?:麼|麽)?[，、 ]*)?(?:請問[，、 ]*)?(?:老師|教授)?[，、 ]*(?:(?:您|你)(?:希望|要))?(?:我)?(?:該|要)?(?:什[麼麽]|甚[麼麽]|何)時候?(?:把報告)?(?:給(?:您|你)|交(?:給(?:您|你)|報告)?)\s*[。？?]?$/u
const publicSpeech = /(?:下午|當眾|當著.{0,9}(?:大家|其他人|同學)|在人前).{0,25}(?:態度|口氣|說話|講話|跟您說|跟你說|表達|太直接|質疑)/u
const linkedSpeech = /(?:那樣(?:子)?|這樣(?:子)?|那時候|那個|那件事|剛剛|上次)[^。！？]{0,16}(?:講話|說話|對您說|跟您說|口氣|態度|太直接|不妥|不對)/u
const explicitReportApology = /(?:報告|遲交|晚交|讓您等|忘記寄|沒(?:交|寄)|未(?:交|寄))/u
const explicitMeetingEvent = /(?:會議|開會).{0,24}(?:對不起|抱歉|不妥|不對|不該|不應該|說話|態度)|(?:對不起|抱歉|不妥|不對|不該|不應該).{0,24}(?:會議|開會)/u
export const explicitMeetingApology = (text: string) => publicSpeech.test(text) || explicitMeetingEvent.test(text)
const evidenceKey = (text: string) => text.normalize('NFKC').replace(/[\p{P}\s]/gu, '')

const topicClarification = (text: string) => /(?:怎麼|為什麼|為何).{0,9}(?:突然|變成|轉到|談到)|(?:不是|剛才不是).{0,12}(?:在談|在說)/u.test(text)
  && !/(?:厲害|佩服|高明|精彩|值得|出色|受益|崇拜|優秀)/u.test(text)
const affirmation = (text: string) => /佩服|敬佩|敬重|崇拜|受益|學到很多|(?:真|很|太|非常|相當|最|特別|確實|真的|十分).{0,7}(?:厲害|棒|好|強|高明|精彩|出色|優秀|專業|有道理|有見地|有深度|有啟發|正確|值得學習)|(?:您|你|教授|老師).{0,8}(?:大師|權威|楷模|榜樣|說得對|說的對|指導有方|認真|用心)/u.test(text)
  && !/(?:不|沒|哪裡|何來).{0,5}(?:厲害|佩服|高明|精彩|出色|優秀|專業)|(?:厲害|高明|出色|優秀).{0,5}(?:嗎|呢|在哪)/u.test(text)

export function meetingInquiry(text: string, context: ClassificationContext) {
  return context.node !== 'N0' && context.knownMeetingDetail > 0
    && (['meeting', 'attitude'].includes(context.currentTopic)
      || /下午|會議|開會|當眾/.test(text)
        && context.precedingProfessorMessages.some(line => /下午|會議|開會|當眾/.test(line)))
    && /(?:下午.{0,12}(?:怎麼|怎樣|什麼|甚麼|事情)|(?:是指|您指|你指).{0,10}下午|(?:告訴我|請問|是指).{0,10}哪(?:一)?次)/u.test(text)
}

function repeatedReason(context: ClassificationContext, copiedEvidence: string) {
  if (/更正|其實|不是|並非|不對|說錯|騙|沒有肚子痛/u.test(context.currentPlayerMessage)) return
  for (const entry of [...context.memory.reportReasons ?? []].reverse()) {
    if (entry.value.quality !== 'reasonable' || evidenceKey(entry.value.evidence) !== evidenceKey(copiedEvidence)) continue
    const clause = entry.value.evidence.split(/所以|因此|以致|導致|才(?:沒|未|遲|晚)/u)[0].trim()
    if (evidenceKey(clause).length >= 4 && currentEvidence(context.currentPlayerMessage, clause)) {
      return { turn: entry.turn, evidence: clause }
    }
  }
}

function apologyTarget(target: 'general' | 'meeting' | 'lateReport', context: ClassificationContext, evidence: string) {
  const current = context.currentPlayerMessage
  const explicitMeeting = explicitMeetingApology(evidence) || explicitMeetingApology(current)
  if (explicitReportApology.test(evidence) && !explicitMeetingApology(evidence)) return 'lateReport'
  if (explicitMeeting) return 'meeting'
  if (explicitReportApology.test(current)) return 'lateReport'
  // Only a meeting cue shown before this turn can resolve an otherwise vague apology.
  if (context.node !== 'N1' || !['attitude', 'meeting'].includes(context.currentTopic)) return 'general'
  const linkedAttitude = linkedSpeech.test(current) && context.precedingProfessorMessages
    .some(line => /(?:你|跟我|對我).{0,14}(?:態度|口氣|說話|講話)/u.test(line))
  if (context.knownMeetingDetail === 0 && !linkedAttitude) return 'general'
  if (explicitReportApology.test(current)) return target === 'meeting' ? 'general' : target
  const refersToSpeech = linkedSpeech.test(current)
    || /(?:不合適|考慮不周).{0,9}(?:我不對|抱歉|是我)/u.test(current)
  return target === 'meeting' || refersToSpeech || /(?:我下次會(?:注意|改進)|下次會(?:注意|改進))/.test(current)
    ? 'meeting' : 'general'
}

export function convertContextualClassification(raw: unknown, context: ClassificationContext, maxDays: number): SemanticClassification {
  const bonusRaw = raw && typeof raw === 'object' && 'apologyBonus' in raw ? raw.apologyBonus : undefined
  const candidate = raw && typeof raw === 'object' ? { ...raw } : raw
  if (candidate && typeof candidate === 'object' && 'apologyBonus' in candidate) delete candidate.apologyBonus
  const parsed = contextualClassificationSchema.safeParse(candidate)
  if (!parsed.success) throw new InvalidClassification('Malformed contextual units')
  const actions: Action[] = []
  const classificationCorrections: { kind: 'apology_target'; from: string; to: string; reason: string; evidence: string }[] = []
  const facts = { ...emptyFacts }
  const exchange: NonNullable<SemanticClassification['exchange']> = { inquiries: [], references: [], commitment: null, remarks: [] }
  const { units, topic, topicEvidence } = parsed.data
  const current = context.currentPlayerMessage
  const currentKey = evidenceKey(current)
  if (units.some(unit => {
    const quote = evidenceKey(unit.evidence)
    return !quote || !currentKey.includes(quote)
  })) throw new InvalidClassification('Unit evidence must come from the current player message')
  const confirmedDate = exactReportDays(current)
  const fixedAcknowledgment = context.awaitingConfirmation
    && (shortAcknowledgment.test(current) || explicitConfirmation.test(current)
      && (confirmedDate === null || confirmedDate === context.memory.acceptedDeadline?.days))
  const fixedDateQuestion = deadlineInquiryOnly.test(current)
  if (fixedAcknowledgment || fixedDateQuestion) {
    const evidence = current.trim()
    if (fixedAcknowledgment) facts.finalConfirmation = { response: 'confirm', evidence }
    else {
      facts.deadlineQuestion = { evidence }
      exchange.inquiries.push({ topic: 'deadline', evidence })
    }
    return { actions, semanticFacts: facts, exchange, topicAssessment: { level: 'none', evidence: null }, specialEvent: null,
      ...(bonusRaw !== undefined && { apologyBonusRaw: bonusRaw }) } as SemanticClassification
  }
  for (const unit of units) {
    const { evidence } = unit
    switch (unit.kind) {
      case 'B01': {
        if (facts.apology) throw new InvalidClassification('Duplicate apology unit')
        const target = apologyTarget(unit.target, context, evidence)
        const groundedEvidence = target === 'meeting' && !explicitMeetingApology(evidence)
          && explicitMeetingApology(current) ? current.slice(0, 120) : evidence
        if (target !== unit.target) classificationCorrections.push({ kind: 'apology_target', from: unit.target, to: target,
          reason: context.node === 'N0' && target === 'general' ? 'meeting_not_disclosed_or_expressed_before_turn'
            : target === 'lateReport' ? 'explicit_report_apology'
              : explicitMeetingApology(current) ? 'explicit_meeting_in_player_message' : 'displayed_meeting_context', evidence })
        facts.apology = { target, evidence: groundedEvidence }
        actions.push({ id: unit.kind, subtype: target, weight: unit.weight, description: groundedEvidence })
        break
      }
      case 'B02':
        if (unit.target === 'lateReport' && unit.relevant) {
          if (facts.reportReason) throw new InvalidClassification('Duplicate report reason unit')
          facts.reportReason = { quality: unit.quality, evidence }
        }
        actions.push({ id: unit.kind, subtype: unit.quality, target: unit.target, relevant: unit.relevant, weight: unit.weight, description: evidence })
        break
      case 'B03':
        actions.push({ id: unit.kind, subtype: unit.style, weight: unit.weight, description: evidence })
        break
      case 'B05':
        actions.push({ id: unit.kind, subtype: unit.style, weight: unit.weight, description: evidence })
        break
      case 'B04': {
        if (exchange.commitment || !evidenceMatches(evidence, unit.timing)) throw new InvalidClassification('Untraceable or duplicate deadline')
        const exact = exactReportDays(unit.timing)
        if (unit.days !== null && exact !== unit.days) throw new InvalidClassification('Deadline day count is not supported by its wording')
        const days = unit.days ?? exact
        exchange.commitment = { days, timing: unit.timing, evidence }
        if (days !== null) facts.proposedDeadline = { days, evidence }
        actions.push({ id: unit.kind, subtype: days === null ? 'vague' : days <= maxDays ? 'reasonable' : 'unreasonable',
          deadlineDays: days, weight: unit.weight, description: evidence })
        break
      }
      case 'B06':
        actions.push({ id: unit.kind, subtype: 'irrelevant', weight: unit.weight, description: evidence })
        break
      case 'B07':
        exchange.inquiries.push({ topic: unit.topic, evidence })
        if (unit.topic === 'deadline') facts.deadlineQuestion = { evidence }
        break
      case 'confirmation':
        if (facts.finalConfirmation) throw new InvalidClassification('Duplicate confirmation unit')
        if (context.awaitingConfirmation) facts.finalConfirmation = { response: unit.response, evidence }
        else if (unit.response === 'confirm' && shortAcknowledgment.test(context.currentPlayerMessage)) exchange.remarks.push({ evidence })
        else throw new InvalidClassification('No accepted commitment awaits this confirmation')
        break
      case 'withdrawal':
        facts.deadlineWithdrawal = { evidence }
        break
      case 'invalidTaskAnswer':
        if (!context.precedingInvalidResearchRequest) throw new InvalidClassification('No invalid professor request to answer')
        facts.answersInvalidTask = { evidence }
        break
      case 'reference':
        exchange.references.push({ sourceTurn: unit.sourceTurn, subject: unit.subject, operation: unit.operation, evidence })
        if (unit.operation === 'withdraw' && unit.subject === 'deadline') facts.deadlineWithdrawal = { evidence }
        break
      case 'improvement':
        exchange.remarks.push({ evidence })
        break
    }
  }
  if (actions.some(action => action.id === 'B06') && (topic === 'none' || exchange.inquiries.length)) {
    throw new InvalidClassification('Irrelevance conflicts with the inquiry or topic assessment')
  }
  for (const reference of exchange.references) {
    if (reference.subject === 'reason' && ['withdraw', 'contradict'].includes(reference.operation) && !facts.reportReason) {
      facts.reportReason = { quality: 'contradictory', evidence: reference.evidence }
    }
    if (reference.operation === 'correct' && ((reference.subject === 'reason' && !facts.reportReason)
      || (reference.subject === 'deadline' && !exchange.commitment) || (reference.subject === 'apology' && !facts.apology))) {
      throw new InvalidClassification('A correction requires a new supported statement')
    }
  }
  if (facts.finalConfirmation?.response === 'confirm' && exchange.commitment
    && !facts.deadlineWithdrawal && context.awaitingConfirmation
    && exchange.commitment.days === context.memory.acceptedDeadline?.days) {
    // The model may repeat the already accepted date as B04 while also recognizing a confirmation.
    // Keep the confirmation and discard that duplicate proposal before scoring.
    exchange.commitment = null
    facts.proposedDeadline = null
    for (let index = actions.length - 1; index >= 0; index--) {
      if (actions[index].id === 'B04') actions.splice(index, 1)
    }
  }
  if (facts.finalConfirmation?.response === 'confirm' && (exchange.commitment || facts.deadlineWithdrawal)) {
    throw new InvalidClassification('A changed commitment cannot confirm the agreed deadline')
  }
  return { actions: actions.filter(action => action.weight > 0), semanticFacts: facts, exchange,
    topicAssessment: { level: topic, evidence: topicEvidence }, specialEvent: null,
    ...(classificationCorrections.length && { classificationCorrections }),
    ...(bonusRaw !== undefined && { apologyBonusRaw: bonusRaw }) } as SemanticClassification
}

export function exactReportDays(timing: string): number | null {
  timing = timing.normalize('NFKC')
  if (/下[個]?禮拜|下週|星期|月底|明年|下個月|月.{0,3}[日號]|過幾天/.test(timing)) return null
  if (/(?:[零一二兩三四五六七八九十\d]+(?:天)?\s*(?:到|至|或|[－~-])\s*[零一二兩三四五六七八九十\d]+|一兩|二三|兩三|三四)天/u.test(timing)) return null
  if (/今天|今日|當天|今晚/.test(timing)) return 0
  if (/大後天/.test(timing)) return 3
  if (/後天/.test(timing)) return 2
  if (/明天|明日|明晚/.test(timing)) return 1
  const value = timing.match(/([零一二兩三四五六七八九十百千萬]+|\d+)(?:個)?天/u)?.[1]
  if (!value) return null
  if (/^\d+$/u.test(value)) return Number(value)
  const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const tens = value.match(/^([一二兩三四五六七八九]?)十([一二兩三四五六七八九]?)$/u)
  if (tens) return (digits[tens[1]] ?? 1) * 10 + (digits[tens[2]] ?? 0)
  return digits[value] ?? null
}
