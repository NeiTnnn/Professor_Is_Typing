import { z } from 'zod'
import type { CoreReview } from '../../shared/core.ts'
import type { Game } from './store.ts'
import { endingFor } from './endings.ts'
import { xuPublicProfile } from './story.ts'

const bounded = (max: number) => z.string().trim().min(1).max(max)
const cited = z.strictObject({ turnId: bounded(80), title: bounded(50), analysis: bounded(320) })
const observed = z.strictObject({ title: bounded(50), analysis: bounded(320), turnIds: z.array(bounded(80)).max(4) })
export const reviewNarrativeSchema = z.strictObject({
  playerTitle: bounded(36),
  overallAssessment: bounded(350),
  turnHighlights: z.array(cited).max(4),
  strengths: z.array(observed).max(3),
  improvements: z.array(observed.extend({ alternativeReply: bounded(220).optional() })).max(3),
  closingRemark: bounded(180),
})
export type ReviewNarrative = NonNullable<CoreReview['narrative']>

const secret = /外遇|婚外|私通|不正當.{0,5}(?:關係|感情)|師母|不是.{0,4}師母|跟.{0,8}女生.{0,12}(?:進|回).{0,4}(?:屋|家|住處)|兩人.{0,8}(?:進|回).{0,4}(?:屋|家|住處)/
const privateMention = /外遇|婚外|私通|師母|旅館|飯店|女生|女人|女性|私事|秘密|住處|進屋|進房|回家|NS1|NS2/
const falseDelivery = /(?:已經|已|終於|成功|順利).{0,8}(?:交出|交完|繳交|交給教授|完成報告)|報告.{0,5}(?:交出|交完|已交|完成了)/
const inventedConsequence = /退學|取消學位|開除學籍|法律責任|違約金/
const numbers = /(?:Anger|Trust|Pursuit|怒氣|信任|追究).{0,8}(?:\d{2,3})/i

function endingId(game: Game): 'E00' | 'E01' | 'E02' | 'E03' {
  return game.state.endingId ?? (game.state.outcome === 'win' ? 'E01' : 'E00')
}

function unsupportedStrategy(text: string, game: Game, turnIds = game.turns.map(turn => turn.id)) {
  const player = game.turns.filter(turn => turnIds.includes(turn.id)).map(turn => turn.text).join(' ')
  const claims = [
    { claim: /你.{0,40}清單|清單式溝通|任務分解|(?:以|配合|透過).{0,15}清單/, evidence: /清單|列出|逐項|分成.{0,6}(?:步驟|任務)/ },
    { claim: /你.{0,30}(?:推導|學術論證|具體數據)|以事實與推導/, evidence: /推導|論證|數據|假設|公式/ },
  ]
  return claims.some(({ claim, evidence }) => claim.test(text) && !evidence.test(player)) ? 'unsupported_player_strategy' : null
}

function forbidden(text: string, game: Game): string | null {
  if (endingId(game) !== 'E02' && secret.test(text)) return 'unauthorized_secret'
  if (falseDelivery.test(text)) return 'report_not_delivered'
  if (inventedConsequence.test(text)) return 'invented_consequence'
  if (numbers.test(text)) return 'model_supplied_stats'
  if (endingId(game) === 'E03' && /教授.{0,8}(?:趕|開除|辭退)|怒氣.{0,8}(?:爆|超|破)/.test(text)) return 'wrong_exit_cause'
  if (endingId(game) === 'E02' && /信任.{0,8}(?:修復|恢復)|正常和解/.test(text)) return 'wrong_special_outcome'
  return null
}

function selectedIndices(game: Game, limit: number): number[] {
  const count = game.turns.length
  if (count <= limit) return Array.from({ length: count }, (_, index) => index)
  const ranked = game.turns.map((turn, index) => {
    const delta = turn.score.applied
    const transition = turn.score.directive.transitions?.length ?? 0
    const special = Boolean(turn.score.directive.special)
    const terminal = Boolean(turn.score.next.outcome)
    const magnitude = delta.reduce((sum, value) => sum + Math.abs(value), 0)
    return { index, priority: (index === 0 || index === count - 1 ? 1000 : 0) + (terminal ? 800 : 0)
      + transition * 150 + (special ? 120 : 0) + Math.min(magnitude, 100) }
  })
  return ranked.sort((a, b) => b.priority - a.priority || a.index - b.index)
    .slice(0, limit).map(item => item.index).sort((a, b) => a - b)
}

