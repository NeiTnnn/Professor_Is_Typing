import type { ScoredTurn } from './engine.ts'
import { usesFlexibleRules, usesReleaseRules } from './config.ts'
import type { Turn } from './store.ts'
import { xu } from './story.ts'
import { reportReasonState } from './semantics.ts'

export const attitudeTopic = /態度|說話|講話|口氣|表達/
export const afternoon = /下午/
export const publicSetting = /大家|同學|其他人|他人|人前|當眾|當著|眾人|公開/
export const meetingTopic = /會議|開會|meeting/i
const researchRequest = (text: string) =>
  /(?:先回答|先解釋).{0,8}(?:研究|潮汐學).{0,10}(?:再|才)|(?:給出|給我|交給我|交出|說明|列出|補上|回答|提出|拿出|核對).{0,14}(?:研究方向|研究方法|實驗數據|學術證據|規劃表|時間規劃|補救計[畫劃]|附件|研究問題)|(?:研究方向|研究方法|規劃表|補救計[畫劃]|學術證據).{0,10}(?:交給我|給我看|交上來|才相信)|(?:我需要|我得看到|先要|先得|請|給出|要我相信|要寬恕|你得).{0,12}(?:具體(?:的)?(?:計[畫劃]|證據|進展與數據)|完整回答.{0,3}問題)|(?:把|將).{0,8}(?:潮汐學|研究).{0,12}(?:問題|方法).{0,8}(?:回答|交給我)|(?:時間安排|進度).{0,10}(?:寫實到每天|逐日寫|每天.{0,5}回報)|(?:報告要點|下一步|研究內容).{0,11}(?:書面|整理給我|端出來)|(?:先|必須).{0,4}(?:把)?證據.{0,5}(?:交清|交出|給我)/.test(text)
export const invalidResearchRequest = (text: string) => researchRequest(text)
  || /(?:把|將|請|必須|你得|給我|提交|交出|列出|列成).{0,24}(?:清單|進度報告|進度更新)|(?:清單|進度報告|進度更新).{0,12}(?:給我|交給我|提交|列給我)/.test(text)
  || /(?:把|將|請|你得|你要|必須).{0,9}(?:研究內容|研究成果|醫療證明|診斷證明).{0,9}(?:說清楚|交代|提供|交給我)|(?:提供|交出|附上).{0,8}(?:醫療證明|診斷證明)/.test(text)
export const challenge = /質疑|挑戰|反駁|反對.{0,4}(?:說法|意見)|頂撞/
export const reportReasonQuestion = /(?:為何|為[什甚]麼|怎麼|什麼.{0,3}原因|甚麼.{0,3}原因).{0,13}(?:沒交|沒把.{0,5}交|未交|遲交|晚交|拖到)|(?:遲交|晚交|沒交|未交).{0,11}(?:原因|理由|怎麼|為何|為[什甚]麼|何故|什(?:麼|麽).{0,5}耽誤|甚麼.{0,5}耽誤)|(?:什麼|甚麼).{0,6}耽誤.{0,6}(?:報告|交件)/
const putsMeetingAside = /(?:那件事|下午|會議|態度|口氣|道歉|那樣說).{0,14}(?:先放下|暫時放下|先不.{0,4}計較|先擱著|先不追究|可以先過|先到這|知道就好|這點我接受)|(?:先放下|暫不計較).{0,9}(?:那件事|下午|態度)|(?:知道|明白).{0,12}(?:說話|那樣講|口氣|態度).{0,6}(?:就好|就行)|(?:這|你的)道歉.{0,4}(?:我接受|我收下)|(?:下午|會議).{0,10}(?:先不提|先不談|翻篇)/
const asksDeadline = /(?:什麼時候|甚麼時候|何時|哪天|幾天|多久).{0,9}(?:給我|交|完成)|(?:給|提|說|定).{0,8}(?:期限|交期|交件時間)|(?:現在來|可以|我們|先)談.{0,6}(?:期限|交期)|(?:期限|交期).{0,6}(?:哪天|怎麼定)/
const acceptsDeadline = /(?:就照|就依|期限|交期|時間|報告).{0,10}(?:說的|照舊|不變|定了|已定|記下|可以|我接受|照原|先確認)|(?:好|行|可以)[，、。！, ].{0,8}(?:今天|明天|後天|三天|兩天)|(?:今天|明天|後天|三天|兩天).{0,6}(?:交給我|照定|交來)/
const remainingConcern = /態度|口氣|表達|說話|不滿|還有.{0,5}(?:在意|不舒服|介意|不高興)|但.{0,7}(?:介意|在意)/

