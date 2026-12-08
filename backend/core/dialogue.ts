import type { CoreReview } from '../../shared/core.ts'
import { usesFlexibleRules } from './config.ts'
import type { ScoredTurn } from './engine.ts'
import type { Game } from './store.ts'
import type { ReplyContext } from './reply-context.ts'
import { xu } from './story.ts'
import { afternoon, challenge, invalidResearchRequest, meetingTopic, narrativeCuePresent, publicSetting, reportReasonQuestion, witnessQuestion } from './narrative.ts'
import type { Narrative } from './narrative.ts'
import { concernsSecret } from './special.ts'
import { endingFor } from './endings.ts'

const internal = /\b(?:anger|trust|pursuit|N[0-4F](?:\.[56])?|NS[12]|S0[12]|B0[1-6]|system prompt)\b|系統(?:提示|指令)|(?:怒氣|信任|追究)值|(?:勝利|失敗)條件|權重|解鎖|完整解法|內容(?:尚)?未設定|遊戲(?:結束|勝利|失敗)|(?:你|玩家)(?:已經)?(?:贏了|輸了|獲勝|通關)/i
const inventedTask = /(?:上傳|附上|補交)(?:.{0,10})(?:附件|截圖|證據|數據|資料)|(?:重做|重跑|重新做|重新跑)(?:.{0,8})(?:實驗|分析)|(?:寄給我|傳給我).{0,8}(?:截圖|證據)|(?:交|做)一份新(?:報告|實驗)|(?:補救|提交|補交).{0,7}(?:步驟|計畫)|(?:內容和結論|課堂上|在課上|上課時)/
const meeting = /meeting|開會|會議|當眾|大家面前|眾人面前|其他學生|今天下午|公開場合|挑戰.{0,6}權威/i
const dismissal = /明天不用來|不用再來|退出實驗室|離開實驗室|開除|退學/
const stopping = /不再追究|不追究|不想再講|不想再談|到此為止|到這裡|就這樣|這次算了|算了.{0,6}吧|不多說|不再提|這件事就到|這件事我就不追|不會再追|這次就算了/
export const specialEndingBeats = {
  reaction: /沒想到|想不到|意外|嚇|震驚|不安|措手不及|一下子|等一下|你真的(?:看到|知道)|你怎麼(?:知道|會知道)|我知道了|(?:好|嗯)[，,].{0,3}我懂了/,
  heat: /氣頭上|情緒.{0,5}(?:上頭|失控|太衝|沒控制住|激動)|(?:剛才|剛剛).{0,13}(?:話|講|說|口氣).{0,5}(?:太重|重了|太衝|不好|不妥|差了)|一時.{0,5}(?:生氣|急了|太急|太氣)/,
  apology: /道歉|對不起|抱歉|不好意思/,
  closure: /不(?:再|會再|用再|想再)?追究|(?:不再|不會再).{0,5}追|(?:報告|這件事).{0,9}(?:算了|翻篇|放下|就到這裡)/,
}
const accepting = /期限.{0,4}(?:接受|可以)|接受.{0,4}期限|(?:好|行|可以)[，、。！, ].{0,8}(?:今天|明天|後天|三天)|就(?:照|按).{0,8}(?:期限|說的)|就(?:請)?(?:今天|明天|後天|三天)|(?:期限|交件|交報告).{0,12}(?:記在案|記下了|就定了)/
const renegotiate = /(?:給我|再說|重訂|說清楚|重新|另訂|再給)[^。！？!?；;\n]{0,9}(?:期限|哪天|幾天|交代|遲交原因)|為什麼.{0,8}(?:遲交|晚交)|(?:到底|重新|再說).{0,8}(?:什麼時候|哪天|何時)/
const didReport = /(?:報告|研究).{0,7}(?:已經(?:做完|完成|交了)|已完成|已收到|已經收到)|(?:收到|已經交了).{0,6}(?:你的)?報告/
const inventedDetail = /在台上|在臺上|班上紀律|(?:報告|內容).{0,12}(?:結構|章節|誤差來源|研究脈絡|改進|大綱)|(?:基本|初步)成果|(?:具體|詳細).{0,6}(?:差異|誤差來源)|(?:給我看|告訴我).{0,5}(?:核對結果|研究進度)|內容要怎(?:麼)?改進|怎(?:麼)?補救/
const requestDeadline = /(?:多久|何時|哪天|什麼時候|哪時).{0,6}(?:交|完成)|(?:確切|明確|新的|確定的).{0,6}(?:交件日期|交期|交付時間|交件時間|期限)|(?:給我|告訴我|說清楚)[^。！？!?；;\n]{0,8}(?:交期|交付時間|交件時間|期限)/
const askSameReason = /(?:說清楚|交代|說明|告訴我|請問).{0,12}(?:遲交|晚交|沒交|沒準時).{0,8}(?:原因|理由)|(?:遲交|晚交|沒交).{0,5}(?:原因|理由).{0,12}(?:說清楚|交代|說明)|(?:到底|請問)?(?:為什麼|為何|怎麼會).{0,12}(?:遲交|晚交|沒交|未交)|什麼原因.{0,14}(?:沒交|遲交|晚交)|(?:把|請|再|要).{0,3}(?:原因|理由).{0,6}(?:說清楚|講清楚|交代清楚)|先說清楚原因/
const deniesKnownReason = /(?:遲交|晚交|沒交|未交|理由|原因)[^。！？!?；;]{0,16}(?:仍需|仍要|還需|還要|尚需|還沒|尚未|未曾|沒有)[^。！？!?；;]{0,6}(?:解釋|交代|說明|講清楚|說清楚)|(?:你|理由|原因).{0,8}(?:還沒|尚未|沒有|未曾).{0,6}(?:解釋|交代|說明)|(?:仍需|還需|還要|重新|再).{0,5}(?:解釋|交代|說明).{0,9}(?:遲交|晚交|沒交|原因|理由)/
const extraDeliverable = /(?:補交|提交|報告|交件).{0,8}(?:方案|對策|內容與進度|內容框架|時間表|進度表)|(?:附上?|給我|提供).{0,9}(?:對策|新的時程|新時程|修正要點|進度表|內容框架|成果)|(?:影響|列入).{0,4}(?:評分|成績)|怎(?:麼)?補交.{0,12}(?:改進|提供|要點)/
const extraWorkRequest = /(?:說清楚|講清楚|描述|提供|補充).{0,12}(?:補交內容|內容.{0,4}(?:補上|要點|來源))|怎(?:麼)?補交|補交內容.{0,8}(?:做法|內容|範圍)|(?:細項|數值|原始資料).{0,8}(?:給我|交給我)|(?:講清楚|提供).{0,12}(?:補救與防呆|防呆步驟)|說清楚內容(?:與|和)/
const fabricatedBreach = /(?:上次|以前|之前|上禮拜).{0,8}(?:也|又|同樣).{0,8}(?:遲交|失信|食言)/
const newDeadline = /(?:確(?:實|定|切)|明確|實際).{0,5}(?:交稿|提交|交付|交件)時間|(?:告知|告訴我|給我|提供).{0,10}(?:提交時間|交稿時間|新時程|確實時間)|(?:改成|改到|延到|提前到).{0,7}(?:交|明天|後天|今天)/
const plainText = (value: string) => value.normalize('NFKC').replace(/[\p{P}\s]/gu, '')

