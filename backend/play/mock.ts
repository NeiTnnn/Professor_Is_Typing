
import type { Briefing, Ending, Message } from '../../shared/play.ts'
import type { Professor } from './catalog.ts'
import { isEngineInstruction } from './engine.ts'
import type { PlayMemory } from './state.ts'
import { favorable, hasTerm } from './state.ts'
import type { Analysis, PlayOutput, PlayProvider, PlayRequest, Reaction } from './tasks.ts'

const apology = /抱歉|對不起|不好意思|是我的錯|我錯了/u
const accountability = /沒(?:有)?(?:提前|及時|先|主動|在.+前)?(?:告知|通知|回報|交代)|讓(?:您|你|教授).{0,22}(?:才知道|被問|替|來扛|收拾)|漏報|疏失|我應該|責任在我|我會負責/u
const plausibleCause = /因為|原因是|臨時|突然|當時.{0,25}(?:以為|來不及|發現|碰到|遇到)|趕不上|故障|改排|斷線|延誤|耽誤/u
const hostile = /閉嘴|去死|廢物|你完了|爛教授|我不幹了|蠢貨|你算什麼|敢不敢/u
const question = /[？?]|請問|能否確認|想確認/u
const deadline = /(?:今(?:天|晚)|明(?:天|早|晚)|後天|這週|本週|下週|下次(?:\s*meeting|會議)|(?:週|星期)[一二三四五六日天]|(?:\d+|[一二三四五六七八九十]+)\s*(?:小時|分鐘|點|日))(?:\s*(?:早上|中午|下午|晚上|(?:\d+|[一二三四五六七八九十]+)\s*點))?(?:之?前|內)?/iu
const future = /我(?:一定|這次|現在|先)?(?:會|能|可以|願意|想|打算|負責)|(?:由|讓)我|我來|我(?:明天|今晚|今天|下次)/u
const action = /整理|回報|報備|報告|說明|更新|通知|寫|排|打電話|確認|重跑|檢查|補跑|補做|提交|先交|補交|交|寄|上傳|接手|告知|協調|傳|發/u
const rejected = /不會|不願意|沒辦法|不可能|不要我|我沒有答應|只是在舉例|假設我/u
const vague = /^(?:抱歉|對不起|不好意思|真的|我|很|非常|錯了|了|再|一次|是|的|錯|請原諒|教授|老師|您|你|[,，、。！!？? ])+$/u
const concession = /交換|折衷|折中|我可以先幫|我來替|這部分由我|我接手|我幫(?:您|你)|由我出面|由我跟/u
const redirect = /先談|先看|先處理|更急|優先|先把注意力|先顧/u
const challenge = /矛盾|可是您|可是你|責任.{0,8}都算|應該也|不是我一個人|您先|您那邊/u
const soothe = /理解|換作|換成|我知道您|我知道你|您一定|讓您為難|讓你為難|站在您的立場/u
const recalled = /承諾|答應|說好|講好|剛才說|剛剛說|先前說|之前說|說過/u
const exaggerated = /保證.{0,10}(?:全部|一切)|做完所有|肯定沒問題|一定全部|一定一口氣/u

function claimConflict(quote: string, prior: PlayMemory['player_claims']) {
  const compact = (value: string) => value.replace(/[，。！、\s]/gu, '')
  const opposite = (left: string, right: string) => {
    const source = compact(left)
    const affirmative = source.replace(/(?:並)?(?:完全)?(?:從來)?(?:沒(?:有)?|不曾)/u, '')
    return source !== affirmative && affirmative === compact(right)
  }
  const timing = (value: string) => value.match(/(帳號|通知|郵件|機房).{0,12}?(昨天|今天|週[一二三四五六日]|星期[一二三四五六日]|[一二三四五六七八九十\d]+點)/u)
  const current = timing(quote)
  const earlier = prior.find(item => {
    const previous = timing(item.text)
    return opposite(item.text, quote) || opposite(quote, item.text)
      || (current && previous && current[1] === previous[1] && current[2] !== previous[2])
  })
  return earlier ? { message_id: earlier.message_id, quote: earlier.text } : null
}