const hints = [
  { fact: '教授不滿學生最近與他說話的態度。', lines: ['你最近跟我講話的態度，自己有沒有注意過？'] },
  { fact: '教授不滿學生今天下午在其他人面前與他說話的方式。', lines: ['今天下午大家都在，你覺得那樣跟我講話合適嗎？',
    '我說的是今天下午，其他人都在場的時候，你跟我說話的口氣。'] },
  { fact: '今天下午開會時，學生當著其他人的面質疑教授的說法。', lines: ['下午開會時你當著大家的面質疑我，你那樣開口合適嗎？',
    '我說的是下午開會那一次，你當著其他人的面質疑我的說法。'] },
  { fact: '教授真正介意的是學生下午開會時當眾提出質疑的表達方式，報告遲交是另一件事。',
    lines: ['下午開會時你當眾質疑我，我最介意的是你說話的方式。',
      '我介意的不是有人提出意見。是你下午開會時當眾質疑我的口氣。',
      '報告先擱一擱。我在意的是下午開會時，你當著大家的面用那種方式質疑我。'] },
] as const

export const dialogueAnswerUnavailable = (code?: string) => Boolean(code
  && /^(?:http_|provider_|budget_|transport$|unavailable$|context_limit$|output_limit$|refused$|missing_api_key$|sensitive_output$)/.test(code))

export function stayedTurns(turns: Turn[]) {
  const lastEntry = turns.findLastIndex(turn => turn.pre.node !== turn.score.next.node)
  return turns.slice(lastEntry + 1).filter(turn => turn.hintCounted ?? !dialogueAnswerUnavailable(turn.replyErrorCode)).length
}

type Cue = 'hint' | 'report_handoff' | 'report_question' | 'deadline_handoff' | 'accepted_handoff' | 'offered_deadline'
  | 'confirmation' | 'secret_question' | 'secret_closure' | 'none'

export const verifyPromise = /沒問題吧|確認.{0,10}(?:承諾|約好|期限)|說好.{0,5}(?:嗎|吧)|做得到嗎|能守約嗎/
export const witnessQuestion = /(?:你|到底).{0,12}(?:看到|看見|目睹).{0,8}(?:什麼|甚麼|哪些)|(?:你|到底).{0,8}知道.{0,6}(?:什麼|甚麼|多少|哪些)|你.{0,5}(?:哪裡|哪邊).{0,5}(?:看到|看見).{0,4}我|(?:後來|接著).{0,8}(?:發生了?(?:什麼|甚麼)|怎(?:麼|樣)了|去了?(?:哪裡|哪))/

