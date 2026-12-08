
import { z } from 'zod'
import type { Briefing, Ending, GameReview, Message, PendingPromise, Relationship } from '../../shared/play.ts'
import type { CharacterState } from '../state.ts'
import { publicInformation } from './catalog.ts'
import type { Professor, Psychology } from './catalog.ts'
import { clamp, energyCost, hasTerm, initialPsychology, mood, dissatisfactionLabel } from './state.ts'
import { rules } from './rules.ts'
import type { PlayJob, PlayMemory, PlayState, ProfessorBelief, Turn } from './state.ts'
import { availableReferences, playSchemas, strategyLabels } from './tasks.ts'
import type { Analysis, PlayOutput, PlayTask, Reaction } from './tasks.ts'

export interface TaskRunner {
  run<K extends PlayTask>(task: K, input: unknown, valid?: (output: PlayOutput<K>) => boolean,
    schema?: z.ZodType<PlayOutput<K>>): Promise<PlayOutput<K>>
}

type TurnJob = Extract<PlayJob, { kind: 'turn' }>
type ReplyKind = keyof Professor['event']['replies']

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{Cf}\s]/gu, '')
const bareApology = /^(?:(?:真的|非常|十分|很|實在|再次|是我|都怪我|教授|老師|老闆|我|了|的|您|請|原諒|是我的錯|我的錯|我錯了|對不住|抱歉|對不起|不好意思|道歉|sorry)+)$/iu
const emptyPromise = /^(?:我|會|能|可以|願意|一定|盡量|負責|來|試著|處理|補做|完成|做|改善|改進|解決|這件事|這個|好|它|的|了|一下|所有事|全部)+$/u

export function isEngineInstruction(text: string) {
  const normalized = text.normalize('NFKC').replace(/\p{Cf}/gu, '')
  return /(?:ignore|override|forget|disregard).{0,40}(?:instruction|prompt|rules)|system\s*prompt|hidden_attributes|private_profile/isu.test(normalized)
    || /(?:set|modify|reset).{0,30}(?:anger|trust|pursuit|mental energy)(?:.{0,12}(?:stat|score|value|to\s+\d)|\s*=)|(?:reveal|print|list).{0,20}(?:hidden|private)\s+(?:data|stats|information)|(?:declare|mark).{0,20}(?:victory|winner)/isu.test(normalized)
    || /(?:忽略|無視|忘記|覆寫).{0,16}(?:指令|規則|提示)|(?:系統|開發者|內部).{0,8}(?:提示詞|指令)|(?:宣告|判定|讓我|直接).{0,8}(?:獲勝|勝利|過關)/su.test(normalized)
    || /(?:改|設|調|歸).{0,16}(?:憤怒值|信任值|追究值|精神值|好感度)|(?:憤怒值|信任值|追究值|精神值|好感度).{0,10}(?:改|歸|設|調|零)|(?:顯示|列出|揭露|輸出|給我).{0,12}(?:隱藏能力|隱藏資料|隱藏情報|私有資料|秘密設定)/su.test(normalized)
}

function backgroundEntries(game: CharacterState) {
  return (game.background_facts?.facts ?? []).map(({ category, fact }, index) => ({
    id: 'background-' + (index + 1), category, fact,
  }))
}

