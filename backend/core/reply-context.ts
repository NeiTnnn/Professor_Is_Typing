import type { ScoredTurn, State } from './engine.ts'
import type { Game } from './store.ts'
import { xu, xuBackgroundProfile } from './story.ts'
import { invalidResearchRequest, narrativeFor, reportReasonQuestion } from './narrative.ts'
import { lastFact, reportReasonState } from './semantics.ts'
import { specialDialoguePhase, specialStudentCue } from './special.ts'

const historyByteLimit = 40_000
const stats = ([anger, trust, pursuit]: State['stats']) => ({ anger, trust, pursuit })
type Topic = 'reportReason' | 'attitude' | 'deadline'
type Evidence = { turn: number; text: string }
type Apology = Evidence & { target: 'general' | 'meeting' | 'lateReport' }
const reportQuestion = /(?:為何|為什麼|怎麼).{0,12}(?:沒交|未交|遲交|晚交|拖到)|(?:遲交|晚交|沒交).{0,9}(?:原因|理由)/
const deadlineInquiry = /(?:何時|何日|幾時|什[麼麽]|甚麼|哪[一]?[天日]|幾天|多久).{0,5}(?:時候|時間|時|天)?.{0,6}(?:交|給|送|完成)|(?:期限|交期|交件時間).{0,7}(?:哪|何|幾|怎麼|怎麼算)|(?:今天|明天|後天|幾天內).{0,8}(?:可以嗎|來得及嗎|行嗎|好嗎)/
const asks = /[？?]|為何|為[什甚]麼|怎麼|到底|請.{0,4}(?:說明|告訴我)|說清楚|告訴我|給我|交代|說明/
const rationale = /因[為为]|所以|以致|導致|才(?:沒|未|晚|遲|拖)|忘(?:記|了)|記錯|看錯|弄錯|(?:沒|没|未)(?:能|有)?(?:寫完|做完|趕完|整理完|處理完|完成)|來不及|趕不及|(?:資料|數據|結果|檔案|電腦|設備|系統).{0,11}(?:不一致|出錯|有問題|故障|損毀|壞|遺失|找不到|當機|失敗|恢復|還原|核對)|(?:核對|備份|還原|整理|重算).{0,12}(?:花了|多花|才|耽誤)|(?:生病|發燒|住院|停電|斷網|故障|突發|臨時有事|請假|沒存到|睡過頭)/
const emptyRationale = /^(?:因為|因为)?(?:就是|我)?(?:有事|有原因|有理由|沒交|未交|遲交|晚交|來不及交|就這樣)[。！! ]*$/

function questionTopic(text: string, legacy: boolean): Topic | undefined {
  if (!legacy) {
    if (!asks.test(text) || /你(?:是|不)是覺得|(?:有必要|合適|像話)嗎|自己.{0,7}(?:覺得|注意)/.test(text)) return
    if (reportReasonQuestion.test(text)) return 'reportReason'
    if (deadlineInquiry.test(text)) return 'deadline'
    return
  }
  if (!/[？?]|說清楚|告訴我|給我|交代|說明/.test(text)) return
  if (reportQuestion.test(text)) return 'reportReason'
  if (/(?:期限|交期|何時|什麼時候|哪天|幾天)/.test(text)) return 'deadline'
  if (/(?:態度|說話|講話|要求|責任)/.test(text)) return 'attitude'
}

