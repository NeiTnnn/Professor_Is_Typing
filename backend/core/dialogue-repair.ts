import { z } from 'zod'
import { inspectReply, replyFallback, replyHasClosure, replyLimits, replyProblem, specialEndingBeats } from './dialogue.ts'
import type { DialogueIssue } from './dialogue.ts'
import type { ScoredTurn } from './engine.ts'
import type { ReplyContext } from './reply-context.ts'
import { narrativeRepairLine, reportReasonQuestion, witnessQuestion } from './narrative.ts'

export const originalReplySchema = z.strictObject({ messages: z.array(z.string().trim().min(1).max(180)).min(3).max(4) })
const repairableReplySchema = z.strictObject({ messages: z.array(z.string().min(1).max(180)).min(1).max(5) })

type Change = { operation: 'replace' | 'remove' | 'append' | 'insert'; originalIndex?: number; displayIndex?: number;
  before?: string; after?: string }
type MessageOrigin = { source: 'model' | 'repair' | 'fallback' | 'fixed'; originalIndex?: number }
type Validation = { passed: boolean; issues: DialogueIssue[] }
export type ReplyAudit = {
  originalCount: number | null
  displayedCount: number
  origins: MessageOrigin[]
  issues: DialogueIssue[]
  changes: Change[]
  repairValidation: Validation | null
  fallbackReason?: string
}
export type ReplySelection = { source: 'model' | 'repaired' | 'fallback' | 'fixed'; messages: string[]; audit: ReplyAudit }

function selection(source: ReplySelection['source'], messages: string[], originalCount: number | null,
  origins: MessageOrigin[], issues: DialogueIssue[] = [], changes: Change[] = [], repairValidation: Validation | null = null,
  fallbackReason?: string): ReplySelection {
  return { source, messages, audit: { originalCount, displayedCount: messages.length, origins, issues, changes, repairValidation, fallbackReason } }
}

const modelOrigin = (_: string, originalIndex: number): MessageOrigin => ({ source: 'model', originalIndex })

export function fixedReply(text: string): ReplySelection {
  return selection('fixed', [text], null, [{ source: 'fixed' }])
}

export function fallbackReply(score: ScoredTurn, context: ReplyContext, reason: string, originalCount: number | null = null,
  issues: DialogueIssue[] = [], changes: Change[] = [], validation: Validation | null = null): ReplySelection {
  let messages = replyFallback(score, context.stays, context.memory, context.narrative)
  const original = context.memory.currentAnswers.reportReason
  if (original && inspectReply(messages, context).length) {
    // Preserve the fact that an answer exists, but do not reuse the player's words in the backup reply.
    messages = replyFallback(score, context.stays, { ...context.memory,
      currentAnswers: { ...context.memory.currentAnswers, reportReason: { ...original, text: '' } } }, context.narrative)
  }
  return selection('fallback', messages, originalCount, messages.map(() => ({ source: 'fallback' })), issues, changes, validation, reason)
}

/** The 1.2 guard and complete fallback, for comparison with archived runs. */
export function originalReply(value: unknown, score: ScoredTurn, context: ReplyContext) {
  const parsed = originalReplySchema.safeParse(value)
  const failure = parsed.success ? replyProblem(parsed.data.messages, context) : 'invalid_output'
  return failure || !parsed.success ? { source: 'fallback' as const, failure: failure ?? 'invalid_output',
    messages: replyFallback(score, context.stays, context.memory) }
    : { source: 'model' as const, messages: parsed.data.messages }
}

const textKey = (value: string) => value.normalize('NFKC').replace(/[\p{P}\s]/gu, '')
const dependent = /^(?:因此|否則|做完這(?:件|項)|完成上述|照(?:上面|我剛才|這個做法)|那份(?:材料|證據|附件|進度表)|這(?:個|份)計畫|沒有.{0,4}(?:計畫|時間表|證據))/
const responsibility = /(?:自己|你(?:至少|應該|得|要)?|承諾|答應).{0,9}(?:負責|責任)|基本責任|自我負責/
const earlyNotice = /(?:早點|事先|之前|當時).{0,6}(?:開口|跟我(?:說|講)|通知)|(?:先跟我說|先通知我|先跟我講)/

function tooClose(text: string, kept: string[]) {
  const key = textKey(text)
  return kept.some(other => {
    const prior = textKey(other)
    return key === prior || (Math.min(key.length, prior.length) >= 6 && (key.includes(prior) || prior.includes(key)))
      || [responsibility, earlyNotice].some(theme => theme.test(text) && theme.test(other))
  })
}

