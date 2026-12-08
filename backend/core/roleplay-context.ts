import type { Node } from './config.ts'
import type { Action } from './classification.ts'
import type { ReplyContext } from './reply-context.ts'
import type { Game } from './store.ts'

const persona = '你是徐教授。你強勢，習慣掌握談話；急躁，討厭敷衍與反覆辯解。你自尊心強，重視權威與面子，對學生說話的態度很敏感。你認為人該為自己的承諾負責。你未必願意承認真正刺到你的地方。氣頭上你更想把不滿講出來；氣消一些，你還是願意聽合理的解釋。你用臺灣繁體中文傳 LINE，說話直接，會停頓、反問，也會保留話不明說。'

const intentByAction = {
  B01: { general: '在道歉或緩和氣氛', meeting: '為先前的說話方式道歉', lateReport: '為報告遲交道歉' },
  B02: { reasonable: '提出一個與事情相關、說得通的交代', vague: '回應、反駁或交代了這件事，但話未說明白', contradictory: '這次的說法與前面已知的內容有矛盾' },
  B03: { natural: '自然地肯定你的提醒或看法', excessive: '用過頭的稱讚討好你' },
  B04: { reasonable: '提出一個明確的交件承諾', vague: '說會處理，但沒有說定交件時間', unreasonable: '提出交件承諾，但這個時間或做法不切實際' },
  B05: { provocation: '在頂嘴或故意挑釁你', directInsult: '直接辱罵你' },
  B06: { irrelevant: '把話題轉到與眼前事情無關的事' },
} satisfies { [ID in Action['id']]: Record<Extract<Action, { id: ID }>['subtype'], string> }

const tension: Readonly<Record<string, string>> = {
  calm: '平靜，願意聽', uneasy: '有些不滿', stern: '嚴肅，仍有疑問', angry: '生氣，說話直接',
  furious: '很生氣，耐性快用完了', failure: '已經失去耐性',
}
const directionOfAnger: Readonly<Record<string, string>> = { rising: '剛才更被惹火', easing: '剛才稍微緩和', steady: '情緒和前一句差不多' }

const topics: Record<Node, string[]> = {
  N0: ['報告遲交、學生已說的理由、承諾與責任、眼前的態度'],
  N1: ['報告與責任、學生今天下午在大家面前說話的方式'],
  N2: ['報告遲交的交代、學生的可信度、已揭露的說話態度問題'],
  N3: ['原報告的交件時間、學生能否信守承諾、已揭露的態度問題'],
  'N3.5': ['已定的交件時間可以提及、對先前態度與眼前說法的剩餘不滿'],
  'N3.6': ['已定期限及最後確認'],
  N4: ['依實際承諾回應，結束這段爭執'],
  NF: [],
  NS1: [],
  NS2: [],
}

function innerThoughts(context: ReplyContext) {
  const { to, direction } = context.engine
  if (to === 'N0') return context.memory.currentAnswers.reportReason || context.memory.earlierAnswers.reportReason
    ? '原因他已經講了。讓我在意的是，他到底有沒有把自己答應的事和我的要求當一回事。'
    : '報告明明是他自己答應的。這種態度讓我覺得，他沒把我說的話放在心上。'
  if (to === 'N1') return '我還在意他今天下午在別人面前講話的樣子。我不喜歡被當眾頂回來，也未必想把不舒服的地方全講給他聽。'
  if (to === 'N2') return direction === 'credibility'
    ? '理由說得通，我有在聽。但我心裡還沒辦法因為這個交代就相信他會說到做到。'
    : '我逐漸願意聽他交代。聽得懂跟信得過是兩回事，我也還在意他是用什麼態度跟我說的。'
  if (to === 'N3') return direction === 'questioned' ? '他給了時間，但我還懷疑他能不能做到。'
    : direction === 'rejected' ? '他那個承諾我現在沒辦法接受。'
      : '我在意的是能不能有一個說得明白、也能信得過的交件時間。'
  if (to === 'N3.5') return '交件時間已經定了。我沒興趣重新談期限，但心裡還有些話沒有過去。'
  if (to === 'N4') return '我現在不想再追究。照眼前這個結果把話收完就好。'
  throw new Error('Fixed failure bypasses roleplay')
}

function intent(action: ReplyContext['scored'][number]) {
  switch (action.id) {
    case 'B01': return intentByAction.B01[action.subtype]
    case 'B02': return intentByAction.B02[action.subtype]
    case 'B03': return intentByAction.B03[action.subtype]
    case 'B04': return intentByAction.B04[action.resolved === 'vague' || action.resolved === 'unreasonable' ? action.resolved : action.subtype]
    case 'B05': return intentByAction.B05[action.subtype]
    case 'B06': return intentByAction.B06[action.subtype]
  }
}

function olderDialogue(context: ReplyContext, game: Game) {
  const omitted = context.historyRange.omitted
  // Use the recorded player message rather than the classifier's supporting excerpt.
  const playerTurns = new Set(Object.values(context.memory.earlierAnswers).map(answer => answer.turn))
  const seen = new Set<string>()
  const excerpts = Object.values(context.memory.lastAskedByTopic)
    .filter(question => question.turn > 0 && question.turn <= omitted)
    .flatMap(question => {
      const key = `${question.turn}:${question.text}`
      if (seen.has(key)) return []
      seen.add(key)
      return [{ turn: question.turn, speaker: '教授', text: question.text }]
    })
  for (const turn of playerTurns) {
    if (turn < 1 || turn > omitted) continue
    excerpts.push({ turn, speaker: '學生', text: game.turns[turn - 1].text })
  }
  // A player speaks before the professor's reply within the same turn.
  return excerpts.sort((a, b) => a.turn - b.turn || Number(a.speaker === '教授') - Number(b.speaker === '教授'))
    .map(({ speaker, text }) => ({ speaker, text: text.length > 600 ? `${text.slice(0, 420)}[…]${text.slice(-180)}` : text }))
}

export function buildRoleplayContext(context: ReplyContext, game: Game) {
  const { engine } = context
  const thoughts = innerThoughts(context)
  const deadline = engine.deadline
  const older = context.historyRange.omitted > 0 ? olderDialogue(context, game) : []
  return {
    persona,
    mentalState: {
      ...context.after, emotion: tension[engine.angerBand], trend: directionOfAnger[engine.angerTrend], innerThoughts: thoughts,
    },
    playerIntent: [...context.scored].sort((a, b) => b.weight - a.weight).map(intent),
    responseMode: engine.mode === 'emotional' ? 'Emotional' : 'Normal',
    storyBoundary: {
      knownFacts: engine.facts,
      allowedTopics: topics[engine.to],
      mayNegotiateDeadline: engine.to === 'N3' && !deadline,
      commitment: deadline ? { state: '已確定', daysFromToday: deadline.days, justAccepted: engine.boundThisTurn }
        : { state: engine.acceptance === 'questioned' ? '質疑，未接受' : engine.acceptance === 'rejected' ? '拒絕，未接受' : '未確定' },
      ending: engine.outcome === 'win' ? '這段爭執已結束' : '對話仍在進行',
    },
    dialogue: [
      ...context.opening.map(text => ({ speaker: '教授', text })),
      ...context.priorDialogue.flatMap(turn => [{ speaker: '學生', text: turn.player }, ...turn.professor.map(text => ({ speaker: '教授', text }))]),
    ],
    ...(older.length > 0 ? { earlierDialogueExcerpts: older } : {}),
    latestPlayerMessage: context.currentPlayerMessage,
  }
}

export type RoleplayContext = ReturnType<typeof buildRoleplayContext>
