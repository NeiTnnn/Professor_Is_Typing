import { mainAttributesSchema } from '../../shared/character.ts'
import { supportsRules, usesFlexibleRules, usesReleaseRules } from './config.ts'
import type { Level, Node, PromiseOutcome, Vector } from './config.ts'
import { normalize, validate } from './classification.ts'
import { atLeast, clamp, mapVector, scoreActions } from './scoring.ts'
import { freshProgress } from './progression-state.ts'
import type { Progression, Settlement } from './progression-state.ts'
import type { SemanticClassification, TopicLevel } from './semantics.ts'
import type { Inquiry, InquiryAction } from './semantics.ts'
import type { Action } from './classification.ts'
import { stepFlexible } from './flex-engine.ts'
import { xu } from './story.ts'

export interface State {
  sessionId: string
  rulesVersion: string
  node: Node
  stats: Vector
  angerLimit?: number
  provocationProfile?: Level['provocationBalance']
  meeting_resolved: boolean
  report_resolved: boolean
  acceptedDeadline: { days: number; turnId: string; wording: string } | null
  outcome: 'win' | 'loss' | null
  streak: number
  counters: Record<string, number>
  turnIds: string[]
  progress?: Progression
  endingId?: 'E00' | 'E01' | 'E02' | 'E03'
  endingReason?: 'voluntary_exit'
  exitEvidence?: { turnId: string; text: string }
  closureReason?: 'explicit_confirmation' | 'natural_closing' | 'sufficient_apologies'
  apologyTurnIds?: string[]
}

export function initialState(level: Level, sessionId: string, trust = level.initial.trust): State {
  if (!Number.isInteger(trust)) throw new Error('Initial trust must be an integer')
  const { node, anger, pursuit, meeting_resolved, report_resolved, trustMin, trustMax } = level.initial
  return {
    sessionId, rulesVersion: level.specVersion, node, stats: [anger, clamp(trust, trustMin, trustMax), pursuit],
    meeting_resolved, report_resolved, acceptedDeadline: null, outcome: null, streak: 0,
    counters: {}, turnIds: [],
    ...(usesFlexibleRules(level.specVersion) && { progress: freshProgress() }),
  }
}

export function characterInitialState(level: Level, sessionId: string, attributes: unknown, version: string = level.characterEffects.version): State {
  const { academicAbility, personalResources, resilience, familiarity } = mainAttributesSchema.parse(attributes)
  const rules = level.characterEffects
  const tradeoff = Math.floor(academicAbility / rules.academicTradeoff)
  const trust = level.initial.trust + familiarity + academicAbility - tradeoff
  const pursuit = level.initial.pursuit - tradeoff - Math.floor(personalResources / rules.resourcePursuitInterval)
  const state = initialState(level, sessionId, trust)
  return { ...state, rulesVersion: version, stats: [state.stats[0], state.stats[1], clamp(pursuit, ...level.bounds.pursuit)],
    angerLimit: level.terminal.failure.angerGreaterThan + resilience * rules.resilienceAngerPerPoint,
    ...(usesReleaseRules(version) && level.provocationBalance && { provocationProfile: structuredClone(level.provocationBalance) }) }
}

export type ReplyDirection = 'responsibility' | 'still_angry' | 'apology_not_enough' | 'attitude_hint' | 'credibility'
  | 'report_reason' | 'ask_deadline' | 'questioned' | 'rejected' | 'remaining_attitude' | 'close' | 'fixed'
  | 'confirm_deadline' | 'special_probe' | 'special_success' | 'special_refused' | 'voluntary_exit'

export function step(state: State, raw: unknown, level: Level, turn: { id: string; text: string }, story = xu,
  precedingInvalidResearchRequest = false): ScoredTurn {
  if (!supportsRules(level, state.rulesVersion)) throw new Error('Incompatible rules version')
  if (state.outcome) throw new Error('Game is terminal')
  if (state.turnIds.includes(turn.id)) throw new Error('Turn already processed')
  if (usesFlexibleRules(state.rulesVersion)) return stepFlexible(state, raw, level, turn, story, precedingInvalidResearchRequest)
  return stepClassic(state, raw, level, turn, story)
}