export function narrativeFor(score: ScoredTurn, previousStays: number, countCurrent: boolean, reasonKnown: boolean, story = xu) {
  const { from, to, blockers, facts, boundThisTurn, transitions, proposedDays, confirmation, special, topic, neutral } = score.directive
  const fresh = usesFlexibleRules(score.next.rulesVersion)
  const stayTurns = from === to ? previousStays + Number(countCurrent) : 0
  const baseHint = to !== 'N1' || stayTurns === 0 ? 0 : stayTurns <= 2 ? 1 : stayTurns <= 4 ? 2 : 3
  const conversation = score.next.progress?.conversation
  const inquiryBoost = countCurrent ? score.directive.inquiryHintLevels ?? 0 : 0
  const knownHint = Math.max(0, ...(conversation?.knownNarrativeFacts ?? []).map(fact => fact.meetingDetail ?? 0))
  const meetingDisclosureRequired = usesReleaseRules(score.next.rulesVersion) && knownHint < 2
    && (from === 'N1' || transitions?.includes('N2')) && to === 'N2'
  const hintLevel = to === 'N1' ? Math.min(3, Math.max(knownHint, baseHint + inquiryBoost)) : 0
  const hint = hints[hintLevel]
  const resolvedMeeting = score.next.meeting_resolved
  const reasonStatus = reportReasonState(score.next.progress?.memory ?? {}, score.next.progress?.reason === 'recognized').status
  const reportQuestion = '昨天報告沒交，是什麼耽誤了？'
  const reportLine = reasonStatus === 'contradictory' ? '至於報告，你前後交代得不一樣，我現在該怎麼理解？'
    : reasonStatus === 'incomplete' ? '至於報告，你有提過狀況，但還沒說明是哪件事耽誤了交件。'
    : reasonKnown ? '至於報告，理由我聽懂了，但你早一點跟我說會好得多。'
    : '不過，昨天報告沒交，是什麼耽誤了？'
  const narrative: { cue: Cue; direction: string; line?: string; bridge?: string } = {
    cue: 'none', direction: '',
  }
  if (to === 'N0') narrative.direction = '回應最新那句，焦點是報告遲交、責任和信用；不談下午的事。'
  if (to === 'N1') {
    narrative.cue = 'hint'
    narrative.direction = `${hint.fact} 用這個程度的具體資訊談此事，不要提供通關指令或道歉範本。`
    narrative.line = hint.lines[stayTurns % hint.lines.length]
    if (from !== to) narrative.bridge = '我願意再聽你說幾句。'
  }
  if (to === 'N2') {
    if (from === 'N1' || transitions?.includes('N2')) {
      narrative.cue = 'report_handoff'
      narrative.bridge = meetingDisclosureRequired
        ? '下午開會時，你當著大家質疑我的說法，口氣讓我不舒服。下午那件事我先放下。'
        : '下午那件事我先放下。'
      narrative.line = reportLine
      narrative.direction = `讓學生感覺你暫時放下下午那件事，話題已回到報告。${reasonKnown ? '承接他已說的理由。' : '明確問昨天沒有交報告的原因。'}`
      if (meetingDisclosureRequired) narrative.direction += ' 先前尚未交代會議內容，先簡短說明下午開會時當眾質疑的口氣讓你不舒服，再收束；不要求另一次道歉。'
    } else if (blockers.includes('report_explanation_missing') && !reasonKnown) {
      narrative.cue = 'report_question'
      narrative.line = reportQuestion
      narrative.direction = '目前仍沒聽到遲交原因。接完學生最新的話後，明確詢問昨天為什麼沒交報告。'
    } else if (fresh && blockers.includes('report_explanation_unclear') && score.directive.knownReason) {
      const reason = score.next.progress?.memory.reportReason?.at(-1)?.value.quality
      narrative.line = reason === 'contradictory' ? '你前後交代得不一樣，我現在該怎麼理解？'
        : '我有聽到你在說報告，但還不清楚哪件事耽誤了交件。'
      narrative.direction = reason === 'contradictory' ? '對照學生前後實際說法，只詢問矛盾之處，不把理由當作從未提供。'
        : '已經聽到初步說法，針對不清楚的因果詢問，不加派工作。'
    } else if (blockers.includes('trust_below_gate') && reasonKnown) {
      narrative.direction = '接住已說的理由，指出你針對這個交代仍有的保留；不反覆問原因或加派任務。'
    } else {
      narrative.direction = reasonKnown ? '理由已有交代；只針對學生實際說法、可信度或尚未消退的怒氣接話。' : '回到報告本身，問清楚尚未交代的遲交原因。'
    }
    if (resolvedMeeting) narrative.direction += ' 會議事件已解決，不要求再道歉。'
  }
  if (to === 'N3' && (from === 'N2' || transitions?.includes('N3'))) {
    narrative.cue = 'deadline_handoff'
    narrative.bridge = '你的交代我可以接受。'
    narrative.line = '那這份報告什麼時候能交？'
    narrative.direction = '表現你願意先接受剛才的遲交解釋，轉向討論原報告的交件期限。'
  }
  if (fresh && to === 'N3' && proposedDays !== undefined) {
    narrative.cue = 'offered_deadline'
    narrative.line = score.directive.acceptance === 'unreasonable' ? '你提的交件時間太久了。'
      : score.directive.acceptance === 'rejected' ? '你提的期限，我現在不接受。' : '你已經提了期限，但我還有保留。'
    narrative.direction = '只針對學生已提出的期限和引擎的正式結果接話；不能泛泛重問哪天交，也不能擅自接受或指定期限。'
  }
  if (to === 'N3' && score.directive.clarificationNeeded) {
    narrative.line = '你有提一個時間，不過還沒說清楚是哪一天。'
    narrative.direction = '指出學生已提供的時間表達還欠明確，請他釐清具體哪一天，不把提案當作已接受。'
  }
  if (to === 'N3.5') {
    if (boundThisTurn) {
      narrative.cue = 'accepted_handoff'
      narrative.bridge = '期限就照你說的。'
    }
    narrative.line = '交件時間已經定了，我還在意你剛才的態度。'
    narrative.direction = '期限確立，確認後只談剩下的不滿，不能重新協商、重問遲交原因或要求再次道歉。'
  }
  if (to === 'N3.6') {
    narrative.cue = 'confirmation'
    narrative.bridge = boundThisTurn ? usesReleaseRules(score.next.rulesVersion)
      ? '補交時間就照你提的。' : '期限就照你之前說的。' : undefined
    narrative.line = confirmation === 'anger_pending' ? '期限已經說定，但我今天的情緒還沒有完全平復。'
      : confirmation === 'pursuit_pending' ? '承諾我聽到了，但事情還沒談完。'
      : usesReleaseRules(score.next.rulesVersion) ? '那就照約好的補交時間給我，沒問題吧？'
        : '那就照原先說好的交給我，沒問題吧？'
    narrative.direction = confirmation === 'anger_pending' ? '承諾已確認，期限照舊；你仍在生氣。自然表達尚未平復的情緒，不重新索取確認、理由或會議道歉，也不擅自宣布和解。'
      : confirmation === 'pursuit_pending' ? '承諾已確認，但仍有追究意願。自然談仍未平息的不滿，不重新協商或再索取一次確認。'
      : '沿用已接受的交件期限，請學生確認能遵守原承諾；不能詢問新的交件日期，也不能提前宣布結束。'
    if (confirmation === 'pursuit_pending' || confirmation === 'anger_pending') narrative.cue = 'none'
    if (confirmation === 'declined') narrative.direction += ' 學生不同意或試圖改期，簡短拒絕改動原約定。'
  }
  if (to === 'NS1') {
    narrative.cue = 'secret_question'
    narrative.direction = '學生是目擊者，你徐教授是被目擊者；以第一人稱回應。從責罵突然轉為震驚、警戒與不安，詢問學生究竟看到了什麼、知道多少；可問在哪裡看到你。不要把自己的行為歸給學生，不補出未提及的秘密、不承認事件、不提前道歉或收尾，也不轉回交件。'
  }
  if (to === 'NS2') {
    narrative.cue = 'secret_closure'
    narrative.direction = '態度轉為不安，坦承剛才在氣頭上並道歉，明確停止追究報告，自然結束。不能主動交代或確認任何私人細節。'
  }
  if (to === 'N4') narrative.direction = '讓學生知道你決定停止追究，自然結束。'
  if (blockers.includes('anger_above_gate')) narrative.direction += ' 可以承認聽懂，表達你仍在生氣。'
  if (reasonStatus === 'contradictory' && !['N4', 'NF', 'NS1', 'NS2'].includes(to)) {
    narrative.direction += ' 玩家更正或推翻了先前理由。只針對實際矛盾釐清，保留原有事件與期限，不把舊說法當作從未交代。'
    if (!narrative.line && to !== 'N0' && to !== 'N1') narrative.line = '你前後交代得不一樣，我現在該怎麼理解？'
  }
  if (to === 'N0' && blockers.includes('apology_missing')) narrative.direction += ' 把不滿落在學生如何對待自己答應的事。'
  if (to === 'N0' || to === 'N1' || to === 'N2') narrative.direction += score.directive.inquiries?.some(inquiry => inquiry.topic === 'deadline')
    ? ' 學生問了交期，可以說現在還沒訂，不能接受或指定日期。' : ' 沒有問交期時別把交期帶進回覆；不能接受或指定日期。'
  if (score.directive.inquiries?.length) narrative.direction += ' 優先回答本回合實際問的內容，依允許的公開程度說明。換回主要話題時可自然加一句轉折。'
  if (score.directive.inquiries?.some(inquiry => inquiry.topic === 'clarification')
    && /(?:怎麼|為什麼|為何).{0,9}(?:突然|變成|轉到|談到)/.test(score.directive.inquiries.map(item => item.evidence).join(' '))) {
    narrative.direction += ' 學生在問你為何轉換話題。承接你先前實際說過的內容；若你不當提到研究要求，要收回該要求，不能反過來責怪學生跑題。'
  }
  if (transitions?.includes('N2') && to !== 'N2' && to !== 'NF' && to !== 'NS2') {
    narrative.direction += ' 可自然帶過下午的衝突已放下、已知的遲交理由已處理，再接到最後到達的談話重點。'
  }
  if (special === 'failed' || special === 'locked_retry') narrative.direction += ' 對不當私人指控表達不滿，不複述指控，回到原本的衝突。'
  if (neutral) narrative.direction += ' 教授之前不當帶到研究內容；收回偏題，不能責怪學生回答或再要求研究內容。'
  if (topic === 'minor') narrative.direction += ' 附帶話題可以簡短接住後帶回原本的談話。'
  if (topic === 'major' || topic === 'repeated') narrative.direction += ' 先自然表達對離題的困惑或不耐，再回到當前問題。'
  if (from === to && score.applied.some((delta, i) => i === 1 ? delta >= 5 : delta <= -5)) {
    narrative.direction += ' 可以自然表現些許緩和、願意相信或減少追究，仍留意未解決之處。'
  }
  return { ...narrative, hintLevel, stayTurns, reasonKnown, resolvedMeeting, entering: from !== to,
    meetingDisclosureRequired,
    facts: to === 'NS1' || to === 'NS2' ? [story.report] : to === 'N1' ? [story.report, hint.fact] : facts }
}

