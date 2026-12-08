import { effectFor, usesCharacterEffects, usesContextualRules, usesNarrativeBalance, usesReleaseRules } from './config.ts'
import type { ActionId, Level, Node, Vector } from './config.ts'
import { InvalidClassification, normalize } from './classification.ts'
import type { Action } from './classification.ts'
import type { ReplyDirection, ScoredTurn, State } from './engine.ts'
import { freshProgress } from './progression-state.ts'
import type { ActionCredit, Settlement } from './progression-state.ts'
import { emptyFacts, evidenceMatches, lastFact, rememberSemantics, validateSemantics } from './semantics.ts'
import type { MemoryEntry, SemanticClassification } from './semantics.ts'
import { addVector, angerFailureLimit, applyRounded, atLeast, mapVector, promiseOutcome, round, scoreActions, scoreVector, subtractVector } from './scoring.ts'
import type { xu } from './story.ts'
import { specialDecision } from './special.ts'
import { memoryHasSource, updateConversation } from './conversation.ts'
import { explicitMeetingApology } from './contextual-classification.ts'

type InputTurn = { id: string; text: string }
const zeros = (): Vector => [0, 0, 0]

export function finish(state: State, next: State, level: Level, story: typeof xu, semantic: SemanticClassification,
  numbers: ReturnType<typeof scoreActions>, transitions: Node[], blockers: string[], reason: string,
  direction: ReplyDirection, details: Partial<ScoredTurn['directive']> = {}, settlements: Settlement[] = []): ScoredTurn {
  const rawAnger = next.stats[0]
  const characterRules = usesCharacterEffects(state.rulesVersion)
  if (characterRules) next.stats[0] = Math.min(rawAnger, angerFailureLimit(state, level))
  const anger = next.stats[0]
  const triggers = [
    ...(anger >= level.dialogue.emotionalAngerMin ? ['anger_threshold'] : []),
    ...numbers.traces.filter(trace => trace.action.id === 'B05').map(trace => trace.action.subtype),
  ]
  const fixedLoss = next.endingId === 'E00' || next.outcome === 'loss' && next.endingId !== 'E03'
  const mode = fixedLoss ? 'fixed' : !next.outcome && triggers.length ? 'emotional' : 'normal'
  return {
    next, classification: { actions: [...semantic.actions, ...((semantic.exchange?.inquiries ?? []).map(query =>
      ({ id: level.contextualRules.inquiry.id, subtype: query.topic, weight: 0 as const, description: query.evidence })))] },
    semantic, settlements, traces: numbers.traces,
    ...(characterRules && { rawAnger }),
    weighted: numbers.weighted, rounded: numbers.rounded, applied: subtractVector(next.stats, state.stats), resets: numbers.resets,
    sharedPenalty: { ...numbers.sharedPenalty, postCount: next.streak },
    fixedReply: fixedLoss ? level.terminal.failure.dialogue : null,
    directive: {
      from: state.node, to: next.node, outcome: next.outcome, reason, direction, transitions, blockers,
      acceptance: null, boundThisTurn: false, deadline: next.acceptedDeadline,
      facts: ['N0', 'NF', 'NS1', 'NS2'].includes(next.node) ? [story.report]
        : [story.report, next.node === 'N1' ? story.attitudeHint : story.publicConflict],
      goal: story.goals[next.node], mode, triggers: mode === 'emotional' ? triggers : [],
      angerBand: fixedLoss ? 'failure'
        : (level.dialogue.angerBands.find(band => anger <= band.max) ?? level.dialogue.angerBands.at(-1)!).style,
      angerTrend: anger > state.stats[0] ? 'rising' : anger < state.stats[0] ? 'easing' : 'steady',
      repeatedStrategy: numbers.traces.some(trace => !trace.sharedPenalty && trace.count > 1 && trace.factor < 1),
      topic: semantic.topicAssessment.level, ...(semantic.exchange?.inquiries.length && { inquiries: semantic.exchange.inquiries }),
      ...(semantic.exchange?.inquiries.length && next.progress?.conversation?.hintBoostTurn === next.turnIds.length
        && { inquiryHintLevels: level.contextualRules.inquiry.maxAdditionalHintLevels }), ...details,
    },
  }
}