function stepClassic(state: State, raw: unknown, level: Level, turn: { id: string; text: string }, story = xu) {
  const classification = validate(raw)
  const actions = normalize(classification.actions, level.classification.minWeight)
  const { counters, streak, resets, stats, traces, weighted, rounded, sharedPenalty } = scoreActions(state, actions, level)
  const next: State = {
    ...state, stats, streak, counters,
    turnIds: [...state.turnIds, turn.id],
  }

  const gates = level.transitions
  const promise = traces.find(trace => trace.action.id === 'B04')
  const acceptance = state.node === 'N3' ? promise?.resolved ?? null : null
  let boundThisTurn = false
  let reason = 'stay'
  let advance: Node | undefined
  const blockers: string[] = []
  if (stats[0] > level.terminal.failure.angerGreaterThan) {
    next.node = level.terminal.failure.target
    next.outcome = 'loss'
    reason = 'anger_limit'
    blockers.push(reason)
  } else {
    if (state.node === 'N0' || state.node === 'N1' || state.node === 'N2') {
      const gate = gates[state.node]
      const trace = traces.find(entry => entry.action.id === gate.action)
      const matches = state.node === 'N0' || (state.node === 'N1' && trace?.action.subtype === gates.N1.subtype)
        || (state.node === 'N2' && trace?.action.id === 'B02' && trace.resolved === gates.N2.subtype
          && trace.action.relevant === gates.N2.relevant && trace.action.target === gates.N2.explanationTarget)
      if (!trace || !matches) blockers.push(state.node === 'N0' ? 'apology_missing'
        : state.node === 'N1' ? 'meeting_apology_missing' : 'report_explanation_missing')
      else if (!atLeast(trace.action.weight, gate.minWeight)) blockers.push('action_weight_below_gate')
      if (stats[0] > gate.postAngerMax) blockers.push('anger_above_gate')
      if (state.node === 'N2' && stats[1] < gates.N2.postTrustMin) blockers.push('trust_below_gate')
      if (!matches || !atLeast(trace?.action.weight, gate.minWeight)) reason = 'required_action_or_weight'
      else if (stats[0] > gate.postAngerMax) reason = 'anger_above_gate'
      else if (state.node === 'N2' && stats[1] < gates.N2.postTrustMin) reason = 'trust_below_gate'
      else {
        advance = gate.target
        if (state.node === 'N1') next[gates.N1.setFlag] = true
      }
    } else if (state.node === 'N3') {
      const gate = gates.N3
      const commitment = traces.find(trace => trace.action.id === gate.action)
      reason = (acceptance ?? 'no_commitment') + (atLeast(commitment?.action.weight, gate.minWeight) ? '' : '_below_gate')
      if (acceptance !== 'accepted') blockers.push(acceptance ?? 'no_commitment')
      if (commitment && !atLeast(commitment.action.weight, gate.minWeight)) blockers.push('action_weight_below_gate')
      if (commitment && atLeast(commitment.action.weight, gate.minWeight)
        && gate.flagOutcomes.includes(acceptance as PromiseOutcome)) {
        next[gate.setFlag] = true
        if (acceptance === 'accepted' && commitment.action.id === 'B04' && commitment.action.deadlineDays != null) {
          next.acceptedDeadline = { days: commitment.action.deadlineDays, turnId: turn.id, wording: turn.text }
          boundThisTurn = true
          if (stats[2] > level.terminal.win.pursuit) advance = gate.acceptedIfPursuitPositive.target
        }
      }
    } else {
      reason = 'remaining_pursuit'
      if (stats[2] > level.terminal.win.pursuit) blockers.push(reason)
    }
    const win = level.terminal.win
    const resolved = next.meeting_resolved === win.meeting_resolved && next.report_resolved === win.report_resolved
    if (!resolved) stats[2] = Math.max(stats[2], level.bounds.unresolvedPursuitMin)
    if (resolved && stats[2] === win.pursuit) {
      next.node = win.target
      next.outcome = 'win'
      reason = 'pursuit_ended'
    } else if (advance) {
      next.node = advance
      reason = 'advanced'
      if (state.node === 'N2') {
        const keys = Object.keys(counters).filter(key => gates.N2.resetRepetition.some(id => key.startsWith(id + '_')))
        for (const key of keys) delete counters[key]
        resets.push({ reason: 'enter_n3', keys })
      } else if (advance === gates.N3.acceptedIfPursuitPositive.target) {
        const settings = gates.N3.acceptedIfPursuitPositive
        const keys = settings.resetAllRepetition ? Object.keys(counters) : []
        if (settings.resetAllRepetition) next.counters = {}
        if (settings.resetSharedPenaltyStreak) {
          if (next.streak) keys.push('provocation_or_irrelevant')
          next.streak = 0
        }
        resets.push({ reason: 'enter_n35', keys })
      }
    }
  }
  const triggers = [
    ...(stats[0] >= level.dialogue.emotionalAngerMin ? ['anger_threshold'] : []),
    ...actions.filter(action => action.id === 'B05').map(action => action.subtype),
  ]
  const mode = next.outcome === 'loss' ? 'fixed' : !next.outcome && triggers.length ? 'emotional' : 'normal'
  const angerBand = next.outcome === 'loss' ? 'failure' : level.dialogue.angerBands.find(band => stats[0] <= band.max)!.style
  const direction: ReplyDirection = next.node === 'N0' ? (reason === 'anger_above_gate' ? 'still_angry' : 'responsibility')
    : next.node === 'N1' ? (reason === 'anger_above_gate' ? 'apology_not_enough' : 'attitude_hint')
      : next.node === 'N2' ? (reason === 'trust_below_gate' ? 'credibility' : reason === 'anger_above_gate'
          ? 'still_angry' : 'report_reason')
        : next.node === 'N3' ? (acceptance === 'questioned' || acceptance === 'rejected' ? acceptance : 'ask_deadline')
          : next.node === 'N3.5' ? 'remaining_attitude' : next.node === 'N4' ? 'close' : 'fixed'
  const directive = {
    from: state.node, to: next.node, outcome: next.outcome, reason, acceptance,
    boundThisTurn, deadline: next.acceptedDeadline,
    facts: next.node === 'N0' || next.node === 'NF' ? [story.report]
      : [story.report, next.node === 'N1' ? story.attitudeHint : story.publicConflict],
    goal: story.goals[next.node],
    mode, triggers: mode === 'emotional' ? triggers : [], angerBand, direction,
    angerTrend: stats[0] > state.stats[0] ? 'rising' : stats[0] < state.stats[0] ? 'easing' : 'steady',
    blockers: next.outcome === 'win' ? [] : blockers,
    repeatedStrategy: traces.some(trace => !trace.sharedPenalty && trace.count > 1 && trace.factor < 1),
  }
  return {
    next, classification, traces, weighted, rounded, applied: mapVector(stats, (value, i) => value - state.stats[i]),
    directive, resets, sharedPenalty: { ...sharedPenalty, postCount: next.streak },
    fixedReply: next.outcome === 'loss' ? level.terminal.failure.dialogue : null,
  }
}

type ClassicScore = ReturnType<typeof stepClassic>
export type ScoredTurn = Omit<ClassicScore, 'directive' | 'classification'> & {
  classification: { actions: (Action | InquiryAction)[] }
  semantic?: SemanticClassification; settlements?: Settlement[]; rawAnger?: number
  apologyBonus?: { raw: unknown; validated: number; factor: number; applied: number; issue: string | null }
  directive: Omit<ClassicScore['directive'], 'direction'> & { direction: ReplyDirection; transitions?: Node[]; topic?: TopicLevel; neutral?: boolean;
    special?: 'probe' | 'success' | 'failed' | 'locked_retry'; knownReason?: boolean; proposedDays?: number;
    clarificationNeeded?: boolean; inquiries?: Inquiry[]; inquiryHintLevels?: number; confirmation?: 'ask' | 'declined' | 'pursuit_pending' | 'anger_pending' }
}