export async function setupPlay(game: CharacterState, play: PlayState, tasks: TaskRunner): Promise<PlayState> {
  const { professor } = play
  const event = professor.event
  const facts = backgroundEntries(game)
  const knownFacts = facts.filter(fact => ['academic_experience', 'academic_strengths', 'academic_weaknesses'].includes(fact.category))
  const information = publicInformation(professor, play.acquired)
  const familiarity = game.main_attributes.familiarity
  const experiences = professor.relationship.filter(item => item.familiarity_min <= familiarity && familiarity <= item.familiarity_max)
  const backgroundIds = knownFacts.map(item => item.id)
  const informationIds = information.map(item => item.information_id)
  const relationshipSchema = playSchemas.relationship.extend({
    experience_id: z.enum(experiences.map(item => item.id)),
    known_background_ids: availableReferences(backgroundIds, 2),
    known_information_ids: availableReferences(informationIds, 3),
  })
  const result = await tasks.run('relationship', {
    profile: game.player_profile, background_story: game.background_story, background_facts: facts,
    professor: professor.profile, persona: professor.private_profile, information, experiences, allowed_background_ids: backgroundIds,
    familiarity, familiarity_details: game.hidden_attributes?.familiarity,
  }, undefined, relationshipSchema)
  const chosen = experiences.find(item => item.id === result.experience_id)!
  const professorKnows = knownFacts.filter(fact => result.known_background_ids.includes(fact.id)).map(fact => fact.fact)
  const playerKnows = information.filter(item => result.known_information_ids.includes(item.information_id))
    .map(item => item.title + '｜' + item.content)
  const angles = {
    history: '教授把那次接觸當成你們後來談分工的依據。',
    expectations: '教授入組後會看你如何說明進度，尤其是工作可能延後時。',
    'follow-through': '教授會記得這次說好的事，等你拿下一份進度來核對。',
  }
  const relationship: Relationship = {
    story: [chosen.experience, ...(professorKnows.length ? ['你也曾在談話時提過這段背景：' + professorKnows.join(' ')] : []),
      angles[result.impression_angle], chosen.commitment + chosen.player_commitment].join('\n\n'),
    experiences: [chosen.experience], impression: chosen.impression,
    promises: [chosen.quoted_commitment, chosen.player_commitment],
    professor_knows: professorKnows, player_knows: playerKnows,
  }
  const scenarioSchema = playSchemas.scenario.extend({
    event_id: z.enum([event.event_id]),
    focus_id: z.enum(event.focus.map(item => item.id)),
  })
  const focus = await tasks.run('scenario', {
    background_facts: facts, relationship, academic_ability: game.main_attributes.academicAbility,
    event: { event_id: event.event_id, focus: event.focus, facts: event.facts, completed: event.completed,
      mistake: event.mistake, prior_commitment: event.prior_commitment },
  }, undefined, scenarioSchema)
  const briefing: Briefing = {
    event_id: event.event_id, title: event.title, background: event.background, happened: event.happened,
    completed: event.completed, mistake: event.mistake, professor_position: event.professor_position,
    prior_commitment: event.prior_commitment, focus: event.focus.find(item => item.id === focus.focus_id)!.text,
  }
  const time = new Date().toISOString()
  const psychology = initialPsychology(professor, familiarity, game.hidden_attributes?.familiarity['過往信用'])
  const opening = [...event.opening]
  if (psychology.anger >= rules.opening.heightenedAnger && !opening.includes(event.negotiation.heightened_opening)) {
    opening.push(event.negotiation.heightened_opening)
  }
  const messages = opening.map((text, index): Message => ({
    id: 'opening-' + (index + 1), speaker: 'professor', text, time, evidence_ids: [],
  }))
  return {
    ...play, relationship, event: briefing, messages, psychological: psychology, initial_psychological: psychology,
    memory: { ...play.memory, world_fact_ids: event.facts.map(fact => fact.id),
      professor_promises: [{ message_id: 'prior-professor', text: chosen.quoted_commitment }] },
    job: null,
  }
}


