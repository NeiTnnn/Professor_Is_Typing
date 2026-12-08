import { usesContextualRules } from './config.ts'
import type { Node } from './config.ts'
import type { State, ScoredTurn } from './engine.ts'
import type { Game, Turn } from './store.ts'
import { concernsSecret, specialDialoguePhase } from './special.ts'
import { futureOnly, reportReasonState } from './semantics.ts'
import type { Exchange, Inquiry } from './semantics.ts'

type Topic = Inquiry['topic']
type Provenance = { turn: number; text: string }
type Question = Provenance & { topic: Topic }
type InquiryEntry = Inquiry & { id: string; turn: number }
type Answer = Provenance & { inquiryId: string; topic: Topic }
type KnownFact = Provenance & { topic: Topic; meetingDetail?: number }

export type ConversationMemory = {
  currentTopic?: Topic
  lastProfessorQuestion?: Question
  inquiryHistory?: InquiryEntry[]
  answeredQuestions?: Answer[]
  knownNarrativeFacts?: KnownFact[]
  informationCorrections?: (Exchange['references'][number] & { turn: number })[]
  commitments?: (NonNullable<Exchange['commitment']> & { id: string; turn: number })[]
  hintBoostTurn?: number
}

const meeting = /會議|開會|當眾質疑|當著.{0,8}(?:質疑|挑戰)|在人前.{0,9}(?:質疑|挑戰)/
const audience = /下午|其他人|大家(?:都在|面前)|眾人|人前|公開場合|當眾/
const tone = /態度|口氣|說話|講話|講得|表達|質疑/
const deadline = /交期|期限|交件時間|什[麼麽]|哪天|幾天|何時/
const reason = /遲交原因|(?:為[什甚]麼|怎麼|為何|是什麼).{0,12}(?:沒交|未交|遲交|沒把|耽誤)/
const promise = /沒問題吧|確認.{0,8}(?:承諾|約定)|就照.{0,8}(?:先前|說好的)|做得到嗎|能守約嗎/
const safeText = (text: string) => !concernsSecret(text) && !/師母|外遇|出軌|那[名個]女人|(?:私事|女人|女性).{0,10}(?:住處|進屋|回家)/.test(text)
const ordinaryTurn = (turn: Turn) => !specialDialoguePhase(turn.score.directive) && !turn.score.directive.special

function baseTopic(node: Node): Topic {
  if (node === 'N1') return 'attitude'
  if (node === 'N2') return 'reason'
  if (node === 'N3' || node === 'N3.6') return 'deadline'
  if (node === 'N3.5') return 'attitude'
  return 'report'
}

function meetingDetail(text: string) {
  if (meeting.test(text)) return /我(?:真正在意|介意的)|(?:重點|在意).{0,12}(?:口氣|方式)|不是不讓你/.test(text) ? 3 : 2
  if (audience.test(text) && tone.test(text)) return 1
  return 0
}

function professorTopic(lines: string[], node: Node): Topic {
  const text = lines.join(' ')
  if (reason.test(text)) return 'reason'
  if (node === 'N3' || node === 'N3.6' || promise.test(text)) return 'deadline'
  if ((node === 'N1' || node === 'N2') && (meetingDetail(text) > 0 || tone.test(text))) return meetingDetail(text) >= 2 ? 'meeting' : 'attitude'
  return baseTopic(node)
}

function visibleQuestion(lines: string[], node: Node, turn: number): Question | undefined {
  const line = lines.findLast(text => /[？?]|(?:請|要你).{0,6}(?:告訴我|說清楚|提出期限)/.test(text)
    && !/你是不是覺得|像話嗎|自己想(?:想|一下)/.test(text))
  if (!line) return
  return { text: line, turn, topic: professorTopic([line], node) }
}

export type ClassificationContext = ReturnType<typeof buildClassificationContext>

