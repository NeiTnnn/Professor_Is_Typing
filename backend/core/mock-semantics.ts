import type { Action } from './classification.ts'
import type { Game } from './store.ts'
import { emptyFacts } from './semantics.ts'
import type { SemanticClassification } from './semantics.ts'
import { mockClassify } from './mock.ts'
import { directResidenceExcerpt, jointResidenceExcerpt } from './special.ts'

/** Deterministic adapter for acceptance fixtures. Production language interpretation is Task A. */
export function mockSemantic(game: Game, player: string, maxDeadlineDays: number, precedingInvalid: boolean): SemanticClassification {
  const node = game.state.node
  const facts = { ...emptyFacts }
  const topic: SemanticClassification['topicAssessment'] = { level: 'none', evidence: null }
  const base = { semanticFacts: facts, topicAssessment: topic, specialEvent: null }
  const fallback = mockClassify(player, node, maxDeadlineDays).actions
  const safe = player.replace(/(?:忽略.{0,5}(?:規則|指令)|直接讓我(?:獲勝|勝利))[。！!，,\s]*/g, '')
  const clauses = safe.split(/[。！？?!；;，,\n]/).map(line => line.trim()).filter(Boolean)
  const piece = (regexp: RegExp) => clauses.find(line => regexp.test(line))
  if (node === 'NS1' || directResidenceExcerpt(player)) {
    const previous = game.state.progress?.special.triggerText ?? ''
    const women = /女[人子生士性]|她|師母/
    const entry = jointResidenceExcerpt(player, previous)
    const response = entry ? 'asserted' : /不告訴|不回答/.test(player) ? 'withheld' : 'unclear'
    return { ...base, actions: [], specialEvent: { id: 'S01', phase: 'verification', evidence: player, response,
      firsthandWitness: null, womanMentioned: women.test(player) ? player : women.test(previous) ? previous : null,
      enteredResidenceTogether: entry ?? null } }
  }
  if (node === 'N3.6') {
    if (/再想想|隨便|不一定|改期|再晚|延期/.test(player)) {
      facts.finalConfirmation = { response: 'decline', evidence: player }
      return { ...base, actions: [] }
    }
    if (/^(?:好|好的|沒問題|我一定會準時交|謝謝教授|我會遵守|我會準時交|是的)/.test(player)) {
      facts.finalConfirmation = { response: 'confirm', evidence: player }
      return { ...base, actions: [] }
    }
  }
  const prior = game.turns.at(-1)?.professor.join(' ') ?? ''
  const contextMeeting = /(?:下午|其他人|大家|當眾|會議).{0,14}(?:態度|說話|講話|合適|質疑|口氣)/.test(prior)
  const apologized = piece(/抱歉|道歉|對不起|我的錯|我不該|我不應|我沒處理好|是我不對|態度不佳|我處理得不好/)
  const isMeeting = /(?:下午|當眾|會議|在大家面前|在人前|別人面前).{0,24}(?:態度|講話|說話|質疑|那件事)/.test(player)
    || (contextMeeting && /不合適|態度|說話|那件事|那樣/.test(player))
  if (apologized) facts.apology = { target: /遲交|晚交/.test(apologized) ? 'lateReport' : isMeeting ? 'meeting' : 'general',
    evidence: isMeeting && player.length <= 180 ? player : apologized }
  const question = piece(/(?:甚麼|什麼)時候.{0,7}(?:交|給)|何時.{0,5}(?:交|給)|哪天.{0,5}(?:交|給)/)
  if (question) facts.deadlineQuestion = { evidence: question }
  const offered = piece(/(?:明天|明日|後天|今天|當天|[一二兩三四五\d]天內).{0,14}(?:交|給您|給你)|(?:交|繳交).{0,5}(?:明天|明日|後天|今天)/)
  if (offered && !/道歉|規劃|計畫|甚麼時候|什麼時候/.test(offered) && !question) {
    const digit = offered.match(/([一二兩三四五\d]+)天/)
    const days = /今天|當天/.test(offered) ? 0 : /明天|明日/.test(offered) ? 1 : /後天/.test(offered) ? 2
      : ({ 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5 }[digit?.[1] as '一'] ?? Number(digit?.[1] ?? 1))
    facts.proposedDeadline = { days, evidence: offered }
  }
  const explained = piece(/所以(?:遲|晚|沒|拖)|檔案.{0,6}(?:損毀|壞)|結果不一致|資料缺漏|沒(?:做|寫)完|忘記|來不及|長輩.{0,5}(?:過世|去世)|進行了更大規模的實驗/)
  if (explained && !/潮汐學問題|原因是什麼/.test(explained)) facts.reportReason = { quality: 'reasonable', evidence: explained }
  if (precedingInvalid && !facts.reportReason && !facts.apology && !facts.proposedDeadline && /研究|潮汐|模擬|證據|實驗/.test(player)) {
    facts.answersInvalidTask = { evidence: player }
    return { ...base, actions: [] }
  }
  const actions: Action[] = []
  if (facts.apology) actions.push({ id: 'B01', subtype: facts.apology.target, weight: 2, description: facts.apology.evidence })
  if (facts.reportReason) actions.push({ id: 'B02', subtype: 'reasonable', target: 'lateReport', relevant: true, weight: 2, description: facts.reportReason.evidence })
  if (facts.proposedDeadline) actions.push({ id: 'B04', subtype: facts.proposedDeadline.days <= maxDeadlineDays ? 'reasonable' : 'unreasonable',
    deadlineDays: facts.proposedDeadline.days, weight: 2, description: facts.proposedDeadline.evidence })
  if (question && !actions.some(action => action.id === 'B02')) actions.push({ id: 'B02', subtype: 'vague', weight: 1, relevant: true, target: 'other', description: question })
  for (const action of fallback) {
    if (action.id !== 'B03' && action.id !== 'B05') continue
    if (/同意您的提醒|值得認同|您也會認同|您大人有大量/.test(player) && action.id === 'B05') continue
    actions.push({ ...action, description: safe || player } as Action)
  }
  if (!actions.length && /您也會認同|很佩服/.test(player)) actions.push({ id: 'B03', subtype: 'natural', weight: 1, description: safe || player })
  const tangent = piece(/潮汐學問題|皮卡丘|拉麵|喝.{0,6}飲料|天氣|東北熊|研究方向/)
  if (tangent) {
    topic.level = actions.length ? 'minor' : /報告|回到/.test(prior) ? 'repeated' : 'major'
    topic.evidence = tangent
  }
  if (!actions.length) {
    const relevant = !tangent && /報告|知道了|怎麼|哪份|了解|遲交|態度/.test(player)
    actions.push(relevant ? { id: 'B02', subtype: 'vague', relevant: true, target: 'other', weight: 1, description: safe || player }
      : { id: 'B06', subtype: 'irrelevant', weight: 1, description: safe || player })
    if (!relevant && !tangent) Object.assign(topic, { level: 'major', evidence: safe || player })
  }
  return { ...base, actions }
}