function repairLines(index: number, score: ScoredTurn, context: ReplyContext) {
  const fallback = replyFallback(score, context.stays, context.memory, context.narrative)
  const { direction, mode, angerBand, angerTrend } = context.engine
  if (context.engine.transitions) {
    const ordered = [...new Set([fallback[index], ...fallback].filter((line): line is string => Boolean(line)))]
      .filter(line => index === 0 || line !== fallback[0])
    if (context.narrative?.line && index >= 2) ordered.push(context.narrative.line)
    if (index > 0 && context.narrative?.cue === 'report_handoff') {
      ordered.push('有狀況，早點跟我說。', '有些事總不能等我問了才知道。')
    }
    return ordered
  }
  if (index === 0) return [fallback[0]]
  if (direction === 'close') return ['這件事就到這裡。', '好，這件事我就不再追究。']
  if (mode === 'emotional' && index === 1) {
    return angerBand === 'furious' || angerBand === 'angry'
      ? ['我現在還在氣頭上。', '你自己想想，這樣處理事情像話嗎？']
      : ['你剛剛那個態度，我沒辦法當沒事。', '這件事我還是很不滿。']
  }
  if (context.narrative?.line) return [context.narrative.line, fallback.at(-2)!]
  switch (direction) {
    case 'responsibility': return ['你自己答應的事，就得自己負責。', '有狀況早點開口，別等我來問。']
    case 'still_angry': return [angerTrend === 'easing' ? '我願意聽，但這件事我還沒消氣。' : '我現在還在氣頭上。', fallback.at(-1)!]
    case 'credibility': return ['你要我怎麼相信你接下來說的話？', fallback.at(-1)!]
    case 'remaining_attitude': return ['交件時間照舊，我在意的是你剛才的態度。', fallback.at(-1)!]
    case 'report_reason': return context.memory.currentAnswers.reportReason || context.memory.earlierAnswers.reportReason
      ? ['事情到了這一步，我更在意你打算怎麼看待自己的承諾。', '早一點跟我說，事情不必拖到這一步。']
      : [fallback.at(-1)!, '有狀況就直說，別等到過了時間才來。']
    case 'ask_deadline': return ['那你什麼時候能交？', fallback.at(-1)!]
    default: return [fallback.at(-1)!, fallback.at(-2)!]
  }
}