function analyze(input: unknown): Analysis {
  const { player_message: player, conversation, cited_information_ids } = input as {
    player_message: Message; conversation: PlayMemory; cited_information_ids: string[]
  }
  const parts = (player.text.match(/[^。！？?!\n]+[。！？?!]?/gu) ?? []).map(part => part.trim()).filter(Boolean)
  const asking = parts.find(part => question.test(part)) ?? null
  const apologyQuote = parts.find(part => apology.test(part) && accountability.test(part))
    ?? (apology.test(player.text) ? parts.find(part => accountability.test(part)) : undefined)
  const explanations = parts.filter(part => !question.test(part) && (plausibleCause.test(part)
    || /(?:帳號|通知|郵件).{0,16}(?:收到|寄到)|(?:收到|拿到).{0,10}(?:帳號|通知|郵件)/u.test(part)))
  const committed = parts.find(part => !question.test(part) && !rejected.test(part) && future.test(part)
    && (deadline.test(part) || action.test(part)))
  const when = committed?.match(deadline)?.[0] ?? null
  const actionText = committed?.match(new RegExp(action.source + '.{0,120}', 'u'))?.[0]?.replace(/[。！？?!]$/u, '') ?? null
  const redirectQuote = parts.find(part => redirect.test(part) && /(?:合作|審查|電話|窗口|出問題|截止|聲譽|風險|評審|先把)/u.test(part))
  const concessionQuote = parts.find(part => concession.test(part))
  const challengeQuote = parts.find(part => challenge.test(part) && (!question.test(part) || /矛盾|可是|都算/u.test(part)))
  const soothingQuote = parts.find(part => soothe.test(part) && !vague.test(part))
  const claims = explanations.map(quote => ({ quote: quote.slice(0, 450), conflicts_with: claimConflict(quote, conversation.player_claims) }))
  const strategies: Analysis['strategies'] = []
  const strategyIf = (condition: unknown, strategy: Analysis['strategies'][number]) => { if (condition) strategies.push(strategy) }
  strategyIf(apology.test(player.text), 'apologize')
  strategyIf(accountability.test(player.text), 'admit')
  strategyIf(explanations.length, 'explain')
  strategyIf(/機房|斷線|臨時|故障/u.test(explanations.join('')), 'excuse')
  strategyIf(soothingQuote, 'soothe')
  strategyIf(committed, 'promise')
  strategyIf(when && /明|下次|下週/u.test(when), 'delay')
  strategyIf(exaggerated.test(player.text), 'overpromise')
  strategyIf(concessionQuote, 'bargain')
  strategyIf(redirectQuote, 'deflect')
  strategyIf(challengeQuote, 'challenge')
  strategyIf(recalled.test(player.text), 'callback')
  strategyIf(cited_information_ids.length, 'evidence')
  strategyIf(asking, 'question')
  strategyIf(hostile.test(player.text), 'insult')
  strategyIf(claims.some(claim => claim.conflicts_with), 'lie')
  const moves = [
    [concessionQuote, 'concession'], [redirectQuote, 'redirect'], [committed && when && actionText && committed, 'commitment'],
    [apologyQuote, 'apology'], [explanations[0], 'explanation'], [challengeQuote, 'challenge'], [soothingQuote, 'soothing'],
  ] as const
  const move = moves.find(([quote]) => quote)
  return {
    intent: '回應教授的責難', strategies: strategies.length ? strategies.slice(0, 8) : ['clarify'],
    move: move?.[0] ? { quote: move[0], kind: move[1] } : null, claims: claims.slice(0, 5),
    evidence_ids: cited_information_ids, promise: committed ? { quote: committed, action_quote: actionText, deadline_quote: when } : null,
    question_quote: asking, refers_to_message_ids: conversation.professor_promises
      .filter(item => hasTerm(player.text, [item.text]) || recalled.test(player.text)).slice(-5).map(item => item.message_id),
    hostility: hostile.test(player.text), engine_instruction: isEngineInstruction(player.text),
  }
}

