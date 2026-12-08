
import type { Briefing, Ending, GameReview, Message, PendingPromise, PublicPlay, Relationship } from '../../shared/play.ts'
import type { CharacterState, HiddenAttributes } from '../state.ts'
import { labEntry } from './catalog.ts'
import type { Professor, Psychology } from './catalog.ts'
import type { Analysis, PlayOutput, Reaction } from './tasks.ts'
import { defaultNegotiation, legacyCoordination, rules } from './rules.ts'

export interface ProfessorPromise {
  message_id: string
  text: string
}

export interface PlayerClaim {
  message_id: string
  text: string
  status: 'unverified' | 'supported' | 'contradicted'
}

export interface ProfessorBelief {
  message_id: string
  quote: string
  belief: Reaction['claims'][number]['belief']
  evaluated_at: string
}

export interface PlayMemory {
  summary: string
  summarized_through: number
  world_fact_ids: string[]
  promises: PendingPromise[]
  professor_promises: ProfessorPromise[]
  player_claims: PlayerClaim[]
  professor_beliefs: ProfessorBelief[]
  contradictions: { original_id: string; original_quote: string; later_id: string; later_quote: string }[]
}

type Pressure = PlayOutput<'audit'>['pressure']
type HistoricalAnalysis = Pick<Analysis, 'engine_instruction' | 'strategies'> & { move?: never; promise?: never }

export interface Turn {
  request_id: string
  number: number
  message_id: string
  reply_ids: string[]
  analysis: Analysis | HistoricalAnalysis
  reaction: unknown
  evidence_ids: string[]
  disclosures: string[]
  pressure: Pressure | null
  applied_stance: Reaction['stance'] | null
  progress: boolean
  before: Psychology
  after: Psychology
}

export interface PlayState {
  version: 2
  selected_professor_id: string
  professor: Professor
  acquired: string[]
  relationship: Relationship | null
  event: Briefing | null
  psychological: Psychology
  initial_psychological: Psychology
  evidence_used: string[]
  messages: Message[]
  memory: PlayMemory
  turns: Turn[]
  job: PlayJob | null
  ending: { code: Ending; turn: number; reason: string } | null
  review: GameReview | null
}

export type PlayJob = (
  | { kind: 'setup' | 'review'; request_id: string }
  | { kind: 'turn'; request_id: string; text: string; evidence_ids: string[]; time: string }
) & { status: 'running' | 'failed'; error: string | null }

export const clamp = (value: number) => Math.min(rules.max, Math.max(rules.min, Math.round(value)))
export const hasTerm = (text: string, terms: readonly string[]) =>
  terms.some(term => text.toLowerCase().includes(term.toLowerCase()))

export function initialPsychology(professor: Professor, familiarity: number, pastCredit = familiarity): Psychology {
  const base = professor.event.initial
  const { severity, pressure } = professor.event.negotiation
  const opening = rules.opening
  const relationship = familiarity - 1
  const expectation = clamp(base.expectation + relationship * opening.expectationPerFamiliarity)
  const stakes = (severity - opening.severityBaseline) * opening.severityScale
  const stress = (pressure - opening.pressureBaseline) * opening.pressureScale
  return {
    ...base, expectation, trust: clamp(base.trust + relationship * opening.trustPerFamiliarity
      + (pastCredit - familiarity) * opening.pastCreditTrustScale),
    anger: clamp(Math.max(opening.angerFloor, base.anger + stakes + stress
      + relationship * opening.angerPerFamiliarity + (expectation - base.expectation) * opening.angerPerExpectation)),
    dissatisfaction: clamp(Math.max(opening.dissatisfactionFloor, base.dissatisfaction + stakes + relationship)),
    pursuit: clamp(base.pursuit + stakes + stress),
  }
}

export function energyCost(pressure: Pressure, resilience: number, details: HiddenAttributes['resilience']) {
  const recovery = ((details['壓力恢復'] ?? 1) + (details['衝突耐受'] ?? 1)
    + (details['情緒穩定'] ?? 1) + (details['自我肯定'] ?? 1)) / 4
  const factor = 1 - (resilience - 1) * rules.resilienceFactor - (recovery - 1) * rules.hiddenResilienceFactor
  return Math.round(rules.pressureCost[pressure] * Math.max(rules.minimumPressureFraction, factor))
}

export const mood = (anger: number) => anger >= rules.angryMood ? '仍在生氣' : anger >= rules.tenseMood ? '語氣仍緊繃' : '冷靜下來'
export const dissatisfactionLabel = (dissatisfaction: number) =>
  dissatisfaction >= rules.noticeableDissatisfaction ? '對你的表現仍有不滿' : '目前對你表現的不滿較低'