function settlement(event: Settlement['event'], info: MemoryEntry, credit: ActionCredit | undefined,
  level: Level): Settlement {
  const [node, subtype] = event === 'meeting' ? ['N1', 'meeting'] as const : event === 'reason' ? ['N2', 'reasonable'] as const : ['N3', 'accepted'] as const
  const paid = credit?.paid ?? zeros()
  const target = credit ? mapVector(scoreVector(effectFor(level, credit.action.id, node, subtype).value, credit.factor, credit.penalty),
    value => value * credit.action.weight) : event === 'deadline' ? [0, 0, level.flexible.noActionDeadlinePursuit] as Vector : zeros()
  return { event, informationId: `${info.turnId}:${event}`, sourceTurnId: info.turnId, sourceTurn: info.turn,
    ...(credit && { actionId: credit.id, action: credit.action, weight: credit.action.weight, factor: credit.factor }),
    paid, target, difference: subtractVector(target, paid), settled: true,
    kind: credit ? 'action_difference' : event === 'deadline' ? 'deadline_event' : 'knowledge_only' }
}

export function stepFlexible(state: State, raw: unknown, level: Level, turn: InputTurn, story: typeof xu,
  precedingInvalidResearchRequest: boolean): ScoredTurn {
  const saved = state.progress ?? freshProgress()
  const bonusRaw = usesNarrativeBalance(state.rulesVersion) && raw && typeof raw === 'object' && 'apologyBonusRaw' in raw
    ? raw.apologyBonusRaw : undefined
  const classificationCorrections = raw && typeof raw === 'object' && 'classificationCorrections' in raw
    ? raw.classificationCorrections : undefined
  const base = raw && typeof raw === 'object' ? { ...raw } : raw
  if (base && typeof base === 'object' && 'apologyBonusRaw' in base) delete base.apologyBonusRaw
  if (base && typeof base === 'object' && 'classificationCorrections' in base) delete base.classificationCorrections
  const semantic = validateSemantics(base, turn.text, saved.special.triggerText, usesContextualRules(state.rulesVersion))
  if (bonusRaw !== undefined) semantic.apologyBonusRaw = bonusRaw
  if (Array.isArray(classificationCorrections)) semantic.classificationCorrections = classificationCorrections
  if (usesNarrativeBalance(state.rulesVersion) && state.node === 'N0'
    && semantic.semanticFacts.apology?.target === 'meeting'
    && !explicitMeetingApology(turn.text)) {
    semantic.semanticFacts.apology.target = 'general'
    semantic.actions = semantic.actions.map(action => action.id === 'B01' && action.subtype === 'meeting'
      ? { ...action, subtype: 'general' } : action)
    semantic.classificationCorrections = [...semantic.classificationCorrections ?? [], {
      kind: 'apology_target', from: 'meeting', to: 'general',
      reason: 'meeting_not_disclosed_or_expressed_before_turn', evidence: semantic.semanticFacts.apology.evidence }]
  }
  if (usesReleaseRules(state.rulesVersion) && semantic.voluntaryExit) {
    const numbers = scoreActions(state, [], level)
    const next: State = { ...state, node: 'NF', outcome: 'loss', endingId: 'E03', endingReason: 'voluntary_exit',
      exitEvidence: { turnId: turn.id, text: semantic.voluntaryExit.evidence },
      stats: [...state.stats], turnIds: [...state.turnIds, turn.id], progress: saved }
    return finish(state, next, level, story, { ...semantic, actions: [] }, numbers, ['NF'], [],
      'voluntary_exit', 'voluntary_exit')
  }
  const settings = level.flexible.special
  const decision = specialDecision(semantic.specialEvent, saved.special, turn.text, state.node === settings.probeNode
    && saved.special.status === 'probing')
  if (decision === 'locked_retry') {
    const actions: Action[] = [{ id: 'B05', subtype: 'provocation', weight: 1, description: semantic.specialEvent!.evidence }]
    const score = ordinaryStep(state, { ...semantic, actions, semanticFacts: emptyFacts }, level, turn, story, false)
    return { ...score, semantic, directive: { ...score.directive, special: decision,
      direction: score.next.outcome === 'loss' ? 'fixed' : 'special_refused' } }
  }
  if (decision) {
    const numbers = { ...scoreActions(state, [], level), resets: [] }
    const next: State = { ...state, stats: [...state.stats], turnIds: [...state.turnIds, turn.id], progress: { ...saved } }
    let direction: ReplyDirection
    if (decision === 'probe') {
      next.node = settings.probeNode
      next.progress!.special = { status: 'probing', previousNode: state.node, triggerTurn: turn.id, triggerText: turn.text }
      direction = 'special_probe'
    } else if (decision === 'success') {
      next.node = settings.winNode
      next.outcome = 'win'
      next.endingId = 'E02'
      next.stats[2] = settings.wonPursuit
      next.progress!.special = { ...saved.special, status: 'succeeded', verifiedTurn: turn.id,
        ...(saved.special.status === 'untriggered' && { previousNode: state.node, triggerTurn: turn.id, triggerText: turn.text }) }
      direction = 'special_success'
    } else {
      next.stats[0] += settings.failedAnger
      next.progress!.special = { ...saved.special, status: 'locked', verifiedTurn: turn.id }
      const loss = next.stats[0] > angerFailureLimit(state, level)
      next.node = loss ? level.terminal.failure.target : saved.special.previousNode ?? level.initial.node
      next.outcome = loss ? 'loss' : null
      next.endingId = loss ? 'E00' : undefined
      direction = loss ? 'fixed' : 'special_refused'
    }
    return { ...finish(state, next, level, story, { ...semantic, actions: [] }, numbers, [next.node], [], decision, direction, { special: decision }), semantic }
  }
  return ordinaryStep(state, semantic, level, turn, story, precedingInvalidResearchRequest)
}