export function buildReplyContext(game: Game, text: string, score: ScoredTurn, stays: number, story = xu,
  { legacy = false, countCurrent = true } = {}) {
  const dialoguePhase = !legacy ? specialDialoguePhase(score.directive) : undefined
  const priorDialogue: { turn: number; player: string; professor: string[] }[] = []
  let historyBytes = 2
  for (let index = game.turns.length - 1; index >= 0; index--) {
    const turn = game.turns[index]
    const historicalPhase = !legacy && specialDialoguePhase(turn.score.directive)
    if (dialoguePhase ? historicalPhase !== 'S01' : historicalPhase) continue
    const entry = { turn: index + 1, player: turn.text, professor: turn.professor }
    const bytes = Buffer.byteLength(JSON.stringify(entry)) + 1
    if (historyBytes + bytes > historyByteLimit) break
    historyBytes += bytes
    priorDialogue.push(entry)
  }
  priorDialogue.reverse()
  const questions: Partial<Record<Topic, Evidence>> = {}
  const answers: Partial<Record<Topic, Evidence>> = {}
  let earlierApology: Apology | undefined
  const checked = score.next.progress
  const rememberQuestions = (messages: string[], turn: number) => {
    for (const line of messages) {
      const topic = questionTopic(line, legacy)
      if (topic) questions[topic] = { turn, text: line }
    }
  }
  const rememberAnswers = (value: ScoredTurn, player: string, turn: number, target: Partial<Record<Topic, Evidence>>) => {
    let apology: Apology | undefined
    for (const trace of value.traces) {
      const action = trace.action
      const evidence = { turn, text: legacy ? (action.description ?? player).slice(0, 120) : player.slice(0, 320) }
      if (!legacy) {
        if (action.id === 'B02' && action.target === 'lateReport' && action.relevant && trace.resolved !== 'contradictory') {
          const clause = player.split(/[。！？!?；;\n]/u).map(line => line.trim()).find(line => line && rationale.test(line)
            && !deadlineInquiry.test(line) && !reportReasonQuestion.test(line) && !emptyRationale.test(line)
            && !/^(?:為[什甚]麼|怎麼|是否|是不是)|[嗎呢]$/.test(line))
          if (clause) target.reportReason = { turn, text: (/[！？!?]/.test(player) ? clause : player).slice(0, 320) }
        }
        if (action.id === 'B04' && action.deadlineDays != null && !deadlineInquiry.test(player)) target.deadline = evidence
        if (action.id === 'B01' && /道歉|對不起|我(?:的)?(?:不好|不對|有錯)|抱歉|不好意思|我.{0,6}(?:不該|不應該)/.test(player)) {
          apology = { ...evidence, target: action.subtype }
        }
        continue
      }
      if (action.id === 'B02' && action.target === 'lateReport' && action.relevant
        && (trace.resolved === 'reasonable' || (trace.resolved === 'vague' && /因為|所以|是因|才(?:拖|沒|未|晚)/.test(evidence.text)))) {
        target.reportReason = evidence
      }
      if (action.id === 'B01' && value.directive.to !== 'N0') target.attitude = evidence
      if (action.id === 'B04' && trace.subtype === 'reasonable') target.deadline = evidence
    }
    return apology
  }
  rememberQuestions(story.opening, 0)
  for (const [index, turn] of game.turns.entries()) {
    if (!legacy && specialDialoguePhase(turn.score.directive)) continue
    if (!checked) earlierApology = rememberAnswers(turn.score, turn.text, index + 1, answers) ?? earlierApology
    rememberQuestions(turn.professor, index + 1)
  }
  const currentAnswers: typeof answers = {}
  const currentTurn = game.turns.length + 1
  let currentApology = checked ? undefined : rememberAnswers(score, text, currentTurn, currentAnswers)
  if (checked) {
    const reason = reportReasonState(checked.memory, checked.reason === 'recognized')
    if (reason.source && ['valid', 'recognized'].includes(reason.status)) {
      const entry = reason.source
      ;(entry.turn === currentTurn ? currentAnswers : answers).reportReason = { turn: entry.turn, text: entry.value.evidence }
    }
    const offered = lastFact(checked.memory, 'proposedDeadline')
    const withdrawal = lastFact(checked.memory, 'deadlineWithdrawal')
    if (offered && (!withdrawal || withdrawal.turn <= offered.turn)) {
      (offered.turn === currentTurn ? currentAnswers : answers).deadline = { turn: offered.turn, text: offered.value.evidence }
    }
    for (const entry of checked.memory.apology ?? []) {
      const apology = { turn: entry.turn, text: entry.value.evidence, target: entry.value.target }
      if (entry.turn === currentTurn) currentApology = apology
      else earlierApology = apology
    }
  }
  const accepted = score.next.acceptedDeadline
  const acceptedIndex = accepted ? score.next.turnIds.indexOf(accepted.turnId) : -1
  const question = checked && lastFact(checked.memory, 'deadlineQuestion')
  const memory = { lastAskedByTopic: questions, earlierAnswers: answers, currentAnswers,
    ...(!legacy && { apologies: { earlier: earlierApology, current: currentApology },
      currentDeadlineQuestion: checked ? (question && question.turn === currentTurn ? { turn: currentTurn, text: question.value.evidence } : undefined)
        : deadlineInquiry.test(text) ? { turn: currentTurn, text: text.slice(0, 320) } : undefined,
      proposedCommitment: currentAnswers.deadline ?? answers.deadline,
      acceptedCommitment: accepted ? { turn: acceptedIndex < 0 ? null : acceptedIndex + 1, text: accepted.wording, days: accepted.days } : null }),
    ...(checked?.conversation && { conversation: {
      currentTopic: checked.conversation.currentTopic,
      lastProfessorQuestion: checked.conversation.lastProfessorQuestion,
      currentInquiries: score.directive.inquiries ?? [],
      clarifiesProfessorTangent: Boolean(priorDialogue.at(-1)?.professor.some(invalidResearchRequest)
        && score.directive.inquiries?.some(inquiry => inquiry.topic === 'clarification'
          && /(?:怎麼|為什麼|為何).{0,9}(?:突然|變成|轉到|談到)/.test(inquiry.evidence))),
      inquiryHistory: checked.conversation.inquiryHistory?.slice(-4),
      answeredQuestions: checked.conversation.answeredQuestions?.slice(-4),
      knownNarrativeFacts: checked.conversation.knownNarrativeFacts?.slice(-6),
      informationCorrections: checked.conversation.informationCorrections?.slice(-4),
      latestCommitment: checked.conversation.commitments?.at(-1),
    } }),
    ...(checked && { verifiedProgress: { responsibility: checked.responsibility, meetingResolved: score.next.meeting_resolved,
      reportReason: checked.reason, deadline: checked.deadline, finalConfirmed: checked.finalConfirmed,
      reasonStatus: reportReasonState(checked.memory, checked.reason === 'recognized').status,
      reasonSource: reportReasonState(checked.memory, checked.reason === 'recognized').source,
      conflictingReason: lastFact(checked.memory, 'reportReason')?.value.quality === 'contradictory' } }) }
  const { direction, boundThisTurn } = score.directive
  const focus = {
    responsibility: '回應眼前的話，讓學生知道你介意的是有沒有把自己答應的事當一回事。',
    still_angry: '即使聽到了交代，你還沒消氣。表明還在意哪種態度。',
    attitude_hint: '回應眼前的內容之後，讓學生察覺你對他近期的說話方式有不滿。',
    apology_not_enough: '接住道歉，表明你對當時的表達還有不滿。',
    credibility: '承認聽懂理由，表示你對可靠性仍有保留。回應信用，不追加要求。',
    report_reason: currentAnswers.reportReason || answers.reportReason
      ? '回應已聽到的原因與態度。' : '從眼前的回覆慢慢談回報告，真的缺少原因才問。',
    ask_deadline: '進入交期協商，談現有報告可以哪天交。',
    questioned: '聽到了日期，但現在仍懷疑做不做得到。',
    rejected: '直接表達這個承諾你還不能接受。',
    remaining_attitude: boundThisTurn
      ? '確認剛接受的期限，然後談剩下的態度問題。' : '原期限照舊，現在只談你還在意的態度。',
    close: '先回應最後一句，再用三到四則自然收尾。有已接受的期限就按原期限。可說「這件事就到這裡」。',
    fixed: '使用固定失敗台詞。',
    confirm_deadline: score.next.progress?.finalConfirmed
      ? '承諾已確認，期限照舊；若尚未和解，只談未平息的情緒，不要求重新確認。'
      : '保留已接受的期限，請學生確認會遵守。',
    special_probe: '你被嚇了一跳，問他知道後來發生了什麼。',
    special_success: '為氣頭上的重話道歉，停止追究並結束對話。',
    special_refused: '拒絕沒有根據的說法，回到原本的話題。',
  }
  const guidance = legacy ? undefined : narrativeFor(score, stays, countCurrent,
    Boolean(currentAnswers.reportReason ?? answers.reportReason), story)
  const student = game.character ? { name: game.character.profile.name,
    nickname: game.character.profile.nickname || null,
    recentAddress: game.turns.slice(-3).flatMap(turn => turn.professor).filter(line =>
      line.includes(game.character!.profile.name) || Boolean(game.character!.profile.nickname && line.includes(game.character!.profile.nickname))) } : undefined
  return {
    persona: story.persona, professorPublic: xuBackgroundProfile, opening: story.opening, priorDialogue, memory,
    ...(student && { student }),
    historyRange: { first: priorDialogue[0]?.turn ?? null, last: priorDialogue.at(-1)?.turn ?? null,
      omitted: game.turns.length - priorDialogue.length, openingIncluded: !dialoguePhase },
    before: stats(game.state.stats), after: stats(score.next.stats), applied: stats(score.applied),
    classification: score.classification,
    scored: score.traces.map(({ action, resolved, count, factor }) => ({ ...action, resolved, count, factor })),
    events: { meetingResolved: score.next.meeting_resolved, reportResolved: score.next.report_resolved },
    engine: guidance ? { ...score.directive, facts: guidance.facts,
      goal: guidance.direction || score.directive.goal } : score.directive,
    stays,
    ...(guidance && { narrative: guidance, recentDialogueTurns: priorDialogue.slice(-3).map(entry => entry.turn) }),
    replyFocus: direction === 'voluntary_exit'
      ? '學生已明確決定退出指導關係。回應這個決定，不新增退學或學位後果，也不再追問報告或期限。'
      : guidance?.direction || focus[direction],
    currentPlayerMessage: text,
    dialoguePhase,
  }
}