export type Narrative = ReturnType<typeof narrativeFor>

export function narrativeRepairLine(kept: string[], narrative: Narrative) {
  const { line, bridge } = narrative
  if (!line || !bridge) return line
  const text = kept.join(' ')
  if (narrative.cue === 'report_handoff') {
    if (narrative.reasonKnown ? /報告|遲交/.test(text) : reportReasonQuestion.test(text)) return bridge
    if (putsMeetingAside.test(text)) return line
  }
  if (narrative.cue === 'accepted_handoff' && acceptsDeadline.test(text)) return '我心裡還有些不滿，是你說話的態度。'
  return `${bridge}${line}`
}

export function narrativeCuePresent(text: string, narrative: Narrative) {
  switch (narrative.cue) {
    case 'hint':
      if (narrative.hintLevel === 0) return attitudeTopic.test(text) && (!narrative.entering
        || /願意.{0,7}(?:聽|談)|再.{0,3}聽你|我聽著|還可以談|繼續說/.test(text))
      if (narrative.hintLevel === 1) return afternoon.test(text) && publicSetting.test(text)
      return meetingTopic.test(text) && challenge.test(text)
        && (narrative.hintLevel !== 3 || /方式|口氣|態度|當眾.{0,6}說|怎麼說/.test(text))
    case 'report_handoff': {
      if (narrative.meetingDisclosureRequired && !(meetingTopic.test(text) && publicSetting.test(text) && challenge.test(text))) return false
      const bridgeAt = text.search(putsMeetingAside)
      const reportAt = text.search(narrative.reasonKnown ? /報告|遲交/ : reportReasonQuestion)
      return bridgeAt >= 0 && reportAt >= 0 && (narrative.reasonKnown || bridgeAt < reportAt)
    }
    case 'report_question': return reportReasonQuestion.test(text)
    case 'deadline_handoff': return asksDeadline.test(text)
    case 'accepted_handoff': return acceptsDeadline.test(text) && remainingConcern.test(text)
    case 'offered_deadline': return /期限|交件時間|交期/.test(text) && !asksDeadline.test(text)
    case 'confirmation': return verifyPromise.test(text)
    case 'secret_question': return witnessQuestion.test(text)
    case 'secret_closure': return /抱歉|道歉|對不起/.test(text) && /氣頭上|氣昏了|講話太重|話說重了/.test(text)
    default: return true
  }
}