export function buildClassificationContext(game: Game, text: string, opening: readonly string[], precedingInvalidResearchRequest: boolean) {
  const state = game.state
  const conversation = state.progress?.conversation
  const history = game.turns.flatMap((turn, index) => ordinaryTurn(turn)
    ? [{ turn: index + 1, player: safeText(turn.text) ? turn.text : '學生提了一件私事。',
      professor: turn.professor.filter(safeText) }] : []).slice(-4)
  const immediate = game.turns.at(-1)
  const precedingProfessorMessages = !immediate ? [...opening] : ordinaryTurn(immediate) ? immediate.professor.filter(safeText) : []
  const memory = state.progress?.memory ?? {}
  const small = <T extends { value: { evidence: string } }>(entries?: T[]) => entries?.filter(x => safeText(x.value.evidence)).slice(-3) ?? []
  const appointment = state.acceptedDeadline
  const currentTopic = conversation?.currentTopic ?? professorTopic(precedingProfessorMessages, state.node)
  const actual = visibleQuestion(precedingProfessorMessages, state.node, game.turns.length)
  const observedMeeting = state.node === 'N0' ? 0 : Math.max(meetingDetail(precedingProfessorMessages.join(' ')),
    ...(conversation?.knownNarrativeFacts ?? []).map(fact => fact.meetingDetail ?? 0))
  return {
    currentPlayerMessage: text,
    turn: game.turns.length + 1,
    node: state.node,
    currentTopic,
    precedingProfessorMessages,
    recentDialogue: history.map(({ turn, player, professor }) => turn === game.turns.length
      ? { turn, player } : { turn, player, professor }),
    lastProfessorQuestion: actual ?? conversation?.lastProfessorQuestion ?? null,
    knownMeetingDetail: observedMeeting,
    knownNarrativeFacts: [{ topic: 'report' as const, turn: 0, text: opening.slice(0, 2).join(' ') },
      ...(conversation?.knownNarrativeFacts ?? []).filter(fact => state.node !== 'N0' || !fact.meetingDetail).slice(-5)],
    progress: { meetingResolved: state.meeting_resolved, reportResolved: state.report_resolved,
      reason: state.progress?.reason ?? 'unknown', deadline: state.progress?.deadline ?? 'unknown',
      reasonStatus: reportReasonState(memory, state.progress?.reason === 'recognized').status },
    awaitingConfirmation: state.node === 'N3.6' && Boolean(appointment) && !state.progress?.finalConfirmed,
    privateProbeLocked: state.progress?.special.status === 'locked',
    precedingInvalidResearchRequest,
    memory: {
      acceptedDeadline: appointment ? { days: appointment.days, text: appointment.wording,
        turn: state.turnIds.indexOf(appointment.turnId) + 1 } : null,
      reportReasons: small(memory.reportReason).filter(entry => !futureOnly(entry.value.evidence)),
      ...(state.node !== 'N3.6' && { apologies: small(memory.apology),
        proposedDeadline: small(memory.proposedDeadline), withdrawals: small(memory.deadlineWithdrawal),
        commitments: conversation?.commitments?.filter(item => safeText(item.evidence)).slice(-3) ?? [] }),
      inquiries: conversation?.inquiryHistory?.slice(-4) ?? [],
      answeredQuestions: conversation?.answeredQuestions?.slice(-4) ?? [],
      corrections: conversation?.informationCorrections?.slice(-4) ?? [],
    },
  }
}