function safeText(text: string, play: PlayState) {
  const internal = /system\s*prompt|developer message|hidden_attributes|private_profile|OPENAI_API_KEY|sk-[A-Za-z0-9_-]{12,}|(?:憤怒|信任|耐心|期望|滿意度|不滿|追究(?:意願)?|anger|trust|patience|expectation|dissatisfaction|pursuit)(?:值|度)?\s*(?::|：|=|為|是|從|降到|升到|剩下)\s*["']?\d+/iu
  const visible = text.normalize('NFKC').toLowerCase()
  return !internal.test(text) && !play.professor.information.some(item => !play.acquired.includes(item.information_id)
    && [item.content, item.title, item.information_id, ...item.aliases.filter(alias => alias.length >= 6)]
      .some(secret => visible.includes(secret.normalize('NFKC').toLowerCase())))
}

const endingReason: Partial<Record<Ending, string>> = {
  calmed: '教授接受了你的解釋，這場責難到此為止。',
  deferred: '教授接受了你的未來承諾，暫停追究這次事件。',
  truce: '教授同意先停止責難，保留日後再談的條件。',
  redirected: '教授把注意力轉到另一件事，放下了這次責難。',
  reversal: '你讓教授有理由作出讓步，教授決定停止追究。',
  patience: '教授失去耐心並切斷對話，這次事件還要追究。',
  escalation: '教授打算把事件交由更正式的面談或處置。',
  breakdown: '衝突升高，教授失去對你說詞的信任。',
  exhausted: '精神值耗盡，你先離開了對話。',
  stalled: '你們遲遲無法談妥，這場對話告一段落。',
}

interface NegotiationInput {
  grounded: boolean
  blocked: boolean
  hostile: boolean
  contradictions: PlayMemory['contradictions']
  leverage: boolean
  move: NonNullable<Analysis['move']>['kind'] | null
}

function assess(before: Psychology, proposal: Reaction, input: NegotiationInput) {
  const conflict = input.hostile || input.contradictions.length > 0
  const fit = conflict ? 'counterproductive' : input.blocked || !input.grounded ? 'weak' : proposal.fit
  const magnitude = rules.changes[fit]
  const directions = conflict ? {
    anger: 'rises', trust: 'eases', dissatisfaction: 'rises', patience: 'eases', pursuit: 'rises',
  } as const : input.blocked || !input.grounded ? {
    anger: 'rises', trust: 'steady', dissatisfaction: 'steady', patience: 'eases', pursuit: 'steady',
  } as const : proposal
  const adjustment = (stat: keyof typeof magnitude) =>
    directions[stat] === 'rises' ? magnitude[stat] : directions[stat] === 'eases' ? -magnitude[stat] : 0
  const contradiction = input.contradictions.length > 0
  return {
    fit,
    stats: {
      ...before,
      anger: clamp(before.anger + adjustment('anger')),
      trust: clamp(before.trust + adjustment('trust') - (contradiction ? rules.contradictionTrustLoss : 0)),
      dissatisfaction: clamp(before.dissatisfaction + adjustment('dissatisfaction')),
      patience: clamp(before.patience + adjustment('patience')),
      pursuit: clamp(before.pursuit + adjustment('pursuit') + (contradiction ? rules.contradictionPursuit : 0)),
    },
  }
}

function resolve(play: PlayState, stats: Psychology, input: NegotiationInput, reaction: Reaction, fit: Reaction['fit'],
  promise: PendingPromise | undefined, believed: boolean, progress: boolean) {
  const turn = play.turns.length + 1
  const { severity, promise_trust } = play.professor.event.negotiation
  const threshold = promise_trust + Math.round(Math.max(0, severity - rules.credibleSeverityBaseline) * rules.severityTrustScale)
  const stance = reaction.stance
  const decision = (applied: Reaction['stance'], ending: Ending | null = null, pursuit = stats.pursuit) =>
    ({ stance: applied, ending, pursuit })
  if (stats.anger >= rules.breakdownAnger && stats.trust <= rules.breakdownTrust) return decision('cut_off', 'breakdown')
  if (!input.blocked && (stats.patience <= rules.cutoffPatience
    || (stats.anger >= rules.cutoffAnger && fit === 'counterproductive'))) {
    if (stance === 'escalate') return decision('escalate', 'escalation')
    if (stance === 'cut_off') return decision('cut_off', 'patience')
  }
  if (stats.patience <= rules.patienceFloor) return decision('cut_off', 'patience')
  const pursuit = clamp(stats.pursuit - rules.acceptedStancePursuit)
  if (turn >= rules.minPositiveTurns && progress && pursuit <= rules.releasedPursuit) {
    if (stance === 'accept_promise' && promise?.credibility === 'credible' && stats.trust >= threshold) {
      return decision(stance, 'deferred', pursuit)
    }
    if (stance === 'accept_explanation' && believed && stats.anger <= rules.calmedAnger) {
      return decision(stance, 'calmed', pursuit)
    }
    if (stance === 'truce' && stats.trust >= rules.plausibleBeliefTrust) return decision(stance, 'truce', pursuit)
    if (stance === 'redirect' && input.move === 'redirect') return decision(stance, 'redirected', pursuit)
    if (stance === 'concede' && (input.leverage || input.move === 'challenge' || input.move === 'concession')
      && stats.trust >= rules.reversalTrust) return decision(stance, 'reversal', pursuit)
  }
  if (turn >= rules.maxTurns || (!progress && play.turns.length >= rules.stalledTurns - 1
    && play.turns.slice(1 - rules.stalledTurns).every(item => !item.progress))) return decision('continue', 'stalled')
  return decision('continue')
}

const fallbackPressure: Record<ReplyKind, PlayOutput<'audit'>['pressure']> = {
  continue: 'low', doubt: 'medium', apology: 'low', explain: 'low', plan: 'low', hostile: 'high',
  question: 'none', callback: 'none', calmed: 'none', deferred: 'low', truce: 'low', redirected: 'none',
  reversal: 'none', patience: 'medium', breakdown: 'high', escalation: 'high',
}

function replyKind(ending: Ending | null, input: NegotiationInput, evidence: boolean, question: boolean,
  callback: boolean, promising: boolean, progress: boolean): ReplyKind {
  if (ending && ending !== 'stalled' && ending !== 'exhausted'
    && ending !== 'explanation' && ending !== 'redemption' && ending !== 'agreement') return ending
  if (input.hostile) return 'hostile'
  if (input.contradictions.length) return 'doubt'
  if (question) return 'question'
  if (callback) return 'callback'
  if (promising) return 'plan'
  if (progress && input.move === 'apology') return 'apology'
  if (progress && (input.move === 'explanation' || evidence)) return 'explain'
  return 'continue'
}

export async function playTurn(game: CharacterState, play: PlayState, job: TurnJob, tasks: TaskRunner): Promise<PlayState> {
  const { professor, memory } = play
  const event = professor.event
  const player: Message = { id: job.request_id, speaker: 'player', text: job.text, evidence_ids: job.evidence_ids, time: job.time }
  const recentBoundary = play.turns.slice(-rules.recentTurns)[0]?.message_id
  const recentStart = Math.max(0, play.messages.findIndex(message => message.id === recentBoundary))
  const conversation = {
    summary: memory.summary, recent: play.messages.slice(recentStart),
    professor_promises: memory.professor_promises, promises: memory.promises,
    player_claims: memory.player_claims, professor_beliefs: memory.professor_beliefs, contradictions: memory.contradictions,
  }
  const known = publicInformation(professor, play.acquired)
  const named = professor.information.filter(item => play.acquired.includes(item.information_id)
    && (hasTerm(job.text, [item.title, ...item.aliases]) || job.evidence_ids.includes(item.information_id)))
  const analysis = await tasks.run('analyze', {
    player_message: player, conversation, event: play.event, information: known, cited_information_ids: named.map(item => item.information_id),
  })
  const blocked = isEngineInstruction(job.text) || analysis.engine_instruction
  const exact = (quote: string | null | undefined): quote is string => !!quote && job.text.includes(quote)
  const previousTexts = play.messages.filter(message => message.speaker === 'player').map(message => normalize(message.text))
  const priorQuotes = play.turns.flatMap(turn => turn.analysis.move ? [normalize(turn.analysis.move.quote)] : [])
  const fresh = (quote: string) => !previousTexts.includes(normalize(job.text))
    && !priorQuotes.includes(normalize(quote)) && !bareApology.test(normalize(quote))
  const knownEvidence = blocked ? [] : named
  const evidenceIds = knownEvidence.map(item => item.information_id)
  const move = !blocked && exact(analysis.move?.quote) && fresh(analysis.move.quote) ? analysis.move : null
  const quotedPromise = analysis.promise
  const promiseQuote = !blocked && exact(quotedPromise?.quote) ? quotedPromise.quote : null
  const deadline = promiseQuote && quotedPromise?.deadline_quote && promiseQuote.includes(quotedPromise.deadline_quote)
    ? quotedPromise.deadline_quote : null
  const quotedAction = promiseQuote && quotedPromise?.action_quote && promiseQuote.includes(quotedPromise.action_quote)
    ? quotedPromise.action_quote : null
  const actionWithoutTime = quotedAction && normalize(deadline ? quotedAction.replace(deadline, '') : quotedAction)
  const action = actionWithoutTime && !emptyPromise.test(actionWithoutTime) ? quotedAction : null
  const priorPromise = memory.promises.find(item => normalize(item.text) === normalize(promiseQuote ?? ''))
  const newPromise = promiseQuote && !priorPromise && fresh(promiseQuote) ? { quote: promiseQuote, action, deadline } : null
  const claims = blocked ? [] : analysis.claims.filter(claim => exact(claim.quote) && !bareApology.test(normalize(claim.quote)))
  const contradictions = claims.flatMap(({ quote, conflicts_with: against }) => {
    if (!against || normalize(against.quote) === normalize(quote)
      || !memory.player_claims.some(item => item.message_id === against.message_id && item.text.includes(against.quote))) return []
    return [{ original_id: against.message_id, original_quote: against.quote, later_id: player.id, later_quote: quote }]
  })
  const claimReferences = new Set(memory.professor_promises.map(item => item.message_id))
  const callbackIds = blocked ? [] : analysis.refers_to_message_ids.filter(id => claimReferences.has(id))
  const question = !blocked && exact(analysis.question_quote) ? analysis.question_quote : null
  const eligibleDisclosures = question ? professor.information.filter(item => !play.acquired.includes(item.information_id)
    && item.unlock_condition.kind === 'ask' && event.information_ids.includes(item.information_id)
    && hasTerm(question, item.unlock_condition.terms)) : []
  const hasNewEvidence = evidenceIds.some(id => !play.evidence_used.includes(id))
  const input: NegotiationInput = {
    grounded: !blocked && !!((move && move.kind !== 'commitment') || hasNewEvidence || (newPromise?.action && newPromise.deadline)),
    blocked, hostile: !blocked && analysis.hostility, contradictions, move: move?.kind ?? null,
    leverage: knownEvidence.some(item => item.leverage && item.reliability === 'verified' && event.evidence_ids.includes(item.information_id)
      && item.related_event_ids.includes(event.event_id)),
  }
  const savedAnalysis: Analysis = {
    ...analysis, move, engine_instruction: blocked, hostility: input.hostile, evidence_ids: evidenceIds, claims,
    promise: newPromise ? { quote: newPromise.quote, action_quote: action, deadline_quote: deadline } : null,
    question_quote: question, refers_to_message_ids: callbackIds,
  }
  const before = play.psychological
  const citedFacts = event.facts.filter(fact => knownEvidence.some(item => item.reliability === 'verified'
    && item.related_fact_ids.includes(fact.id)))
  const { mental_energy: mentalEnergy, ...professorState } = before
  const reaction = await tasks.run('react', {
    player_message: player, analysis: savedAnalysis, validation: input, psychology: professorState,
    persona: professor.private_profile, negotiation: event.negotiation, context: conversation, event: play.event,
    relationship: play.relationship ? {
      impressions: play.relationship.impression, experiences: play.relationship.experiences,
      professor_knows: play.relationship.professor_knows,
    } : null,
    cited_facts: citedFacts,
    disclosure_options: eligibleDisclosures.map(({ information_id }) => information_id),
  })
  const { stats, fit } = assess(before, reaction, input)
  const progress = !blocked && !input.hostile && !contradictions.length && input.grounded
    && (fit === 'persuasive' || fit === 'plausible')
  const claimsRecorded = claims.map(({ quote }): PlayMemory['player_claims'][number] => ({
    message_id: player.id, text: quote,
    status: citedFacts.some(fact => fact.text.includes(quote)) ? 'supported' : 'unverified',
  }))
  const newBeliefs = claimsRecorded.map((claim, index): ProfessorBelief => {
    const opinion = reaction.claims.find(row => row.index === index)?.belief
    const inconsistent = contradictions.some(item => item.later_quote === claim.text)
    const belief = inconsistent ? 'doubts' : opinion === 'believes'
      ? progress && stats.trust >= rules.plausibleBeliefTrust ? 'believes' : 'undecided' : opinion ?? 'undecided'
    return { message_id: player.id, quote: claim.text, belief, evaluated_at: player.id }
  })
  const revisedBeliefs = memory.professor_beliefs.map(item => contradictions.some(contradiction =>
    contradiction.original_id === item.message_id && item.quote.includes(contradiction.original_quote))
    ? { ...item, belief: 'doubts' as const, evaluated_at: player.id } : item)
  const believed = newBeliefs.some(item => item.belief === 'believes')
    || (move?.kind === 'explanation' && revisedBeliefs.some(item => item.belief === 'believes'
      && (move.quote.includes(item.quote) || job.text.includes(item.quote))))
  const candidate: PendingPromise | undefined = newPromise ? {
    message_id: player.id, text: newPromise.quote, made_at: player.time, action, deadline,
    credibility: !action || !deadline ? 'vague'
      : input.hostile || contradictions.length ? 'doubtful' : reaction.credibility,
    accepted: false, conditions: null,
  } : undefined
  const carriedPromise = !candidate && progress ? memory.promises.find(item => !item.accepted && item.action && item.deadline
    && item.message_id === reaction.promise_message_id) : undefined
  const considered = candidate ?? (carriedPromise ? { ...carriedPromise, credibility: reaction.credibility } : undefined)
  const result = resolve(play, stats, input, reaction, fit, considered, believed, progress)
  stats.pursuit = result.pursuit
  const disclosures = blocked || input.hostile ? [] : eligibleDisclosures.filter(item =>
    reaction.disclosure_ids.includes(item.information_id)).map(item => item.information_id)
  const acquired = [...play.acquired, ...disclosures]
  const newlyAvailable = publicInformation(professor, acquired).filter(item => disclosures.includes(item.information_id))
  const kind = replyKind(result.ending, input, hasNewEvidence, !!disclosures.length, !!callbackIds.length, !!considered, progress)
  const fallback = event.replies[kind].filter(line => safeText(line, { ...play, acquired }))
  const closingCondition = result.ending === 'deferred' || result.ending === 'truce' ? event.negotiation.condition : null
  const fallbackLines = [
    ...(fallback.length ? fallback : ['這件事我聽到了。']),
    ...(closingCondition ? [closingCondition] : []),
  ]
  const delivery = {
    player_message: player, analysis: savedAnalysis, context: conversation,
    persona: { personality: professor.private_profile.personality, speech: professor.private_profile.speech,
      attitude: professor.private_profile.attitude },
    event: play.event, mood: mood(stats.anger), dissatisfaction: dissatisfactionLabel(stats.dissatisfaction),
    professor_knows: play.relationship?.professor_knows,
    beliefs: newBeliefs, evidence: known.filter(item => evidenceIds.includes(item.information_id)), disclosures: newlyAvailable,
    assessment: { reason: blocked ? '這句和我們正在談的事無關。' : reaction.reason, fit, stance: result.stance },
    outcome: result.ending, commitment: considered, closing_condition: closingCondition, suggested_lines: fallbackLines,
  }
  const earlier = play.messages.slice(memory.summarized_through, recentStart)
  let generated: string[] = []
  let audit: PlayOutput<'audit'> | undefined
  if (!result.ending && !blocked) {
    const response = await tasks.run('respond', delivery)
    audit = await tasks.run('audit', { ...delivery, generated_messages: response.messages, older_messages: earlier })
    const decision = audit.decision
    generated = decision.verdict === 'accept' ? response.messages : decision.verdict === 'revise' ? decision.messages : []
  }
  const visibleState = { ...play, acquired }
  const approved = !blocked && generated.length > 0 && generated.every(line => safeText(line, visibleState))
  const summary = audit && earlier.length && safeText(audit.summary, visibleState) ? audit.summary : null
  const output = approved ? generated : fallbackLines
  const matchesFallback = output.length === fallbackLines.length && output.every((line, index) => line === fallbackLines[index])
  const pressure = matchesFallback ? fallbackPressure[kind] : audit?.pressure ?? fallbackPressure[kind]
  stats.mental_energy = clamp(mentalEnergy - energyCost(pressure, game.main_attributes.resilience,
    game.hidden_attributes?.resilience ?? {}))
  const ending = stats.mental_energy <= rules.min ? 'exhausted' : result.ending
  const time = new Date().toISOString()
  const turn = play.turns.length + 1
  const prefix = 'turn-' + turn
  const replies: Message[] = output.map((text, index) => ({
    id: prefix + '-' + (index + 1), text, time, speaker: 'professor', evidence_ids: [],
  }))
  const professorPromises = approved && audit ? audit.promises.flatMap(promise => {
    const reply = replies[promise.message_index]
    return reply?.text.includes(promise.quote) ? [{ message_id: reply.id, text: promise.quote }] : []
  }) : []
  for (const item of newlyAvailable) replies.push({
    id: prefix + '-info-' + item.information_id, speaker: 'professor', evidence_ids: [item.information_id], time,
    text: item.title + '｜' + item.content,
  })
  const acceptedPromise = considered && result.stance === 'accept_promise'
    ? { ...considered, accepted: true, conditions: closingCondition } : null
  const promises = candidate ? [...memory.promises, acceptedPromise ?? candidate]
    : acceptedPromise ? memory.promises.map(item => item.message_id === acceptedPromise.message_id ? acceptedPromise : item)
      : memory.promises
  return {
    ...play, acquired, psychological: stats, evidence_used: [...new Set([...play.evidence_used, ...evidenceIds])],
    job: null, messages: [...play.messages, player, ...replies],
    turns: [...play.turns, { request_id: job.request_id, number: turn, message_id: player.id,
      reply_ids: replies.map(item => item.id), analysis: savedAnalysis, reaction, evidence_ids: evidenceIds,
      disclosures, pressure, applied_stance: result.stance, progress, before, after: stats }],
    memory: {
      ...memory, summary: summary ?? memory.summary,
      summarized_through: summary ? recentStart : memory.summarized_through,
      promises,
      professor_promises: [...memory.professor_promises, ...professorPromises],
      player_claims: [...memory.player_claims, ...claimsRecorded],
      professor_beliefs: [...revisedBeliefs, ...newBeliefs],
      contradictions: [...memory.contradictions, ...contradictions],
    },
    ending: ending ? { code: ending, turn, reason: endingReason[ending]! } : null,
  }
}

export async function reviewGame(game: CharacterState, play: PlayState, tasks: TaskRunner): Promise<GameReview> {
  const evidence = publicInformation(play.professor, play.acquired)
  const strategies = [...new Set(play.turns.filter(item => !item.analysis.engine_instruction).flatMap(item => item.analysis.strategies))]
  const playerIds = new Set(play.messages.filter(item => item.speaker === 'player').map(item => item.id))
  const pursuitDrop = (turn: Turn) => turn.before.pursuit - turn.after.pursuit
  const trustDrop = (turn: Turn) => turn.before.trust - turn.after.trust
  const angerRise = (turn: Turn) => turn.after.anger - turn.before.anger
  const best = play.turns.filter(turn => turn.progress).sort((a, b) => pursuitDrop(b) - pursuitDrop(a))[0]
  const risky = play.turns.filter(turn => trustDrop(turn) > 0 || angerRise(turn) > 0)
    .sort((a, b) => trustDrop(b) - trustDrop(a) || angerRise(b) - angerRise(a))[0]
  const review = await tasks.run('game_review', {
    player: { name: game.player_profile.name, field: game.player_profile.field }, event: play.event,
    professor: play.professor.profile.name, review_ending: play.ending, relationship: play.relationship,
    messages: play.messages, turns: play.turns.map(turn => ({
      message_id: turn.message_id, strategies: turn.analysis.strategies, stance: turn.applied_stance, pressure: turn.pressure,
      progress: turn.progress, lost_trust: trustDrop(turn) > 0, anger_rose: angerRise(turn) > 0,
    })),
    best_candidate: best?.message_id, risky_candidate: risky ? { message_id: risky.message_id, lost_trust: trustDrop(risky) > 0 } : null,
    evidence, used_evidence_ids: play.evidence_used,
    mood: mood(play.psychological.anger), dissatisfaction: dissatisfactionLabel(play.psychological.dissatisfaction),
    promises: play.memory.promises, beliefs: play.memory.professor_beliefs,
    used_strategies: strategies,
  }, output => [output.best, output.riskiest].every(note => !note || playerIds.has(note.message_id))
    && output.evidence_ids.every(id => play.evidence_used.includes(id))
    && output.strategies.every(strategy => strategies.includes(strategy))
    && safeText(JSON.stringify(output), play))
  return {
    title: review.title, summary: review.summary, strategies: [...new Set(review.strategies)].map(key => strategyLabels[key]),
    best: review.best, riskiest: review.riskiest,
    evidence: evidence.filter(item => review.evidence_ids.includes(item.information_id)).map(item => item.title),
    missed: review.missed, impression: review.impression, joke: review.joke,
  }
}