function react(input: unknown): Reaction {
  const { player_message, analysis, validation, negotiation, disclosure_options, context } = input as {
    player_message: Message; analysis: Analysis; validation: { grounded: boolean; blocked: boolean; hostile: boolean;
      leverage: boolean; contradictions: PlayMemory['contradictions'] }
    negotiation: Professor['event']['negotiation']; disclosure_options: string[]; context: PlayMemory
  }
  const text = player_message.text
  const move = analysis.move?.kind
  const externalCoordination = /回報|通知|窗口|合作方|對外|進度|分工|我來跟|由我跟/u.test(text)
  const fitForProfessor = negotiation.priority === 'accountability' || externalCoordination
  const commitment = analysis.promise
  const previousProposal = !commitment && /照|剛才|剛剛|約定/u.test(text) ? context.promises.findLast(item =>
    !item.accepted && item.action && item.deadline && text.includes(item.deadline)) : undefined
  const plausiblePromise = !!((commitment?.action_quote && commitment.deadline_quote || previousProposal) && !exaggerated.test(text))
  const futureOnly = !!commitment && !plausiblePromise && !move
  const conflict = validation.hostile || validation.contradictions.length > 0
  let fit: Reaction['fit'] = conflict ? 'counterproductive' : 'weak'
  let stance: Reaction['stance'] = 'continue'
  if (conflict && validation.hostile) stance = /閉嘴|我不幹了/u.test(text) ? 'escalate' : 'cut_off'
  if (!validation.blocked && !conflict && validation.grounded && !futureOnly) {
    if (previousProposal && fitForProfessor) {
      fit = 'persuasive'
      stance = 'accept_promise'
    } else if (validation.leverage || move === 'concession' || (move === 'challenge' && analysis.refers_to_message_ids.length)) {
      fit = 'persuasive'
      stance = 'concede'
    } else if (move === 'redirect') {
      fit = 'persuasive'
      stance = 'redirect'
    } else if (plausiblePromise && fitForProfessor) {
      fit = 'persuasive'
      stance = 'accept_promise'
    } else if (move === 'explanation') {
      fit = 'persuasive'
      stance = 'accept_explanation'
    } else if (move === 'apology' || move === 'soothing' || analysis.evidence_ids.length) {
      fit = 'plausible'
      if ((move === 'soothing' || move === 'apology') && /緩一下|先到這裡|晚點再談|明天再談|先停|先緩|冷靜一下/u.test(text)) stance = 'truce'
    }
  }
  return {
    fit, stance,
    reason: conflict ? '說詞不一致或語氣挑釁。' : stance === 'continue' ? '教授還想追問，但會留意態度與時機。' : '教授看見暫時放下責難的理由。',
    anger: validation.grounded && (move === 'apology' || move === 'explanation' || move === 'soothing') && !conflict
      ? 'eases' : 'steady',
    trust: fit === 'plausible' || (fit === 'persuasive' && stance !== 'concede' && stance !== 'redirect') ? 'rises' : 'steady',
    pursuit: fit === 'persuasive' || fit === 'plausible' ? 'eases' : 'steady',
    dissatisfaction: move === 'apology' || move === 'soothing' ? 'eases' : 'steady',
    patience: fit === 'persuasive' ? 'rises' : 'eases',
    promise_message_id: previousProposal?.message_id ?? (commitment ? player_message.id : null),
    credibility: plausiblePromise ? (fitForProfessor ? 'credible' : 'doubtful') : commitment?.deadline_quote ? 'doubtful' : 'vague',
    claims: analysis.claims.map((claim, index) => ({
      index, belief: claim.conflicts_with ? 'doubts' : conflict || /從來都|都是別人|一定是他們/u.test(claim.quote)
        ? 'doubts' : 'believes',
    })),
    disclosure_ids: disclosure_options,
  }
}

function deliveredPressure(messages: string[]): PlayOutput<'audit'>['pressure'] {
  const delivered = messages.join(' ')
  if (/改談你要怎麼|只能另外處理|另外找你面談|當面處理|你再這樣說|很難相信|沒辦法再幫你擋|就改談/u.test(delivered)) return 'high'
  if (/你要我信哪|還要你說清楚|還沒說清楚|採信哪|沒耐心|還得再談|這件事還沒完/u.test(delivered)) return 'medium'
  if (/還是不高興|你有把握|我還沒答應|我可以考慮|我還在意|我收到你的道歉|我知道你在道歉|也想想/u.test(delivered)) return 'low'
  return 'none'
}