function ordinaryStep(state: State, semantic: SemanticClassification, level: Level, turn: InputTurn, story: typeof xu,
  precedingInvalidResearchRequest: boolean): ScoredTurn {
  const saved = state.progress ?? freshProgress()
  const { semanticFacts } = semantic
  const exchange = semantic.exchange
  if (exchange?.references.some(reference => !memoryHasSource(state, reference))) {
    throw new InvalidClassification('Unverified reference to a prior source')
  }
  const confirmation = state.node === level.flexible.finalNode ? semanticFacts.finalConfirmation : null
  const facts = { ...semanticFacts, finalConfirmation: confirmation,
    answersInvalidTask: precedingInvalidResearchRequest ? semanticFacts.answersInvalidTask : null }
  const neutral = Boolean(facts.answersInvalidTask && !facts.reportReason && !facts.proposedDeadline && !facts.apology
    && semantic.actions.every(action => action.id === 'B06' || action.id === 'B02'))
  const noScoredIntent = semantic.actions.length === 0 && !semantic.closingIntent && !Object.values(facts).some(Boolean)
  const neutralExchange = !semantic.actions.length && !confirmation && Boolean(exchange
    && (exchange.inquiries.length || exchange.references.length || exchange.remarks.length))
  if (noScoredIntent && !neutralExchange) throw new InvalidClassification('Empty turn without applicable facts')
  let actions: Action[] = neutral || !semantic.actions.length ? [] : normalize(semantic.actions, level.classification.minWeight)
  if (confirmation?.response === 'confirm') actions = actions.filter(action => action.id !== 'B04')
  const scored = scoreActions(state, actions, level)
  const numbers = neutralExchange ? { ...scored, counters: state.counters, streak: state.streak, resets: [],
    weighted: [...level.contextualRules.inquiry.effects] as Vector, rounded: [...level.contextualRules.inquiry.effects] as Vector,
    sharedPenalty: { ...scored.sharedPenalty, postCount: state.streak } } : scored
  const rawBonus = usesNarrativeBalance(state.rulesVersion) ? semantic.apologyBonusRaw : undefined
  const apologyTrace = numbers.traces.find(trace => trace.action.id === 'B01')
  const bonusIssue = !usesNarrativeBalance(state.rulesVersion) ? undefined
    : rawBonus === undefined ? 'missing' : !Number.isInteger(rawBonus) || (rawBonus as number) < 0
      || (rawBonus as number) > level.narrativeBalance.apologyBonusMax ? 'invalid_value'
        : rawBonus && !apologyTrace ? 'no_scored_apology' : undefined
  const validatedBonus = bonusIssue ? 0 : rawBonus as number
  const effectiveBonus = apologyTrace ? validatedBonus * apologyTrace.factor : 0
  if (effectiveBonus) {
    numbers.weighted = addVector(numbers.weighted, [-effectiveBonus, 0, 0])
    numbers.rounded = mapVector(numbers.weighted, round)
    numbers.stats = applyRounded(state.stats, numbers.rounded, level)
  }
  const turnNumber = state.turnIds.length + 1
  const memory = rememberSemantics(saved.memory, facts, turn.id, turnNumber)
  const credits: ActionCredit[] = numbers.traces.filter(trace => ['B01', 'B02', 'B04'].includes(trace.action.id)).map(trace => ({
    id: `${turn.id}:${trace.action.id}`, turnId: turn.id, turn: turnNumber, node: state.node, action: trace.action,
    factor: trace.factor, penalty: trace.penalty, paid: mapVector(trace.adjusted, value => value * trace.action.weight),
  }))
  const progress = { ...saved, memory, credits: [...saved.credits, ...credits], settlements: [...saved.settlements],
    ...(usesContextualRules(state.rulesVersion) && { conversation: updateConversation(state, exchange, turn.id) }) }
  const next: State = { ...state, stats: numbers.stats, progress, streak: numbers.streak,
    counters: numbers.counters, turnIds: [...state.turnIds, turn.id] }
  if (usesReleaseRules(state.rulesVersion) && apologyTrace) {
    next.apologyTurnIds = [...new Set([...(state.apologyTurnIds ?? []), turn.id])]
  }
  const gates = level.transitions
  const balanced = usesNarrativeBalance(state.rulesVersion)
  const normal = level.terminal.win
  const options = level.flexible
  const transitions: Node[] = []
  const blockers: string[] = []
  const paidThisTurn: Settlement[] = []
  const advance = (node: Node) => { next.node = node; transitions.push(node) }
  const angerLimit = angerFailureLimit(state, level)
  const failIfAngry = () => {
    if (next.stats[0] <= angerLimit) return false
    advance(level.terminal.failure.target)
    next.outcome = 'loss'
    next.endingId = 'E00'
    blockers.push('anger_limit')
    return true
  }

  // Difference calculations carry unrounded contributions from their historical source. Round cumulative deltas
  // within this turn, and apply only the incremental rounded change at each checkpoint before clamping.
  const preview = (delta: Vector) => applyRounded(next.stats,
    subtractVector(mapVector(addVector(numbers.weighted, delta), round), numbers.rounded), level)
  const settle = (value: Settlement) => {
    next.stats = preview(value.difference)
    numbers.weighted = addVector(numbers.weighted, value.difference)
    numbers.rounded = mapVector(numbers.weighted, round)
    progress.settlements.push(value)
    paidThisTurn.push(value)
  }
  const creditFor = (item: MemoryEntry, id: ActionId) => progress.credits.find(credit => credit.turnId === item.turnId
    && credit.action.id === id && credit.action.description && evidenceMatches(credit.action.description, item.value.evidence)
    && !progress.settlements.some(value => value.actionId === credit.id))
  const reason = lastFact(memory, 'reportReason')
  if (reason && progress.reason !== 'recognized') progress.reason = 'provided'
  const offer = lastFact(memory, 'proposedDeadline')
  const withdrawal = lastFact(memory, 'deadlineWithdrawal')
  const latestSpoken = progress.conversation?.commitments?.at(-1)
  const pendingVague = latestSpoken && latestSpoken.days === null && (!offer || latestSpoken.turn >= offer.turn)
    && (!withdrawal || latestSpoken.turn > withdrawal.turn)
  const deadline = offer && !pendingVague && (!withdrawal || withdrawal.turn <= offer.turn) ? offer : undefined
  const validDeadline = deadline && deadline.value.days >= level.promise.deadlineDaysMin && deadline.value.days <= level.promise.deadlineDaysMax
    ? deadline : undefined
  if (!next.acceptedDeadline) progress.deadline = !deadline ? (pendingVague ? 'proposed' : 'unknown')
    : validDeadline?.turnId !== lastFact(saved.memory, 'proposedDeadline')?.turnId ? 'proposed' : saved.deadline === 'unknown' ? 'proposed' : saved.deadline
  let acceptance: ScoredTurn['directive']['acceptance'] = null
  let boundThisTurn = false
  let confirmStatus: ScoredTurn['directive']['confirmation']
  let direction: ReplyDirection = 'responsibility'

  if (!failIfAngry() && !neutral) {
    for (let i = 0; i < options.maxTransitions; i++) {
      const node = next.node
      if (node === 'N0') {
        const qualify = [...progress.credits].reverse().find(credit => credit.action.id === 'B01' && atLeast(credit.action.weight, gates.N0.minWeight))
        if (!qualify) blockers.push('apology_missing')
        if (next.stats[0] > gates.N0.postAngerMax) blockers.push('anger_above_gate')
        if (blockers.length) break
        // N0 acknowledges the apology gate. It never draws an additional award from its action credit.
        progress.responsibility = true
        advance(gates.N0.target)
      } else if (node === 'N1') {
        const apology = memory.apology?.findLast(item => item.value.target === 'meeting' && (balanced
          ? (creditFor(item, 'B01')?.action.weight ?? 0) > level.narrativeBalance.meetingWeightExclusive + 1e-9
          : atLeast(creditFor(item, 'B01')?.action.weight, gates.N1.minWeight)))
        const payout = apology && settlement('meeting', apology, creditFor(apology, 'B01'), level)
        if (!payout) blockers.push('meeting_apology_missing')
        if ((payout ? preview(payout.difference) : next.stats)[0] > (balanced ? level.narrativeBalance.meetingAngerMax : gates.N1.postAngerMax)) blockers.push('anger_above_gate')
        if (!payout || blockers.length) break
        settle(payout)
        if (failIfAngry()) break
        next[gates.N1.setFlag] = true
        advance(gates.N1.target)
      } else if (node === 'N2') {
        const credible = reason?.value.quality === 'reasonable' ? reason : undefined
        const linked = credible && creditFor(credible, 'B02')
        const usable = linked?.action.id === 'B02' && linked.action.subtype === 'reasonable' && linked.action.relevant && linked.action.target === 'lateReport'
          ? linked : undefined
        const payout = credible && settlement('reason', credible, usable, level)
        const [anger, trust] = payout ? preview(payout.difference) : next.stats
        if (!payout) blockers.push(reason ? 'report_explanation_unclear' : 'report_explanation_missing')
        if (anger > (balanced ? level.narrativeBalance.reasonAngerMax : gates.N2.postAngerMax)) blockers.push('anger_above_gate')
        if (trust < gates.N2.postTrustMin) blockers.push('trust_below_gate')
        if (!payout || blockers.length) break
        settle(payout)
        if (failIfAngry()) break
        progress.reason = 'recognized'
        advance(gates.N2.target)
        const keys = Object.keys(next.counters).filter(key => gates.N2.resetRepetition.some(id => key.startsWith(`${id}_`)))
        for (const key of keys) delete next.counters[key]
        numbers.resets.push({ reason: 'enter_n3', keys })
      } else if (node === 'N3') {
        if (!validDeadline) {
          acceptance = deadline ? 'unreasonable' : null
          blockers.push(deadline ? 'unreasonable' : pendingVague ? 'unclear_commitment' : 'no_commitment')
          break
        }
        acceptance = promiseOutcome(state.node === 'N3' ? state.stats : next.stats, level)
        if (acceptance !== 'accepted') {
          if (acceptance === 'questioned') {
            next[gates.N3.setFlag] = true
            progress.deadline = 'questioned'
          }
          blockers.push(acceptance)
          break
        }
        const linked = creditFor(validDeadline, 'B04')
        const usable = linked?.action.id === 'B04' && linked.action.subtype === 'reasonable'
          && linked.action.deadlineDays === validDeadline.value.days ? linked : undefined
        settle(settlement('deadline', validDeadline, usable, level))
        if (failIfAngry()) break
        next.acceptedDeadline = { days: validDeadline.value.days, turnId: validDeadline.turnId, wording: validDeadline.value.evidence }
        next[gates.N3.setFlag] = true
        progress.deadline = 'accepted'
        boundThisTurn = true
        if (next.stats[2] > normal.pursuit) {
          const settings = gates.N3.acceptedIfPursuitPositive
          advance(settings.target)
          const keys = settings.resetAllRepetition ? Object.keys(next.counters) : []
          if (settings.resetAllRepetition) next.counters = {}
          if (settings.resetSharedPenaltyStreak) {
            if (next.streak) keys.push('provocation_or_irrelevant')
            next.streak = 0
          }
          numbers.resets.push({ reason: 'enter_n35', keys })
          break
        }
        advance(options.finalNode)
        confirmStatus = 'ask'
        break
      } else if (node === 'N3.5') {
        if (next.meeting_resolved && progress.reason === 'recognized' && next.acceptedDeadline && next.stats[2] === normal.pursuit) {
          advance(options.finalNode)
          confirmStatus = 'ask'
        } else blockers.push('remaining_pursuit')
        break
      } else if (node === options.finalNode) {
        const changedDate = exchange?.commitment?.days === null
          || facts.proposedDeadline && facts.proposedDeadline.days !== next.acceptedDeadline?.days
        const rejected = Boolean(facts.deadlineWithdrawal || changedDate || confirmation?.response === 'decline')
        const disruptive = numbers.traces.some(trace => trace.action.id === 'B05')
        if (rejected) progress.finalConfirmed = false
        else if (confirmation?.response === 'confirm' && next.acceptedDeadline) progress.finalConfirmed = true
        const release = usesReleaseRules(state.rulesVersion)
        const closureReason = !rejected && !disruptive && release
          ? progress.finalConfirmed ? 'explicit_confirmation' as const
            : semantic.closingIntent?.kind === 'natural_closing' ? 'natural_closing' as const
              : (next.apologyTurnIds?.length ?? 0) >= 2 ? 'sufficient_apologies' as const : undefined
          : progress.finalConfirmed ? 'explicit_confirmation' as const : undefined
        if (next.meeting_resolved && next.report_resolved && progress.reason === 'recognized' && next.acceptedDeadline && closureReason
          && next.stats[2] === normal.pursuit && (!balanced || next.stats[0] <= level.narrativeBalance.reconciliationAngerMax)) {
          advance(normal.target)
          next.outcome = 'win'
          next.endingId = 'E01'
          if (release) next.closureReason = closureReason
        } else {
          if (next.stats[2] > normal.pursuit) blockers.push('remaining_pursuit')
          if (!closureReason) blockers.push(release ? 'closing_intent_missing' : 'final_confirmation_missing')
          if (balanced && closureReason && next.stats[0] > level.narrativeBalance.reconciliationAngerMax) blockers.push('anger_above_reconciliation_gate')
          confirmStatus = rejected ? 'declined'
            : progress.finalConfirmed ? next.stats[2] > normal.pursuit ? 'pursuit_pending' : balanced ? 'anger_pending' : 'pursuit_pending' : 'ask'
        }
        break
      } else break
    }
  }
  if (!next.outcome && !neutral && !neutralExchange && (!next.meeting_resolved || !next.report_resolved)) {
    next.stats[2] = Math.max(level.bounds.unresolvedPursuitMin, next.stats[2])
  }
  if (next.node === 'N0' && blockers.includes('anger_above_gate') && !blockers.includes('apology_missing')) direction = 'still_angry'
  if (next.node === 'N1') direction = blockers.includes('meeting_apology_missing') ? 'attitude_hint' : 'apology_not_enough'
  if (next.node === 'N2') direction = reason && blockers.includes('trust_below_gate') ? 'credibility'
    : blockers.includes('anger_above_gate') ? 'still_angry' : 'report_reason'
  if (next.node === 'N3') direction = acceptance === 'questioned' || acceptance === 'rejected' ? acceptance : 'ask_deadline'
  if (next.node === 'N3.5') direction = 'remaining_attitude'
  if (next.node === options.finalNode) direction = 'confirm_deadline'
  if (next.node === 'N4') direction = 'close'
  if (next.node === 'NF') direction = 'fixed'
  return { ...finish(state, next, level, story, { ...semantic, semanticFacts: facts }, numbers, transitions, blockers,
    next.outcome === 'loss' ? 'anger_limit' : next.outcome === 'win' ? (next.closureReason ?? 'final_confirmation') : transitions.length ? 'advanced' : 'stay', direction,
    { boundThisTurn, acceptance, neutral, knownReason: Boolean(reason), proposedDays: !next.acceptedDeadline ? validDeadline?.value.days : undefined,
      ...(pendingVague && !next.acceptedDeadline && { clarificationNeeded: true }),
      confirmation: confirmStatus }, paidThisTurn),
    ...(usesNarrativeBalance(state.rulesVersion) && { apologyBonus: { raw: rawBonus ?? null, validated: validatedBonus,
      factor: apologyTrace?.factor ?? 0, applied: effectiveBonus, issue: bonusIssue ?? null } }) }
}