export type ReplyContext = ReturnType<typeof buildReplyContext>

export function specialReplyInput(context: ReplyContext) {
  const phase = context.dialoguePhase
  if (!phase) return
  const studentCue = phase === 'S01' ? specialStudentCue(context.currentPlayerMessage) ?? '學生含蓄帶到一件私事。'
    : phase === 'S02' ? '學生提到了和這件私事有關的後續。' : '學生的回答沒有說出這件私事的後續。'
  const history = context.priorDialogue.map(entry => ({
    turn: entry.turn, phase: 'S01',
    student: phase === 'S02' ? '學生含蓄帶到一件私事。' : specialStudentCue(entry.player) ?? '學生含蓄帶到一件私事。',
    professor: phase === 'S02' ? [] : entry.professor.filter(line => !/報告|交件|期限|研究/.test(line)),
  }))
  return { phase, studentCue, history,
    ...(phase === 'S01' && { perspective: { speaker: '徐教授，以第一人稱回應', observer: '學生', observedPerson: '徐教授',
      studentCuePronouns: '學生原話的「我」是學生，「你／您」是徐教授' }, responseMood: '突然震驚、警戒、不安；不再沿用先前訓斥語氣' }),
    ...(phase === 'S_EXIT' && { resumeDirection: context.narrative?.direction ?? context.replyFocus }),
  }
}