export function publicPlay(game: CharacterState): PublicPlay | undefined {
  const play = game.play
  if (!play) return
  const { selected_professor_id, relationship, event, messages, turns, job, ending, review } = play
  const direction = (n: number) => n > 0 ? '上升' : n < 0 ? '下降' : '持平'
  const finalStance = turns.at(-1)?.applied_stance
  const trustsClaim = play.memory.professor_beliefs.some(item => item.belief === 'believes')
  const doubtsClaim = play.memory.professor_beliefs.some(item => item.belief === 'doubts')
  return {
    selected_professor_id,
    lab: labEntry(play.professor, play.acquired, game.read_forums?.includes(selected_professor_id) ?? false),
    relationship, event, messages, mental_energy: event ? play.psychological.mental_energy : null,
    effective_turns: turns.length, max_turns: rules.maxTurns,
    job: job ? { kind: job.kind, status: job.status, request_id: job.request_id,
      player_message: job.kind === 'turn' ? job.text : null, error: job.error } : null,
    ending, review,
    survival: ending && finalStance ? {
      mood: mood(play.psychological.anger),
      dissatisfaction: dissatisfactionLabel(play.psychological.dissatisfaction),
      pursuit: finalStance === 'accept_promise' || finalStance === 'truce' ? 'paused'
        : ['accept_explanation', 'redirect', 'concede'].includes(finalStance) ? 'dropped' : 'continues',
      accepted_explanation: finalStance === 'accept_explanation',
      conditions: finalStance === 'truce' ? play.professor.event.negotiation.condition
        : play.memory.promises.find(item => item.accepted)?.conditions ?? null,
      belief_summary: trustsClaim && doubtsClaim ? 'mixed' : trustsClaim ? 'believed' : doubtsClaim ? 'doubted' : 'undecided',
      promises: play.memory.promises,
    } : null,
    changes: ending ? turns.map(({ number, before, after, applied_stance }) => ({
      turn: number, anger: direction(after.anger - before.anger), trust: direction(after.trust - before.trust),
      dissatisfaction: direction(after.dissatisfaction - before.dissatisfaction),
      pursuit: applied_stance ? direction(after.pursuit - before.pursuit) : null, mental_energy: after.mental_energy,
    })) : [],
  }
}

export const favorable = (ending: Ending) => ['calmed', 'deferred', 'truce', 'redirected', 'reversal',
  'explanation', 'redemption', 'agreement'].includes(ending)

type OldPsychology = Omit<Psychology, 'dissatisfaction' | 'pursuit'> & { satisfaction: number }
type OldPromise = ProfessorPromise & { speaker: 'player' | 'professor' }
type OldPlay = Omit<PlayState, 'version' | 'initial_psychological' | 'psychological' | 'professor' | 'memory' | 'turns'> & {
  version: 1
  initial_psychological: OldPsychology
  psychological: OldPsychology
  professor: Omit<Professor, 'event' | 'schema_version'> & { schema_version: 1; event: Omit<Professor['event'], 'initial' | 'negotiation' | 'replies'> & {
    initial: OldPsychology
    replies: Record<'neutral' | 'callback' | 'question', string[]>
    resolution?: { preferred_outcome: 'agreement' | 'redemption' }
  } }
  memory: {
    summary: string; summarized_through: number; established_facts: string[]; promises: OldPromise[]
    claims: (PlayerClaim & { speaker: 'professor' | 'player' })[]; contradictions: PlayMemory['contradictions']
  }
  turns: (Omit<Turn, 'before' | 'after' | 'applied_stance' | 'pressure'> & { before: OldPsychology; after: OldPsychology })[]
}

export function upgradePlay(value: PlayState | OldPlay): PlayState {
  if (value.version === 2) return value
  const { event } = value.professor
  const negotiation = event.resolution?.preferred_outcome === 'agreement'
    ? { ...defaultNegotiation, ...legacyCoordination } : defaultNegotiation
  const upgradeStats = ({ satisfaction, ...stats }: OldPsychology): Psychology => ({
    ...stats, dissatisfaction: rules.max - satisfaction, pursuit: rules.opening.historicalPursuit,
  })
  const replies: Professor['event']['replies'] = {
    continue: ['我還在等你說明出了狀況為什麼沒先跟我講。'],
    doubt: ['你的說法前後不一樣。你要我信哪一句？'],
    apology: ['嗯，你的道歉我收到了。這件事我還在意。'],
    explain: ['我先聽著。這件事我要再想一下。'],
    plan: ['這個時間你有把握嗎？我還沒答應。'],
    hostile: ['你再這樣說，我們就改天當面談。'],
    question: event.replies.question, callback: event.replies.callback,
    calmed: ['好，這個解釋我接受。今天到這裡。'],
    deferred: ['行，就照你說的時間。今天先到這裡。'],
    truce: ['現在先談到這裡。有需要再談。'],
    redirected: ['好，我先去處理你提的那件事，原來這件事就先放下。'],
    reversal: ['好，我同意你說的。這件事就先擱下。'],
    patience: ['我今天不想繼續講。這件事還沒完。'],
    breakdown: ['我已經很難相信你了。'],
    escalation: ['這件事改天當面處理。'],
  }
  return {
    ...value, version: 2, initial_psychological: upgradeStats(value.initial_psychological),
    psychological: upgradeStats(value.psychological),
    professor: { ...value.professor, schema_version: 2, event: {
      ...event, initial: upgradeStats(event.initial), negotiation, replies,
      opening: [...event.opening, defaultNegotiation.heightened_opening],
    } },
    turns: value.turns.map(turn => ({ ...turn, before: upgradeStats(turn.before), after: upgradeStats(turn.after),
      applied_stance: null, pressure: null })),
    memory: {
      summary: value.memory.summary, summarized_through: value.memory.summarized_through,
      world_fact_ids: value.memory.established_facts, contradictions: value.memory.contradictions,
      professor_beliefs: [],
      player_claims: value.memory.claims.filter(claim => claim.speaker === 'player')
        .map(({ message_id, text, status }) => ({ message_id, text, status })),
      professor_promises: value.memory.promises.filter(promise => promise.speaker === 'professor')
        .map(({ message_id, text }) => ({ message_id, text })),
      promises: value.memory.promises.filter(promise => promise.speaker === 'player').flatMap(({ message_id, text }) => {
        const message = value.messages.find(item => item.id === message_id)
        return message ? [{ message_id, text, made_at: message.time, action: null, deadline: null, credibility: 'doubtful',
          accepted: false, conditions: null }] : []
      }),
    },
  }
}
