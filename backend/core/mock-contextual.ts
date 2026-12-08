import type { ClassificationContext } from './conversation.ts'
import { exactReportDays } from './contextual-classification.ts'
import type { ContextualClassification } from './contextual-classification.ts'
import { mockSemantic } from './mock-semantics.ts'
import type { Game } from './store.ts'
import type { Inquiry } from './semantics.ts'

export function mockContextual(game: Game, context: ClassificationContext, maxDays: number): ContextualClassification {
  const player = context.currentPlayerMessage
  const { actions, semanticFacts, topicAssessment } = mockSemantic(game, player, maxDays, context.precedingInvalidResearchRequest)
  const units: ContextualClassification['units'] = []
  const clauses = player.split(/[。！？?；;，,\n]/u).map(line => line.trim()).filter(Boolean)
  const inquiry = clauses.find(line => /發生了?[甚什]麼|哪件事|哪裡.{0,5}(?:不好|不妥)|什麼意思|甚麼意思|(?:什|甚)麼時候.{0,7}(?:交|給)|何時.{0,5}(?:交|給)|您是在意.{0,12}(?:下午|說話|口氣)|報告.{0,6}哪[份個]/.test(line))
  const topic: Inquiry['topic'] = inquiry && /時候|何時/.test(inquiry) ? 'deadline'
    : inquiry && /下午|說話|口氣/.test(inquiry) ? 'meeting'
      : inquiry && /報告/.test(inquiry) ? 'report' : 'clarification'
  if (inquiry && !actions.some(action => action.id === 'B05')) {
    units.push({ kind: 'B07', topic, evidence: inquiry })
  }
  if (!units.some(unit => unit.kind === 'B01')) {
    const apology = player.match(/不好意思(?:教授|老師)?|(?:上次|那次)是我不好/u)?.[0]
    if (apology) units.unshift({ kind: 'B01', target: 'general', weight: 2, evidence: apology })
  }
  if (!units.some(unit => unit.kind === 'B05') && /大驚小怪|關你什麼事/.test(player)) {
    units.push({ kind: 'B05', style: 'provocation', weight: 1, evidence: player.slice(0, 120) })
  }
  const fullTiming = /下個?禮拜|下週|月底|今天|明天|後天|[一二兩三四五六七八九十\d]+(?:個)?天/u
  const promised = !inquiry && player.match(/[^。！？!?,，]{0,25}(?:下個?禮拜|下週|月底)[^。！？!?,，]{0,12}(?:會交|給您|給你|繳交|補交)/u)?.[0]?.trim()
  const refer = /(?:我|學生).{0,6}(?:剛才|剛剛|之前).{0,8}(?:說過|解釋過)|剛才已經.{0,6}解釋/.test(player)
    && context.memory.reportReasons?.at(-1)
  if (refer) units.push({ kind: 'reference', sourceTurn: refer.turn, subject: 'reason', operation: 'reference', evidence: player })
  if (semanticFacts.finalConfirmation && context.awaitingConfirmation) {
    units.push({ kind: 'confirmation', ...semanticFacts.finalConfirmation })
  }
  if (semanticFacts.answersInvalidTask && !units.length) units.push({ kind: 'invalidTaskAnswer', ...semanticFacts.answersInvalidTask })
  if (/下次會.{0,9}(?:早.{0,6})?(?:交|繳交)|明天.{0,10}(?:當面|會向您).{0,4}道歉/.test(player)) {
    units.push({ kind: 'improvement', evidence: player })
  }
  for (const action of actions) {
    const evidence = action.description ?? player
    const weight = action.weight
    if (action.id === 'B01') {
      const report = /(?:對不起|抱歉|不好意思).{0,12}(?:昨天|遲交|晚交|忘記寄|沒交|讓您等)/.test(player)
      const referringToTone = /那樣|這樣|口氣|態度|考慮不周|不合適|說話/.test(player)
      const inContext = context.node === 'N1' && context.knownMeetingDetail >= 1 && referringToTone
      units.push({ kind: 'B01', target: report ? 'lateReport' : action.subtype === 'meeting' || inContext ? 'meeting' : 'general', weight, evidence })
    } else if (action.id === 'B02' && !inquiry && !refer && !promised && semanticFacts.reportReason) {
      units.push({ kind: 'B02', quality: action.subtype, target: action.target, relevant: action.relevant, weight, evidence })
    } else if (action.id === 'B03' || action.id === 'B05') {
      units.push(action.id === 'B03' ? { kind: action.id, style: action.subtype, weight, evidence }
        : { kind: action.id, style: action.subtype, weight, evidence })
    } else if (action.id === 'B04' && !promised) {
      const timing = evidence.match(fullTiming)?.[0]
      if (timing) units.push({ kind: 'B04', days: exactReportDays(timing), timing, weight, evidence })
    }
  }
  if (promised) units.push({ kind: 'B04', weight: 2, days: null, timing: promised.match(fullTiming)![0], evidence: promised })
  if (!units.some(unit => unit.kind === 'B02') && !refer) {
    const technicalReason = player.match(/[^。！？?!；;\n]{0,15}(?:資料|檔案).{0,6}(?:毀損|損壞|遺失)[^。！？?]{0,8}(?:所以|才|因此)[^。！？?]{0,9}(?:沒|未|遲|晚)[^。！？?!；;\n]{0,18}/u)?.[0]?.trim()
    if (technicalReason) units.push({ kind: 'B02', target: 'lateReport', relevant: true, quality: 'reasonable', weight: 2,
      evidence: technicalReason })
  }
  if (!units.length && (semanticFacts.apology === null && /不合適|考慮不周/.test(player)) && context.knownMeetingDetail >= 1) {
    units.push({ kind: 'B01', target: 'meeting', weight: 1, evidence: player })
  }
  if (!units.length) return { units: [{ kind: 'B06', weight: 1, evidence: player.slice(0, 120) }],
    topic: 'major', topicEvidence: player.slice(0, 120) }
  return { units, topic: topicAssessment.level === 'minor' ? 'minor' : 'none',
    topicEvidence: topicAssessment.level === 'minor' ? topicAssessment.evidence : null }
}