export function repairReply(value: unknown, score: ScoredTurn, context: ReplyContext): ReplySelection {
  const raw = value && typeof value === 'object' && 'messages' in value ? value.messages : undefined
  const count = Array.isArray(raw) ? raw.length : null
  const parsed = repairableReplySchema.safeParse(value)
  if (!parsed.success || !context.engine.transitions && (parsed.data.messages.length < 2 || parsed.data.messages.length > 4)) {
    return fallbackReply(score, context, 'invalid_output', count,
    [{ type: 'format', reason: 'invalid_output', indices: [], scope: 'reply', repairable: false }])
  }
  const rawLines = parsed.data.messages
  const original = rawLines.map(line => line.replace(/不过/gu, '不過'))
  const textFixes: Change[] = original.flatMap((line, index) => line === rawLines[index] ? []
    : [{ operation: 'replace' as const, originalIndex: index, displayIndex: index, before: rawLines[index], after: line }])
  const initialOrigins = original.map((line, index): MessageOrigin => line === rawLines[index]
    ? modelOrigin(line, index) : { source: 'repair', originalIndex: index })
  const issues = inspectReply(original, context)
  if (!issues.length) return selection(textFixes.length ? 'repaired' : 'model', original, count, initialOrigins,
    [], textFixes, textFixes.length ? { passed: true, issues: [] } : null)

  const bad = [...new Set(issues.flatMap(issue => issue.indices))]
  if (context.engine.to === 'NS2') return repairSpecialEnding(original, bad, issues, score, context)
  const wantCue = issues.some(issue => issue.reason === 'missing_narrative_cue')
  const [min, max] = replyLimits(context.engine)
  if (context.narrative?.cue === 'report_handoff' && original.length === 1
    && reportReasonQuestion.test(original[0]) && issues.every(issue =>
      issue.reason === 'missing_narrative_cue' || issue.reason === 'message_count')) {
    const fallback = replyFallback(score, context.stays, context.memory, context.narrative)
    const bridge = context.narrative.bridge
    const intro = fallback.slice(0, Math.max(1, min - 2))
    if (bridge && intro.every(line => !reportReasonQuestion.test(line))) {
      const messages = [...intro, bridge, original[0]]
      const origins: MessageOrigin[] = [...intro.map(() => ({ source: 'repair' as const })), { source: 'repair' }, initialOrigins[0]]
      const changes: Change[] = [...textFixes, ...intro.map((line, index) =>
        ({ operation: 'insert' as const, displayIndex: index, after: line })),
      { operation: 'insert', displayIndex: intro.length, after: bridge }]
      const remaining = inspectReply(messages, context)
      const validation = { passed: !remaining.length, issues: remaining }
      if (messages.length <= max && validation.passed) return selection('repaired', messages, count, origins, issues, changes, validation)
    }
  }
  if (wantCue && issues.every(issue => issue.reason === 'missing_narrative_cue')
    && context.narrative?.cue === 'report_handoff' && !context.narrative.reasonKnown) {
    const questionIndex = original.findIndex((item, index) => index > 0 && reportReasonQuestion.test(item))
    const bridge = context.narrative.bridge
    if (questionIndex > 0 && bridge) {
      const messages = [...original]
      const origins = [...initialOrigins]
      const changes = [...textFixes]
      const asideIndex = context.narrative.meetingDisclosureRequired
        ? messages.findIndex((line, index) => index < questionIndex && /(?:下午|會議|那件事).{0,12}(?:先放下|暫時放下|先不追究)/.test(line)) : -1
      if (asideIndex >= 0) {
        messages[asideIndex] = bridge
        origins[asideIndex] = { source: 'repair', originalIndex: asideIndex }
        changes.push({ operation: 'replace', originalIndex: asideIndex, displayIndex: asideIndex,
          before: original[asideIndex], after: bridge })
      } else if (messages.length < max) {
        messages.splice(questionIndex, 0, bridge)
        origins.splice(questionIndex, 0, { source: 'repair' })
        changes.push({ operation: 'insert', displayIndex: questionIndex, after: bridge })
      } else {
        messages[questionIndex] = `${bridge}${messages[questionIndex]}`
        origins[questionIndex] = { source: 'repair', originalIndex: questionIndex }
        changes.push({ operation: 'replace', originalIndex: questionIndex, displayIndex: questionIndex,
          before: original[questionIndex], after: messages[questionIndex] })
      }
      const remaining = inspectReply(messages, context)
      const validation = { passed: !remaining.length, issues: remaining }
      if (validation.passed) return selection('repaired', messages, count, origins, issues, changes, validation)
    }
  }
  const [index] = bad.length ? bad : wantCue && original.length >= min ? [original.length - 1] : []
  if (issues.some(issue => !issue.repairable) || bad.length > 1
    || original.length - bad.length < (context.engine.transitions ? 1 : 2)
    || (index !== undefined && original.slice(index + 1).some(line => dependent.test(line)))) {
    return fallbackReply(score, context, issues.find(issue => !issue.repairable)?.reason
      ?? (bad.length > 1 ? 'multiple_affected_messages' : 'insufficient_coherence'), count, issues)
  }

  const missingClosure = context.engine.outcome === 'win' && !replyHasClosure(original.filter((_, position) => position !== index))
  const messages = [...original]
  const origins = [...initialOrigins]
  const changes: Change[] = [...textFixes]
  const pickLine = (slot: number, kept: string[], pool = repairLines(slot, score, context)) => pool.find(line => !tooClose(line, kept)
    && !(context.engine.transitions && reportReasonQuestion.test(line) && kept.some(item => reportReasonQuestion.test(item)))
    && !(context.dialoguePhase === 'S01' && witnessQuestion.test(line) && kept.some(item => witnessQuestion.test(item))))
  const line = wantCue && context.narrative && narrativeRepairLine(original.filter((_, position) => position !== index), context.narrative)
  const cuePool = line ? [line] : undefined
  if (index !== undefined) {
    if (index > 0 && original.length > min && !missingClosure && !wantCue) {
      messages.splice(index, 1)
      origins.splice(index, 1)
      changes.push({ operation: 'remove', originalIndex: index, before: original[index] })
    } else {
      const replacement = pickLine(index, original.filter((_, position) => position !== index),
        cuePool && index >= (context.engine.mode === 'emotional' ? 2 : 1) ? cuePool
          : missingClosure && index < original.length - 1 ? ['這段話我記住了。', '你自己也多想想這次的事。'] : undefined)
      if (!replacement) return fallbackReply(score, context, 'no_distinct_replacement', count, issues)
      messages[index] = replacement
      origins[index] = { source: 'repair', originalIndex: index }
      changes.push({ operation: 'replace', originalIndex: index, displayIndex: index, before: original[index], after: replacement })
    }
  }

  const addClosure = missingClosure && (index === undefined || index < original.length - 1)
  const needed = Math.max(min - messages.length, addClosure || (wantCue && index === undefined) ? 1 : 0)
  if (messages.length + needed > max) return fallbackReply(score, context, 'no_room_for_closure', count, issues, changes)
  for (let i = 0; i < needed; i++) {
    const slot = messages.length
    const pool = context.engine.transitions
      ? i === needed - 1 && cuePool ? cuePool : i === needed - 1 && addClosure ? repairLines(slot, score, context).filter(line => replyHasClosure([line])) : undefined
      : needed === 2 && i === 0 ? ['時間過了，至少也要跟我說一聲。', '拖過時間，別人怎麼替你安排？'] : cuePool
    const supplements = context.engine.transitions && !pool && cuePool
      ? repairLines(slot, score, context).filter(candidate => !cuePool.includes(candidate)) : pool
    const addition = pickLine(slot, messages, supplements)
    if (!addition) return fallbackReply(score, context, 'no_distinct_replacement', count, issues, changes)
    changes.push({ operation: 'append', displayIndex: slot, after: addition })
    messages.push(addition)
    origins.push({ source: 'repair' })
  }
  const remaining = inspectReply(messages, context)
  const validation = { passed: !remaining.length, issues: remaining }
  if (remaining.length) return fallbackReply(score, context, 'repair_validation_failed', count, issues, changes, validation)
  return selection('repaired', messages, count, origins, issues, changes, validation)
}