export function buildReviewContext(game: Game, maxTurns = 18) {
  const indices = selectedIndices(game, Math.max(2, maxTurns))
  const ending = endingFor(game.state)
  const id = endingId(game)
  const allowedSpecial = id === 'E02'
  const profile = game.character?.profile
  return {
    ending: { id, result: game.state.outcome, title: ending?.title ?? (id === 'E03' ? '自願退出實驗室' : '關係破裂'),
      reason: id === 'E03' ? 'voluntary_exit' : (game.state as typeof game.state & { closureReason?: string }).closureReason ?? null },
    storyTruth: ending?.story ?? (id === 'E03' ? '玩家自行決定終止指導關係；尚未解鎖的故事不在此揭露。' : null),
    professor: { name: xuPublicProfile.name, position: xuPublicProfile.position },
    character: game.character ? { name: profile?.name, nickname: profile?.nickname } : null,
    evidencePolicy: '只有 turns.player 可證明玩家說過或採取的策略；professorDisplayed 是教授的話，不代表學生執行。角色背景不是本局行為證據。',
    turnCount: game.turns.length,
    omittedTurns: game.turns.length - indices.length,
    initial: game.initial.stats,
    final: game.state.stats,
    angerLimit: game.state.angerLimit ?? 100,
    flags: { meetingResolved: game.state.meeting_resolved, reportResolved: game.state.report_resolved,
      acceptedDeadline: game.state.acceptedDeadline?.wording ?? null, confirmed: game.state.progress?.finalConfirmed ?? false },
    turns: indices.map(index => {
      const turn = game.turns[index]
      const score = turn.score
      const hidden = !allowedSpecial && (Boolean(score.directive.special) || privateMention.test(turn.text)
        || turn.professor.some(line => privateMention.test(line)))
      return { turnId: turn.id, number: index + 1, player: hidden ? '[未解鎖的私人事件內容]' : turn.text,
        professorDisplayed: hidden ? [] : turn.professor,
        from: turn.pre.node, through: score.directive.transitions ?? [], to: score.next.node,
        before: turn.pre.stats, after: score.next.stats, delta: score.applied,
        rawAnger: score.rawAnger ?? null,
        actions: score.traces.map(trace => ({ id: trace.action.id, subtype: trace.action.subtype,
          weight: trace.action.weight, factor: trace.factor, effect: trace.adjusted })),
        semanticFacts: hidden || !allowedSpecial && privateMention.test(JSON.stringify(score.semantic?.semanticFacts ?? ''))
          ? null : score.semantic?.semanticFacts ?? null,
        apologyBonus: score.apologyBonus ? { validated: score.apologyBonus.validated,
          factor: score.apologyBonus.factor, applied: score.apologyBonus.applied } : null,
        sharedPenalty: score.sharedPenalty,
        settlements: score.settlements?.map(item => ({ event: item.event, sourceTurnId: item.sourceTurnId,
          difference: item.difference })) ?? [],
        outcome: score.next.outcome,
      }
    }),
  }
}

export type ReviewValidation = { source: 'model' | 'repaired' | 'fallback'; narrative: ReviewNarrative;
  issues: string[]; removed: string[] }

export function fallbackReviewNarrative(game: Game): ReviewNarrative {
  const id = endingId(game)
  const title = { E00: '關係破裂', E01: '和平落幕', E02: '攻守易位', E03: '自願離場' }[id]
  const description = { E00: '這次談話因怒氣升高而結束。', E01: '你與徐教授完成了這次溝通。',
    E02: '你提及徐教授不願面對的私事，讓談話方向改變。', E03: '你明確選擇結束這段指導關係。' }[id]
  return { playerTitle: title, overallAssessment: description,
    turnHighlights: game.turns.filter(turn => turn.score.directive.transitions?.length || turn.score.next.outcome)
      .slice(-4).map(turn => ({ turnId: turn.id, title: '劇情轉折', analysis: '這一回合改變了對話的走向。' })),
    strengths: [], improvements: [], closingRemark: '完整對話與實際數值變化保留於下方紀錄。' }
}

export function validateReviewNarrative(game: Game, raw: unknown): ReviewValidation {
  const parsed = reviewNarrativeSchema.safeParse(raw)
  if (!parsed.success) return { source: 'fallback', narrative: fallbackReviewNarrative(game), issues: ['schema'], removed: [] }
  const narrative = parsed.data
  const titleKey = (text: string) => text.normalize('NFKC').replace(/[\p{P}\s]/gu, '')
  const identityTitle = [game.character?.profile.name, game.character?.profile.nickname]
    .some(name => name && titleKey(name) === titleKey(narrative.playerTitle))
  if (identityTitle) narrative.playerTitle = fallbackReviewNarrative(game).playerTitle
  const ids = new Set(game.turns.map(turn => turn.id))
  const issues: string[] = []
  const removed: string[] = []
  for (const [name, value] of [['playerTitle', narrative.playerTitle], ['overallAssessment', narrative.overallAssessment],
    ['closingRemark', narrative.closingRemark]] as const) {
    const issue = forbidden(value, game) ?? unsupportedStrategy(value, game)
    if (issue) issues.push(name + ':' + issue)
  }
  if (issues.length) return { source: 'fallback', narrative: fallbackReviewNarrative(game), issues, removed }
  const highlights = narrative.turnHighlights.filter((item, index) => {
    const issue = !ids.has(item.turnId) ? 'unknown_turn' : forbidden(item.title + ' ' + item.analysis, game)
      ?? unsupportedStrategy(item.title + ' ' + item.analysis, game, [item.turnId])
    if (!issue) return true
    removed.push(`turnHighlights[${index}]:${issue}`)
    return false
  })
  const filterObserved = <T extends { title: string; analysis: string; turnIds: string[]; alternativeReply?: string }>(
    entries: T[], name: string): T[] => entries.filter((item, index) => {
    const issue = !item.turnIds.length || item.turnIds.some(id => !ids.has(id)) ? 'unknown_turn' : forbidden(
        [item.title, item.analysis, item.alternativeReply ?? ''].join(' '), game)
        ?? (name === 'strengths' ? unsupportedStrategy(item.title + ' ' + item.analysis, game, item.turnIds) : null)
      if (!issue) return true
      removed.push(`${name}[${index}]:${issue}`)
      return false
    })
  const strengths = filterObserved(narrative.strengths, 'strengths')
  const improvements = filterObserved(narrative.improvements, 'improvements')
  const repaired = { ...narrative, turnHighlights: highlights, strengths, improvements }
  const recheck = reviewNarrativeSchema.safeParse(repaired)
  if (!recheck.success) return { source: 'fallback', narrative: fallbackReviewNarrative(game), issues: ['revalidation'], removed }
  if (identityTitle) removed.push('playerTitle:identity_only')
  return { source: removed.length ? 'repaired' : 'model', narrative: recheck.data, issues, removed }
}