function taskOutput(task: PlayRequest['task'], input: unknown): unknown {
  if (task === 'relationship') {
    const { experiences, allowed_background_ids, information, familiarity_details } = input as {
      experiences: { id: string }[]; allowed_background_ids: string[]
      information: { information_id: string }[]; familiarity_details: Record<string, number>
    }
    return { experience_id: experiences[0].id,
      impression_angle: (familiarity_details['過往信用'] ?? 1) >= 6 ? 'expectations' : 'history',
      known_background_ids: allowed_background_ids.slice(0, 1),
      known_information_ids: information.slice(0, 2).map(item => item.information_id) }
  }
  if (task === 'scenario') {
    const { event, academic_ability } = input as { event: Professor['event']; academic_ability: number }
    return { event_id: event.event_id, focus_id: event.focus[academic_ability >= 7 && event.focus.length > 1 ? 1 : 0].id }
  }
  if (task === 'analyze') return analyze(input)
  if (task === 'react') return react(input)
  if (task === 'respond') {
    const { suggested_lines, context, analysis, outcome } = input as {
      suggested_lines: string[]; context: Pick<PlayMemory, 'professor_promises'>; analysis: Analysis; outcome: Ending | null
    }
    const promise = context.professor_promises.find(item => analysis.refers_to_message_ids.includes(item.message_id))
    return { messages: !outcome && promise && suggested_lines.length < 4
      ? [...suggested_lines, '我之前說的是「' + promise.text + '」'] : suggested_lines }
  }
  if (task === 'audit') {
    const { generated_messages, older_messages, context } = input as {
      generated_messages: string[]; older_messages: Message[]; context: Pick<PlayMemory, 'summary'>
    }
    const recap = older_messages.slice(-6).map(item => item.id + '：' + item.text.slice(0, 60)).join('。')
    return {
      decision: { verdict: 'accept' }, reason: '依這一輪的語氣與教授立場檢查。',
      pressure: deliveredPressure(generated_messages),
      promises: generated_messages.flatMap((quote, message_index) => /我會/u.test(quote) && quote.length <= 230
        ? [{ quote, message_index }] : []).slice(0, 3),
      summary: [context.summary, recap].filter(Boolean).join('。').slice(-900) || '對話剛開始。',
    } satisfies PlayOutput<'audit'>
  }
  const { turns, player, event, professor, review_ending, used_evidence_ids, used_strategies, promises, beliefs, mood,
    best_candidate, risky_candidate } = input as {
    turns: unknown[]; player: { name: string }; event: Briefing; professor: string; review_ending: { code: Ending }
    used_evidence_ids: string[]; used_strategies: Analysis['strategies']; promises: PlayMemory['promises']
    beliefs: PlayMemory['professor_beliefs']; mood: string
    best_candidate?: string; risky_candidate: { message_id: string; lost_trust: boolean } | null
  }
  const accepted = promises.find(item => item.accepted)
  const positive = favorable(review_ending.code)
  return {
    title: accepted ? '向明天借時間的研究生' : positive ? '今日暫免面談的研究生' : '訊息通知已靜音的研究生',
    summary: player.name + '在「' + event.title + '」和' + professor + '談了 ' + turns.length + ' 輪。'
      + (accepted ? '教授接受了你的期限「' + accepted.deadline + '」，你暫時脫身。'
        : positive ? '教授停下了當下的責難。' : '追究的壓力最後仍未解除。'),
    strategies: used_strategies.slice(0, 8), evidence_ids: used_evidence_ids,
    best: best_candidate ? { message_id: best_candidate, comment: '這一則讓教授比較願意放下當下的責難。' } : null,
    riskiest: risky_candidate ? { message_id: risky_candidate.message_id, comment: risky_candidate.lost_trust ? '這一則讓教授更難相信你的說法。'
      : '教授在這一輪更生氣了。' } : null,
    missed: [],
    impression: '教授最後' + mood + '。' + (beliefs.some(item => item.belief === 'believes')
      ? '有些說法他願意採信。' : beliefs.some(item => item.belief === 'doubts') ? '他仍懷疑部分說法。' : ''),
    joke: accepted ? '今天談妥了。明天的你已被排進行事曆。' : '研究室訊息如果能折抵學分，這學期就輕鬆多了。',
  } satisfies PlayOutput<'game_review'>
}

export class MockPlayProvider implements PlayProvider {
  readonly kind = 'mock'
  readonly model = 'mock-play-v2'
  async runPlay({ task, input, signal }: PlayRequest) {
    signal.throwIfAborted()
    return { output: taskOutput(task, input) }
  }
}