function repairSpecialEnding(original: string[], bad: number[], issues: DialogueIssue[], score: ScoredTurn, context: ReplyContext) {
  if (issues.some(issue => !issue.repairable) || bad.length > 1 || original.length <= bad.length
    || bad.some(index => original.slice(index + 1).some(line => dependent.test(line)))) {
    return fallbackReply(score, context, issues.find(issue => !issue.repairable)?.reason ?? 'insufficient_coherence',
      original.length, issues)
  }
  const messages = [...original]
  const origins = original.map(modelOrigin)
  const changes: Change[] = []
  const [index] = bad
  const clean = replyFallback(score, context.stays)
  const reaction = '……你這麼說，我有點意外。'
  if (index === 0) {
    messages[0] = reaction
    origins[0] = { source: 'repair', originalIndex: 0 }
    changes.push({ operation: 'replace', originalIndex: 0, displayIndex: 0, before: original[0], after: messages[0] })
  } else if (index !== undefined) {
    messages.splice(index, 1)
    origins.splice(index, 1)
    changes.push({ operation: 'remove', originalIndex: index, before: original[index] })
  }
  if (!specialEndingBeats.reaction.test(messages[0] ?? '')) {
    messages.unshift(reaction)
    origins.unshift({ source: 'repair' })
    changes.push({ operation: 'insert', displayIndex: 0, after: reaction })
  }
  for (const [beat, line] of [['heat', clean[1]], ['apology', clean[2]], ['closure', clean[3]]] as const) {
    if (messages.some(message => specialEndingBeats[beat].test(message))) continue
    const closing = messages.findIndex(message => specialEndingBeats.closure.test(message))
    const slot = closing < 0 ? messages.length : closing
    changes.push({ operation: slot === messages.length ? 'append' : 'insert', displayIndex: slot, after: line })
    messages.splice(slot, 0, line)
    origins.splice(slot, 0, { source: 'repair' })
  }
  if (messages.length < replyLimits(context.engine)[0]) {
    changes.push({ operation: 'append', displayIndex: messages.length, after: '今天就先這樣。' })
    messages.push('今天就先這樣。')
    origins.push({ source: 'repair' })
  }
  const remaining = inspectReply(messages, context)
  const validation = { passed: !remaining.length, issues: remaining }
  return validation.passed ? selection('repaired', messages, original.length, origins, issues, changes, validation)
    : fallbackReply(score, context, 'repair_validation_failed', original.length, issues, changes, validation)
}