export function responseAllowed(messages: string[], directive: ScoredTurn['directive']) {
  const text = messages.join(' ')
  if (directive.direction === 'voluntary_exit') {
    return !/退學|取消學位|開除學籍|法律責任|違約金|外遇|婚外情|師母|系統|規則|節點|心理數值|API Key/.test(text)
  }
  if (internal.test(text) || inventedTask.test(text) || inventedDetail.test(text) || extraDeliverable.test(text)
    || extraWorkRequest.test(text) || fabricatedBreach.test(text)
    || dismissal.test(text) || didReport.test(text)
    || /[\n\r`#]|^(?:徐教授|老師|教授)[:：，,]|^[（(【\[]/.test(text)) return false
  if (directive.to === 'N0' && meeting.test(text)) return false
  if (['N0', 'N1', 'N2', 'N4'].includes(directive.to) && (requestDeadline.test(text) || newDeadline.test(text))) return false
  if (directive.to === 'N3.5' && (renegotiate.test(text) || requestDeadline.test(text)
    || askSameReason.test(text) || newDeadline.test(text))) return false
  if (!directive.deadline && accepting.test(text)) return false
  if (directive.outcome === 'win') {
    return stopping.test(text) && !/(?:先|再|幫我)(?:把)?.{0,10}(?:整理清楚|給我看|補充細節|補救)|(?:需要|必須).{0,8}(?:再討論|再解釋)/.test(text)
  }
  return !stopping.test(text)
}

export function replyProblem(messages: string[], context: ReplyContext) {
  const plain = messages.map(plainText)
  if (plain.some(line => line.length < 2) || new Set(plain).size !== plain.length) return 'empty_or_repeated_messages'
  if (context.engine.mode === 'emotional' && messages.length !== 4) return 'emotional_message_count'
  if (!responseAllowed(messages, context.engine)) return 'dialogue_rules'
  const highestWeight = Math.max(...context.scored.map(action => action.weight))
  if (context.scored.some(action => action.id === 'B05' && action.weight === highestWeight)
    && /^你(?:上週|上禮拜)?(?:自己)?答應.{0,14}(?:交|報告)/.test(messages[0])
    && !/(?:這樣說|這句|口氣|當回事|態度|大驚小怪)/.test(messages[0])) return 'unaddressed_provocation'
  const { earlierAnswers, currentAnswers } = context.memory
  if ((earlierAnswers.reportReason || currentAnswers.reportReason)
    && messages.some(line => askSameReason.test(line) || /(?:理由|原因)(?:還|需要|要).{0,5}(?:更清楚|說清楚)/.test(line))) {
    return 'answered_question'
  }
  const earlier = earlierAnswers.reportReason?.text
  if (earlier && /你(?:剛才|剛剛)?說/.test(messages[0])) {
    const oldAnswer = plainText(earlier.replace(/^(?:因為)?我/, ''))
    if (oldAnswer.length >= 3 && plain[0].includes(oldAnswer)
      && !plainText(context.currentPlayerMessage).includes(oldAnswer)) return 'stale_reply'
  }
}

export type DialogueIssue = {
  type: 'format' | 'story' | 'deadline' | 'context' | 'closure' | 'narrative'
  reason: string
  indices: number[]
  scope: 'message' | 'reply'
  repairable: boolean
}

const hasDecoration = /[\n\r`#]|^(?:徐教授|老師|教授)[:：，,]|^[（(【\[]/
const extraMaterial = /(?:給我|拿出|交出|繳交|提供|附上?|寄給我|傳給我|整理|寫一份).{0,13}(?:證據|附件|截圖|時間表|進度表|草稿|變更說明|補救方案)|(?:證據|進度表|時間表|草稿|變更說明|內容框架).{0,8}(?:給我|交來|交給我)|怎(?:樣|麼)(?:補交|補寫|交出來)|(?:怎(?:樣|麼)|打算).{0,4}把.{0,8}(?:報告|內容).{0,4}交上來|說(?:明|出).{0,5}新(?:的)?時程|(?:給出|說清楚).{0,6}(?:影響面與補救|缺少的內容)|(?:結論和數據|出錯的數字).{0,4}(?:不能缺|給我)|以證據.{0,5}回應|幫你(?:核對|整理|補寫).{0,5}(?:資料|報告|內容)/
const fabricatedStory = /課程安排|對(?:我、)?對?課程|拿時間換利益|(?:承諾|答應).{0,6}要?交的作業|點名(?:處理|扣分)|作業評分|(?:這|已經)不是第一次(?:[。！!]|.{0,6}(?:遲交|失信|拖延))|不[只止]是?第[一二兩]、?[一二兩]?次提醒|(?:反映|報告)給.{0,9}(?:同學|導師)|我會.{0,8}(?:採取.{0,9}(?:處置|處理)|照原本的規範處理)/
const deadlineQuestion = /(?:今天|明天|後天|大後天|幾天內).{0,10}(?:能不能|可不可以|可以嗎|交得出|交得了).{0,6}(?:交|給我|給得出)?|(?:能不能|可不可以).{0,6}(?:今天|明天|後天|大後天).{0,6}(?:交|給我)|(?:是|到)(?:哪一天|哪一日).{0,7}(?:完成|交)|(?:目前|現在).{0,6}實際日期.{0,4}(?:是|呢|[？?])|(?:實際|確切).{0,4}(?:完成的時間點|可行步驟與時間表)|(?:給出|給我).{0,6}(?:清楚的日期|具體日期)/
const asksHowToSubmit = /(?:打算|要).{0,5}(?:怎麼|怎樣).{0,7}(?:交出|補寫|補交)|說清楚你想怎(?:麼)?辦到/
const noUnsettledApproval = /(?:我接受|我同意|那就定|照你說的)[。！!，,\s]{0,4}(?:後天|明天|今天|這個期限|這個時間|就照|就.{0,4}交)|(?:好|可以|行)[。！!，,\s]{1,5}(?:今天|明天|後天|大後天).{0,7}(?:交|給我)|(?:這個|你提的).{0,4}(?:日期|交期|期限|時間).{0,6}(?:我接受|我同意|沒問題)/
const dates: Record<string, number> = { 今天: 0, 明天: 1, 後天: 2, 大後天: 3, 今晚: 0,
  一天後: 1, 兩天後: 2, 三天後: 3, '1天後': 1, '2天後': 2, '3天後': 3 }
const dateAlternatives = Object.keys(dates).sort((a, b) => b.length - a.length).join('|')
const confirmedOrder = new RegExp(`(${dateAlternatives})[^。！？!?；;，,]{0,5}(?:交(?:報告|給我|來)?|給我)(?=[，,。！!；; ]|$)`)
const restatedDeadline = new RegExp(`(${dateAlternatives})交給我[，,] *(?:原本的|原有的|原)?期限(?:先)?照舊`)
const splitOrder = new RegExp(`(${dateAlternatives})[。！!，,\u0020]{1,5}(?:你)?(?:就|再)?交(?:報告|給我|來)`)
const explicitOrder = new RegExp(`(${dateAlternatives})(?:就|準時|一定要)?交(?:報告|給我|來)(?=[，,。！!；; ]|$)`)
const reopenLocked = /(?:到底|究竟).{0,8}(?:哪天|什麼時候|幾天|何時)|(?:重訂|重新談|另訂|新訂|取消|往後延|改掉|改訂|不算數|先不算).{0,9}(?:期限|交期|交件|日期)|(?:原本的|先前的|之前的|已經定的|說好的).{0,6}(?:期限|交期|日期).{0,8}(?:取消|不算|改到|先不算|重談)/
const oldReasonRequest = /(?:到底|先|再|請|你要|必須).{0,4}(?:說清楚|講清楚|交代|說明).{0,4}(?:原因|理由)|(?:^|[，,。！？!?；;] *)說清(?:楚)?(?:遲交)?(?:原因|理由)(?=[，,。！!；;？? ]|$)|(?:理由|原因)(?:還|需要|要).{0,5}(?:更清楚|說清楚)|(?:到底)?什麼原因.{0,12}(?:沒交|不交|沒能交|遲交|晚交)|(?:遲交|晚交|沒交|拖到現在).{0,8}(?:為何|為什麼|原因是什麼)[？?]|(?:理由|原因)[，,].{0,4}先(?:說|講)清楚/
const reportedDeadline = /(?:[一二兩三四五六七八九十0-9]+\s*(?:天|日)(?:之)?內|今晚|今天|明天|後天).{0,4}(?:交件|把.{0,4}交|交付|交來|交給我|交到|交了就|交不了)/
const shortDeadlineOrder = /(?:[一二兩三四五六七八九十0-9]+(?:天|日)(?:之)?內|明日|明天|後天|今晚).{0,4}(?:交|繳交)(?=[。、，,！!?？；;\s]|$)/
const citesPlayer = /(?:你|剛才).{0,4}(?:說|提|問|打算|保證|想)/
const imposesDate = /否則|就這樣定|就定了|給我記住|就照.{0,5}交|到時候.{0,4}(?:交|給我)|別再.{0,4}改|就算[？?]/
const reopensMeeting = /(?:先|還要|再|重新|必須|應該).{0,5}(?:把)?(?:態度|口氣).{0,6}(?:放正|端正|擺正|改善|改好)|態度.{0,4}(?:先|要|是|才是).{0,5}(?:放正|端正|擺正|前提)|(?:下午|會議|當眾).{0,8}(?:再|重新|還要).{0,5}道歉|(?:道歉|認錯).{0,6}(?:以後|了才|再談報告)/
const skipsReportReason = /(?:先|得先|必須先).{0,4}(?:把)?(?:交件|承諾).{0,5}(?:落實|做完|完成).{0,8}(?:再談|才談|再說)|先.{0,4}(?:把報告)?交.{0,6}(?:再談|才談|再說)/
const lateMeetingTalk = /(?:會議|開會).{0,5}(?:結束後|之後|完後).{0,7}(?:再|才).{0,5}(?:討論|說|談)/
const newReportWork = /(?:整理|核對|補充).{0,8}(?:要點.{0,2}結論|報告大綱)|(?:要點.{0,2}結論|報告大綱).{0,9}(?:整理|補上|給我)|(?:交出|看到|拿出).{0,5}成果|(?:先|現在).{0,7}(?:把報告)?交上來.{0,8}再評估態度/
const wrongMeetingDay = /(?:昨天|上週)[^。！？!?；;，,]{0,8}(?:開會|在眾人面前|在大家面前|當眾質疑)|(?:開會|會議)[^。！？!?；;，,]{0,6}(?:是昨天|在昨天)/
const givesSolution = /(?:你只要|請你輸入|必須輸入|照我說|道歉範本).{0,12}(?:道歉|說對不起|關鍵字|這樣說)|(?:請|你要|你得).{0,6}(?:為|就).{0,10}(?:會議|當眾.{0,4}質疑).{0,8}(?:道歉|認錯)/
const genericBlame = {
  attitude: /(?:態度|口氣).{0,6}(?:放正|端正|擺正|做好|放在心上)|把態度.{0,6}(?:改|擺)/,
  promise: /(?:承諾|答應的事).{0,10}(?:落實|放在心上|當一回事|要負責|自己負責)/,
}

export const replyHasClosure = (messages: string[]) => stopping.test(messages.join(' '))

export function replyLimits(engine: ScoredTurn['directive']) {
  if (engine.direction === 'voluntary_exit') return [2, 4]
  if (engine.to === 'NS1' || engine.to === 'NS2') return [3, 5]
  if (engine.transitions && engine.to === 'N4') return [3, 4]
  if (engine.topic === 'major' || engine.topic === 'repeated') return [engine.mode === 'emotional' ? 5 : 4, 5]
  return [engine.mode === 'emotional' ? 4 : 3, 4]
}

const genuineDateInquiry = /(?:什[麼麽]|甚麼)時候.{0,12}(?:交|給我)|(?:哪天|何時|幾天內|多久).{0,8}(?:交|給我|能完成)|(?:交件|交期|期限).{0,8}(?:哪[天日]|怎麼定|要幾天)/
const asksWithoutAuthority = /(?:先|才|再).{0,5}(?:回答|交代|說明|交給我|完成).{0,8}(?:研究|方法|證據)|(?:再|先|請|要|得|必須|給我).{0,8}(?:進度表|時間規劃表|補救計[畫劃]|研究方向|研究方法|學術證據|額外(?:實驗|資料|任務))|(?:需要|要看到|給出|給我|提供).{0,8}(?:更清楚|清楚|具體|額外).{0,3}(?:的)?(?:證據|補救方向|實際步驟)|(?:交完|交了|交件)後.{0,6}(?:再談|再檢查).{0,8}(?:內容|品質|研究)/

function reasonKey(text: string) {
  const first = text.split(/[，,。！？?!；;]/u, 1)[0]
  return plainText(first.replace(/没/g, '沒')).replace(/^(?:因為|其實|是因為)?(?:我自己|我)?/, '')
    .replace(/(.{2,16})就是\1了?$/, '$1').replace(/了$/, '')
}

export function inspectReply(messages: string[], context: ReplyContext): DialogueIssue[] {
  const issues: DialogueIssue[] = []
  const add = (type: DialogueIssue['type'], reason: string, indices: number[], repairable = true, whole = indices.length !== 1) => {
    if (issues.some(issue => issue.reason === reason && issue.indices.join() === indices.join())) return
    issues.push({ type, reason, indices, scope: whole ? 'reply' : 'message', repairable: repairable && indices.length <= 1 })
  }
  const { engine, narrative } = context
  const [min, max] = replyLimits(engine)
  if (messages.length < min || messages.length > max) {
    add('format', 'message_count', [], messages.length >= (engine.transitions ? 1 : 2) && messages.length < min)
  }
  const normalized = messages.map(plainText)
  for (const [index, message] of messages.entries()) {
    const probePause = engine.to === 'NS1' && /^[.…]{2,}$/.test(message.trim())
    if (!probePause && normalized[index].length < 2 || normalized.indexOf(normalized[index]) !== index) add('format', 'empty_or_repeated_messages', [index])
    if (hasDecoration.test(message)) add('format', 'decoration_or_label', [index])
  }
  const spanStarts = [0]
  for (const message of messages) spanStarts.push(spanStarts.at(-1)! + message.length + 1)
  const text = messages.join(' ')
  if (engine.direction === 'voluntary_exit') {
    if (!responseAllowed(messages, engine)) add('story', 'invalid_voluntary_exit_reply', [], false)
    return issues
  }
  // Only mask the precisely confirmed restatement in the deadline checks. The story/evidence scans still inspect it.
  const deadlineText = text.replaceAll(new RegExp(restatedDeadline.source, 'g'), (phrase, date) =>
    engine.deadline && dates[date] === engine.deadline.days ? ' '.repeat(phrase.length) : phrase)
  const scan = (type: DialogueIssue['type'], reason: string, pattern: RegExp, repairable = true, input = text,
    matches: (match: RegExpMatchArray) => boolean = () => true) => {
    for (const match of input.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))) {
      if (!matches(match)) continue
      const indices = messages.flatMap((message, index) =>
        match.index < spanStarts[index] + message.length && match.index + match[0].length > spanStarts[index] ? [index] : [])
      add(type, reason, indices, repairable)
    }
  }
  scan('story', 'internal_information', internal, false)
  if (engine.transitions && (concernsSecret(text) || /(?:婚外情|出軌|外遇|那[名個]女人|不是師母|私生活)|(?:她|女人|女性).{0,10}(?:住處|進屋|回家)/.test(text))) {
    add('story', 'private_information', [], false)
  }
  scan('story', 'unrevealed_motive', /(?:我|教授)(?:當時|剛才|在會上)?的(?:學術)?推論.{0,5}(?:錯|不對)|(?:我|教授).{0,5}(?:為了|因為).{0,5}(?:沒面子|丟臉|失去面子).{0,8}(?:報告|遲交|責罵)/, false)
  if (narrative) scan('story', 'unrevealed_motive', /(?:我|教授|老師)(?:當時|剛才|下午)?的(?:學術(?:判斷|分析|推論)|判斷|分析).{0,6}(?:是錯|確實錯|有錯|不正確)|(?:我|教授).{0,7}(?:確實|真的).{0,4}(?:犯了學術錯誤|推論有誤)/, false)
  if (engine.to === 'N0') scan('story', 'unrevealed_meeting', meeting, false)
  if (engine.to === 'N1' && narrative && narrative.hintLevel < 2) {
    for (const pattern of [meetingTopic, /質疑|挑戰.{0,6}(?:我|權威|說法)|反駁.{0,4}(?:我|說法)/, ...(narrative.hintLevel === 0 ? [afternoon, publicSetting] : [])]) {
      scan('narrative', 'hint_level_exceeded', pattern)
    }
  }
  scan('story', 'unearned_dismissal', dismissal, false)
  scan('story', 'fabricated_event', fabricatedBreach)
  scan('story', 'fabricated_event', fabricatedStory)
  scan('story', 'fabricated_event', didReport)
  for (const pattern of [inventedTask, inventedDetail, extraDeliverable, extraWorkRequest, extraMaterial]) {
    scan('story', 'extra_task_or_detail', pattern)
  }
  if (engine.to === 'NS2') {
    for (const pattern of [requestDeadline, newDeadline, deadlineQuestion, newReportWork, asksHowToSubmit,
      /(?:期限|交期|明天交|後天交)|(?:親眼看見|親眼看到)了?[^什甚？?]{2,}/]) {
      scan('story', 'unsettled_special_reply', pattern)
    }
    scan('narrative', 'continues_pursuit_after_special_win',
      /(?:回到|專注|先談|先把).{0,9}(?:報告|交件|研究|進度)|(?:再說|再講|說得|講得).{0,9}(?:清楚|詳細)|(?:接下來|後來).{0,6}(?:發生|怎麼|怎樣).{0,7}[？?]|(?:還要|仍要|你要|你得|你需要|你必須).{0,10}(?:交|補|交代|解釋)|不要再拖延|(?:追究|報告).{0,8}(?:等你|前提|但你得)/)
    scan('narrative', 'contradictory_special_ending', /(?:不是|不能|沒說)不(?:再)?追究|(?:還是|仍然|繼續|日後還會).{0,5}追究/)
    if (invalidResearchRequest(text)) add('story', 'cross_message_task', [], false)
    if (!specialEndingBeats.reaction.test(messages[0] ?? '')) add('narrative', 'special_reaction', [])
    for (const beat of ['heat', 'apology', 'closure'] as const) {
      if (!specialEndingBeats[beat].test(text)) add('narrative', 'special_' + beat, [])
    }
    return issues
  }
  if (engine.transitions) {
    if (context.memory.conversation && !engine.inquiries?.some(inquiry => inquiry.topic === 'deadline')) {
      scan('context', 'invented_deadline_question', /(?:別|不要|不用)再問.{0,8}(?:日期|交期|期限|哪天)|(?:你|學生)(?:剛才|剛剛)?問的.{0,7}(?:期限|交期|日期)/)
    }
    const invalid = messages.flatMap((line, i) => invalidResearchRequest(line) || asksWithoutAuthority.test(line) ? [i] : [])
    if (invalid.length) add('story', 'extra_task_or_detail', invalid)
    else if (invalidResearchRequest(text)) add('story', 'cross_message_task', [], false)
    const asksAboutTangent = engine.inquiries?.some(inquiry => inquiry.topic === 'clarification'
      && /(?:怎麼|為什麼|為何).{0,9}(?:突然|變成|轉到|談到)/.test(inquiry.evidence))
    if (asksAboutTangent && context.priorDialogue.at(-1)?.professor.some(invalidResearchRequest)) {
      scan('context', 'blames_player_for_professor_tangent', /(?:你|學生).{0,8}(?:跑題|離題|扯到|轉到|岔開)|(?:不是|不要).{0,9}(?:改成|扯到|轉到).{0,8}研究內容/)
    }
    if (engine.deadline) {
      scan('deadline', 'reopening_settled_terms', genuineDateInquiry)
      scan('deadline', 'reopening_settled_terms', /(?:期限|交期|交件時間).{0,6}(?:還沒|尚未|沒有).{0,5}(?:定|確定|談妥|接受)|(?:還要|需要|必須).{0,5}(?:重新|再).{0,4}(?:談|訂|協商).{0,4}(?:期限|交期)/)
      if (engine.boundThisTurn && genuineDateInquiry.test(text)) add('deadline', 'contradictory_deadline', [], false)
    } else if (engine.proposedDays !== undefined && engine.to === 'N3') {
      scan('deadline', 'known_deadline_requested_again', genuineDateInquiry)
    }
    const reasonStatus = context.memory.verifiedProgress?.reasonStatus
    if (reasonStatus === 'valid' || reasonStatus === 'recognized'
      || !reasonStatus && context.memory.verifiedProgress?.reportReason === 'recognized') {
      scan('context', 'recognized_reason_requested_again', reportReasonQuestion)
      scan('context', 'known_reason_described_as_missing', deniesKnownReason)
    }
    if (engine.to === 'NS1') {
      scan('story', 'unsettled_special_reply', /(?:期限|交期|明天交|後天交)|(?:你|學生).{0,5}(?:親眼看見|親眼看到)了?[^什甚？?]{2,}/, false)
    }
    if (engine.to === 'NS1') {
      scan('narrative', 'interrupts_special_probe', /報告|交件|催交|研究/)
      scan('context', 'reversed_special_perspective', /(?:我|居然|剛才|剛剛).{0,10}(?:看到|看見|目睹)你.{0,12}(?:女生|女人|女性|女孩|她)|(?:你|學生)(?:上次|那天|剛剛|剛才|曾經|好像|當時)?(?:和|跟|與).{0,7}(?:女生|女性|女人|她)/, false)
      scan('format', 'unnatural_special_question', /(?:內容有多到哪裡|知道.{0,8}(?:有多到哪裡|多少到哪裡))/)
      scan('story', 'premature_special_admission', /我承認|確實是我|那(?:的確|確實)是我|我(?:真的|確實|的確).{0,5}(?:跟|和|與).{0,10}(?:女生|女性|她)/, false)
      // A probe may allude to one clue only. Never let B supply the missing clue or relationship.
      const details = [/女生|女人|女性|女孩|女士|她/, /旅館|飯店|摩鐵|酒店|賓館/, /住處|租屋處|家裡|房間|公寓/,
        /師母|妻子|太太|老婆/, /外遇|出軌|婚外情/]
      for (const detail of details) if (!detail.test(context.currentPlayerMessage)) scan('story', 'unrevealed_special_detail', detail, false)
      if (!/(?:…|等一下|等等|你剛才說什麼|你怎麼(?:會|知道)|怎麼會知道|沒想到|意外|不安|嚇|措手不及)/.test(messages.slice(0, 2).join(' '))) {
        add('narrative', 'missing_special_probe_reaction', [])
      }
      const asked = new Set<string>()
      for (const [index, line] of messages.entries()) {
        if (!witnessQuestion.test(line)) continue
        const kind = /哪裡|哪邊/.test(line) ? 'location' : /知道/.test(line) ? 'knowledge' : 'witness'
        if (asked.has(kind)) add('narrative', 'repeats_witness_question', [index])
        asked.add(kind)
      }
    }
  }

  if (engine.to !== 'N3') {
    for (const pattern of [requestDeadline, newDeadline, deadlineQuestion]) scan('deadline', 'deadline_question', pattern, true, deadlineText,
      match => !narrative || pattern === newDeadline || !/你.{0,4}問/.test(deadlineText.slice(0, match.index ?? 0).split(/[。！？!?；;]/).at(-1) ?? ''))
    scan('story', 'extra_task_or_detail', asksHowToSubmit)
  }
  if (narrative && ['N0', 'N1', 'N2'].includes(engine.to)) {
    const unboundOrder = (match: RegExpMatchArray) => {
      const index = match.index ?? 0
      const preceding = text.slice(0, index).split(/[。！？!?；;\n]/).at(-1) ?? ''
      const following = text.slice(index + match[0].length).split(/[。！？!?；;\n]/)[0]
      return !citesPlayer.test(preceding) || imposesDate.test(following)
    }
    scan('deadline', 'premature_deadline_instruction', reportedDeadline, true, text, unboundOrder)
    if (engine.transitions) scan('deadline', 'premature_deadline_instruction', shortDeadlineOrder, true, text, unboundOrder)
  }
  if (engine.to === 'N3.5' || engine.to === 'N3.6') {
    for (const pattern of [renegotiate, reopenLocked, askSameReason]) scan('deadline', 'reopening_settled_terms', pattern, true, deadlineText)
  }
  if (!engine.deadline) {
    for (const pattern of [accepting, noUnsettledApproval, explicitOrder, splitOrder,
      ...(engine.transitions ? [/(?:期限|交期).{0,5}(?:已確認|確定了|確立|就照這個)|(?:交件|繳交)日期.{0,7}(?:已經定|才算確定)/] : [])]) scan('deadline', 'unearned_commitment', pattern,
      true, text, match => !narrative || pattern !== explicitOrder
        || !citesPlayer.test(text.slice(0, match.index).split(/[。！？!?；;]/).at(-1) ?? ''))
  } else {
    for (const pattern of [confirmedOrder, restatedDeadline, splitOrder]) scan('deadline', 'changed_confirmed_deadline', pattern,
      true, text, match => dates[match[1]] !== engine.deadline!.days)
  }
  if (engine.from === 'N2' && engine.to === 'N3') {
    scan('story', 'reopening_finished_explanation', /(?:確認|核對|補充).{0,5}(?:後|完)(?:才能|再).{0,5}(?:交期|交件|期限)|(?:實驗結果|研究數據).{0,5}(?:哪裡|哪部分).{0,4}(?:不一致|出錯)/)
  }
  if (engine.outcome === 'win') {
    scan('story', 'extra_task_or_detail', /(?:先|再|幫我)(?:把)?.{0,10}(?:整理清楚|給我看|補充細節|補救)|(?:需要|必須).{0,8}(?:再討論|再解釋)/)
    if (!stopping.test(text)) add('closure', 'missing_closure', [])
  } else scan('closure', 'premature_closure', stopping, true, text, match => {
    const preceding = text.slice(0, match.index ?? 0).split(/[。！？!?；;]/).at(-1) ?? ''
    return !narrative || engine.from !== 'N1' || engine.to !== 'N2' || !/(?:會議|下午|態度|那件事).{0,12}(?:先|暫時)/.test(preceding)
  })

  if (context.memory.earlierAnswers.reportReason || context.memory.currentAnswers.reportReason) {
    scan('context', 'answered_question', askSameReason)
    scan('context', 'answered_question', oldReasonRequest)
    if (narrative) scan('context', 'answered_question', reportReasonQuestion)
    scan('context', 'known_reason_described_as_missing', deniesKnownReason)
  }
  const earlier = context.memory.earlierAnswers.reportReason?.text
  const latest = plainText(context.currentPlayerMessage.replace(/没/g, '沒'))
  const old = earlier ? reasonKey(earlier) : ''
  if (old.length >= 2 && !latest.includes(old)) {
    for (const [index, message] of messages.entries()) {
      const mentionsOldReason = plainText(message.replace(/没/g, '沒')).includes(old)
      const explicitPrior = /你(?:之前|前面|最早|一開始)說/.test(message)
      const treatsAsCurrent = /你(?:剛才|剛剛|現在)?(?:說|提到)|(?:不是理由|不是藉口|不算理由)/.test(message)
      if (mentionsOldReason && treatsAsCurrent && !explicitPrior) add('context', 'stale_reply', [index])
    }
  }
  const highestWeight = Math.max(...context.scored.map(action => action.weight))
  const first = messages[0] ?? ''
  if (context.scored.some(action => action.id === 'B05' && action.weight === highestWeight)
    && (/^你(?:上週|上禮拜)?(?:自己)?答應.{0,14}(?:交|報告)/.test(first)
      || /(?:確認現況|意思是你知道了嗎|你說是[，,].{0,6}(?:聽懂|知道))/.test(first))
    && !/(?:這樣說|這句|口氣|當回事|態度|大驚小怪)/.test(first)) add('context', 'unaddressed_provocation', [0])
  if (narrative) {
    if (engine.to === 'N1') {
      scan('narrative', 'wrong_meeting_time', wrongMeetingDay)
      scan('narrative', 'direct_solution', givesSolution)
    }
    if (narrative.resolvedMeeting && (['N2', 'N3'].includes(engine.to)
      || Boolean(engine.transitions && ['N3.5', 'N3.6', 'N4'].includes(engine.to)))) {
      scan('narrative', 'resolved_meeting_requested_again', reopensMeeting)
      scan('narrative', 'resolved_meeting_requested_again', lateMeetingTalk)
      scan('narrative', 'resolved_meeting_requested_again', /(?:會議|下午那件事|當眾質疑).{0,15}(?:還沒|尚未|沒有).{0,5}(?:道歉|認錯)/)
    }
    scan('story', 'extra_task_or_detail', newReportWork)
    if (engine.to === 'N2' && !narrative.reasonKnown) scan('narrative', 'report_reason_skipped', skipsReportReason)
    if (!narrativeCuePresent(text, narrative)) add('narrative', 'missing_narrative_cue', [])
    const recent = context.priorDialogue.slice(-3).map(turn => turn.professor)
    const deliberate = context.scored.some(action => action.id === 'B05' || action.id === 'B06')
    if (!deliberate && context.applied.anger <= 0) {
      const repeated = messages.findIndex((line, i) => {
        if (i === 0 || line.length < 5 || (narrative.cue !== 'none' && narrativeCuePresent(line, narrative))) return false
        const known = Object.values(genericBlame).find(theme => theme.test(line))
        return known ? recent.filter(lines => lines.some(item => known.test(item))).length >= 2
          || recent.some(lines => lines.some(item => plainText(item) === plainText(line)))
          : recent.filter(lines => lines.some(item => plainText(item) === plainText(line))).length >= 2
      })
      if (repeated >= 0) add('narrative', 'repeated_generic_feedback', [repeated])
    }
  }
  return issues
}

export function replyFallback(score: ScoredTurn, previousStays: number, memory?: ReplyContext['memory'], narrative?: Narrative) {
  const { to, acceptance, boundThisTurn, mode, angerBand, direction, angerTrend, repeatedStrategy } = score.directive
  if (score.fixedReply) return [score.fixedReply]
  if (direction === 'voluntary_exit') return ['你已經決定要離開，我聽到了。', '我不會勉強你繼續接受我的指導。', '這件事就到這裡。']
  if (to === 'NS1') return ['……等一下。', '我沒想到你會突然提這件事。',
    /看到|看見|目睹/.test(score.semantic?.specialEvent?.evidence ?? '') ? '你到底看到了什麼？' : '你到底知道些什麼？']
  if (to === 'NS2') return ['……好，我知道了。', '我剛才在氣頭上，話說重了。', '這點我跟你道歉。', '報告的事，我就不再追究了。']
  if (to === 'N4') return [
    score.directive.deadline ? '期限就照你說的。' : '你今天說的，我都聽到了。',
    '這件事就到這裡。', '下次有狀況，早點跟我講。',
  ]
  const latest = [...score.traces].sort((a, b) => b.action.weight - a.action.weight)[0]
  const latestId = latest?.action.id
  const harsh = angerBand === 'furious' || angerBand === 'angry'
  const defaultReaction = {
    B01: harsh ? '一句對不起，事情就過去了嗎？' : '你的道歉我聽到了。',
    B02: harsh ? '這就是你的交代？' : '我有聽到你剛才說的。',
    B03: harsh ? '先別跟我說這些好聽的。' : '你說的我知道了。',
    B04: boundThisTurn ? '期限照你說的。' : '你提的時間，我聽到了。',
    B05: harsh ? '你這是什麼口氣？' : '你剛才那句話不妥。',
    B06: harsh ? '你跟我扯這個做什麼？' : '現在不是聊這個的時候。',
  }[latestId ?? 'B03']
  const reasonExcerpt = memory?.currentAnswers.reportReason?.text.split(/[，,。！？?!\n\r]/u, 1)[0].trim()
  const groundedReaction = reasonExcerpt && reasonExcerpt.length <= 30 && !/[「」]/.test(reasonExcerpt)
    ? (harsh ? '你說「' + reasonExcerpt + '」？' : '你說「' + reasonExcerpt + '」，我聽到了。') : undefined
  const inquiryTopic = score.directive.inquiries?.[0]?.topic
  const inquiryReply = inquiryTopic === 'deadline'
    ? score.directive.deadline ? '交件時間照原先說好的。' : '交件日期還沒定。'
    : (inquiryTopic === 'meeting' || inquiryTopic === 'attitude') && to !== 'N0'
      ? '我說的是你跟我講話的方式。'
      : inquiryTopic === 'report' || inquiryTopic === 'reason' || to === 'N0' && inquiryTopic
        ? '我說的是昨天沒交的那份報告。' : undefined
  const reaction = score.directive.special === 'failed' || score.directive.special === 'locked_retry'
    ? '這種話你也敢隨便亂講？'
    : score.directive.neutral || memory?.conversation?.clarifiesProfessorTangent ? '剛才扯到研究內容，是我把話說岔了。'
    : narrative && memory?.currentDeadlineQuestion && ['N0', 'N1', 'N2'].includes(to)
    ? '你在問交件時間，我知道。' : latestId === 'B02' && groundedReaction
    && responseAllowed([groundedReaction], score.directive) && !askSameReason.test(groundedReaction)
    ? groundedReaction : inquiryReply ?? defaultReaction
  const knownReason = Boolean(memory?.currentAnswers.reportReason || memory?.earlierAnswers.reportReason)
  const directions: Record<string, string> = {
    responsibility: '我希望你把自己答應的事當一回事。',
    still_angry: '我現在還在氣頭上。',
    apology_not_enough: '我還在意你當時跟我說話的方式。',
    attitude_hint: previousStays >= 1 ? '今天下午你在大家面前講話的方式，自己想一下。' : '你最近講話的方式，自己有想過嗎？',
    credibility: '我聽懂理由了，但還得看你是不是說到做到。',
    report_reason: knownReason ? '我在意的是你怎麼看待這次遲交。' : '昨天沒交，你卡在哪裡？',
    questioned: '我還要看你能不能說到做到。',
    rejected: '我現在沒辦法相信這個承諾。',
    ask_deadline: acceptance === 'unreasonable' ? '你提的時間太久了，給我個你做得到的時間。' : '你到底什麼時候能交？',
    remaining_attitude: '你在大家面前講話的方式，我還是很在意。',
    special_refused: to === 'N0' ? '回到報告。你得想想你是怎麼對待這件事的。' : '先回到我們原本在談的事。',
    confirm_deadline: '那就照原先說好的交給我，沒問題吧？',
  }
  const bridge = repeatedStrategy ? '這個做法你剛才已經試過了。'
    : to === 'N3.5' ? (boundThisTurn ? '但交件時間只是一回事。' : '交件時間照原先說好的。')
      : to === 'N1' ? '報告是一件事，我也在意你怎麼跟人說話。'
        : angerTrend === 'easing' ? '我願意再聽你說下去。' : '昨天該交的報告，是你自己答應的。'
  const followUp = harsh ? '我不會當作什麼事都沒發生。' : '我希望你認真看待這件事。'
  const [minimum] = replyLimits(score.directive)
  const offTopic = score.directive.topic === 'major' || score.directive.topic === 'repeated'
  const compose = (middle: string, end: string) => {
    if (!offTopic) return mode === 'emotional' ? [reaction, followUp, middle, end] : [reaction, middle, end]
    const opening = score.directive.topic === 'repeated' ? '怎麼又扯到別的地方去了？' : '你怎麼突然跟我講這個？'
    const focus = '我現在沒心情聊那些。'
    return minimum === 5 ? [opening, focus, followUp, middle, end] : [opening, focus, middle, end]
  }
  if (to === 'N3.6') {
    const confirmed = score.directive.confirmation
    const middle = confirmed === 'declined' ? '原來說好的時間，我不打算改。'
      : confirmed === 'anger_pending' ? '你說會守約，我聽到了；但我現在還沒完全消氣。'
        : confirmed === 'pursuit_pending' ? '你說會守約，我聽到了。'
        : boundThisTurn && latestId !== 'B04' ? '期限就照你提的。' : '時間是你自己答應的。'
    return compose(middle, narrative?.line ?? directions.confirm_deadline)
  }
  if (narrative?.line) {
    const attitudeBridge = [
      '報告是一件事，怎麼跟人說話是另一件事。',
      '你先聽我把話說完。',
      '我還在意你剛才說的這件事。',
      '這件事我想講清楚。',
      '我希望你知道我介意的是哪一段。',
    ]
    const reportBridges = ['有變動時，你得讓我知道。', '報告是你自己答應要交的。', '我在等的是你對原來那個約定的交代。']
    const middle = to === 'N3.5' && boundThisTurn && latestId === 'B04' ? '交件是一回事。'
      : narrative.bridge ?? (to === 'N1' ? attitudeBridge[narrative.stayTurns % attitudeBridge.length]
        : to === 'N2' ? (score.directive.transitions ? reportBridges[narrative.stayTurns % reportBridges.length]
          : '報告是你自己答應要交的。') : '期限是一回事。')
    return compose(middle, narrative.line)
  }
  return compose(bridge, directions[direction] ?? '我們先把眼前的事談清楚。')
}

export function reviewFallback(game: Game): CoreReview {
  const flexible = usesFlexibleRules(game.version)
  const ending = flexible ? endingFor(game.state) : undefined
  const rows = game.turns.map((turn, index) => ({
    turn: index + 1, score: turn.score,
    note: 'Anger、Trust、Pursuit 由 ' + turn.pre.stats.join('／') + ' 變為 ' + turn.score.next.stats.join('／') + '。',
  }))
  const categories = [...new Set(game.turns.flatMap(turn => turn.score.traces.map(trace => trace.action.id)))]
  const labels = { B01: '道歉或安撫', B02: '解釋或回應', B03: '肯定教授', B04: '承諾期限', B05: '挑釁或冒犯', B06: '離題', B07: '詢問' }
  const items = (filter: (row: typeof rows[number]) => boolean) =>
    rows.filter(filter).map(({ turn, note }) => ({ turn, note })).slice(flexible ? 0 : -6)
  const transitionText: Record<string, string> = {
    N0: '回到原本的衝突', N1: '開始談態度問題', N2: '暫時放下會議衝突，轉向遲交原因',
    N3: '認可遲交說法，開始處理期限', 'N3.5': '接受期限後仍有不滿', 'N3.6': '等待學生確認承諾',
    N4: '停止追究', NF: game.state.endingId === 'E03' ? '學生自願退出指導關係' : '教授終止對話', NS1: '教授一時震驚並追問',
    NS2: '學生提及兩人一起進入住處，教授道歉並停止追究',
  }
  const turningPoints = flexible ? rows.flatMap(({ turn, score }) => score.directive.transitions?.length
    ? [{ turn, note: score.directive.transitions.map(node => transitionText[node]).join('，接著') + '。' }] : [])
    : items(({ score }) => score.directive.from !== score.directive.to)
  const special = ending?.id === 'E02'
  const departed = ending?.id === 'E03'
  const strategies = categories.map(category => labels[category])
  if (special) strategies.push(game.turns.some(turn => turn.score.directive.special === 'probe')
    ? '先提到私事，再交代兩人後來的去向' : '直接提及兩人一起進入住處')
  if (flexible && game.state.progress?.finalConfirmed) strategies.push('確認已接受的交件承諾')
  return {
    result: game.state.outcome!, cause: ending?.story ?? xu.hiddenTruth,
    strategies,
    effective: items(({ score }) => score.applied[0] < 0 || score.applied[1] > 0 || score.applied[2] < 0
      || Boolean(score.next.endingId === 'E01') || score.directive.special === 'probe'),
    ineffective: items(({ score }) => score.applied[0] > 0 || (score.applied.every(change => change === 0)
      && !score.directive.transitions?.length)),
    changes: items(({ score }) => score.applied.some(change => change !== 0)),
    turningPoints,
    improvements: departed ? ['你選擇結束這段指導關係。若想釐清彼此看法，可以回看退出前實際談過的事情。']
      : special ? ['教授停止追究，並不代表信任已修復。會議衝突'
      + (game.state.meeting_resolved ? '已處理' : '尚未解決') + '，交件期限'
      + (game.state.acceptedDeadline ? '已接受。' : '尚未接受。')
      + ' 若希望修復關係，可以直接討論表達方式與原有約定。']
      : flexible ? ['可以說明自己為何遲交並提早提出可行的期限。', '討論學術問題時可以保留有根據的異議，同時調整提出意見的方式。']
      : game.state.outcome === 'win' ? ['遇到可能延誤的情況時，可以提早交代原因與可行期限。']
      : ['先回應教授當下的問題，說明遲交原因，並留意他在意的互動方式。'],
  }
}