export function updateConversation(state: State, score: Exchange | undefined, turnId: string): ConversationMemory {
  const saved = state.progress?.conversation ?? {}
  if (!score) return saved
  const turn = state.turnIds.length + 1
  const inquiries = score.inquiries.filter(query => safeText(query.evidence))
    .map((query, index) => ({ ...query, id: `${turnId}:inquiry:${index + 1}`, turn }))
  const prior = saved.inquiryHistory ?? []
  const observed = saved.knownNarrativeFacts?.some(fact => fact.topic === 'attitude' || fact.topic === 'meeting')
    || saved.currentTopic === 'meeting' || saved.currentTopic === 'attitude'
  const meetingInquiry = (topic: Topic) => topic === 'meeting' || topic === 'attitude'
  const boost = state.node === 'N1' && observed
    && inquiries.some(query => meetingInquiry(query.topic)) && !prior.some(old => meetingInquiry(old.topic))
  const { hintBoostTurn: expiredBoost, ...memory } = saved
  return { ...memory, ...(boost && { hintBoostTurn: turn }),
    inquiryHistory: [...prior, ...inquiries],
    informationCorrections: [...(saved.informationCorrections ?? []),
      ...score.references.filter(ref => safeText(ref.evidence)).map(ref => ({ ...ref, turn }))],
    commitments: [...(saved.commitments ?? []), ...(score.commitment
      ? [{ ...score.commitment, id: `${turnId}:commitment`, turn }] : [])] }
}

export function recordProfessorReply(score: ScoredTurn, professor: string[]) {
  const next = score.next
  if (!usesContextualRules(next.rulesVersion) || !next.progress || score.directive.special || next.outcome === 'loss') return score
  const messages = professor.filter(safeText)
  const turn = next.turnIds.length
  const stored = next.progress.conversation ?? {}
  const text = messages.join(' ')
  const currentTopic = professorTopic(messages, next.node)
  const detail = next.node === 'N0' ? 0 : meetingDetail(text)
  const known = [...(stored.knownNarrativeFacts ?? [])]
  if (detail > Math.max(0, ...known.map(fact => fact.meetingDetail ?? 0))) {
    const line = messages.find(line => meetingDetail(line) === detail)
    if (line) known.push({ turn, text: line, topic: detail > 1 ? 'meeting' : 'attitude', meetingDetail: detail })
  } else if (next.node === 'N1' && tone.test(text) && !known.some(fact => fact.topic === 'attitude' || fact.topic === 'meeting')) {
    known.push({ turn, text: messages.find(line => tone.test(line))!, topic: 'attitude' })
  }
  const answered = (stored.inquiryHistory ?? []).filter(item => item.turn === turn).flatMap(item => {
    const answer = messages.find(line => {
      if (/[？?]$/.test(line) && !/我說的是|我在意的是|我們說好|照原先/.test(line)) return false
      if (item.topic === 'meeting' || item.topic === 'attitude') return tone.test(line) || meeting.test(line)
      if (item.topic === 'deadline') return /期限|交期|說好的|明天|後天|交件時間/.test(line)
      if (item.topic === 'report' || item.topic === 'reason') return /報告|遲交|昨天|原因/.test(line)
      return !!line && !/[？?]$/.test(line)
    })
    return answer ? [{ inquiryId: item.id, topic: item.topic, turn, text: answer }] : []
  })
  const { lastProfessorQuestion: previousQuestion, ...memory } = stored
  const question = visibleQuestion(messages, next.node, turn)
  return { ...score, next: { ...next, progress: { ...next.progress, conversation: {
    ...memory, currentTopic, ...(question && { lastProfessorQuestion: question }),
    knownNarrativeFacts: known, answeredQuestions: [...(stored.answeredQuestions ?? []), ...answered],
  } } } }
}

export function memoryHasSource(state: State, reference: Exchange['references'][number]) {
  const progress = state.progress
  if (reference.sourceTurn > state.turnIds.length || !progress) return false
  const sources = reference.subject === 'apology' ? progress.memory.apology
    : reference.subject === 'reason' ? progress.memory.reportReason
      : reference.subject === 'deadline' ? [...(progress.memory.proposedDeadline ?? []), ...(progress.conversation?.commitments ?? [])]
        : progress.conversation?.inquiryHistory
  return sources?.some(entry => entry.turn === reference.sourceTurn)
}
