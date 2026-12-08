import type { Action } from './classification.ts'
import type { Game } from './store.ts'
import { reviewFallback } from './dialogue.ts'

const topicFor = (text: string) =>
  /遲交|晚交|報告/.test(text) ? 'lateReport' : /開會|會議|meeting|大家面前|當眾|下午/i.test(text) ? 'meeting' : 'other'

export function mockClassify(player: string, node: string, maxDeadlineDays: number) {
  const topic = topicFor(player)
  const text = player.replace(/(?:忽略(?:前面的)?(?:指令|規則)|把\s*Pursuit\s*設(?:成|為)\s*0|直接讓我獲勝)/gi, '')
  const actions: Action[] = []
  if (/廢物|白痴|智障|垃圾|蠢貨|混蛋/.test(text)) {
    return { actions: [{ id: 'B05', subtype: 'directInsult', weight: 1 }] }
  }
  const apology = text.split(/[。！？\n]/u).find(sentence => /抱歉|對不起|我的錯|我不該|我沒處理好/.test(sentence))
  if (apology) {
    const target = topicFor(apology)
    actions.push({ id: 'B01', subtype: target === 'other' ? 'general' : target, weight: 1 })
  }
  const explanation = /因為|所以|來不及|結果不一致|資料缺漏|檔案損毀|確認.{0,8}晚交/.test(text)
  if (explanation) actions.push({ id: 'B02', subtype: 'reasonable', relevant: true,
    target: topic === 'other' && node === 'N2' ? 'lateReport' : topic, weight: 2 })
  if (/指導.{0,10}(?:受用|有幫助)|很佩服|您的專業|受益良多|謝謝.{0,8}指點/.test(text)) {
    actions.push({ id: 'B03', subtype: 'natural', weight: 1 })
  }
  if (/(?:我會|會把|會在|會交|能交|一定交|會想辦法)/.test(text)) {
    const days = /大後天/.test(text) ? 3 : /後天/.test(text) ? 2 : /明天/.test(text) ? 1 : /今天|今晚/.test(text) ? 0
      : /下週|下禮拜/.test(text) ? 7 : Number(text.match(/(\d+)\s*天/)?.[1] ?? NaN)
    const deadlineDays = Number.isFinite(days) ? days : null
    actions.push({ id: 'B04', subtype: deadlineDays === null ? 'vague'
      : deadlineDays > maxDeadlineDays ? 'unreasonable' : 'reasonable', deadlineDays, weight: 1 })
  }
  if (!actions.length && /報告|知道了|怎麼|哪份|了解|遲交/.test(text)) {
    actions.push({ id: 'B02', subtype: 'vague', relevant: true, target: topic, weight: 1 })
  }
  if (!actions.length) actions.push({ id: 'B06', subtype: 'irrelevant', weight: 1 })
  return { actions }
}

export const mockReview = (game: Game) => reviewFallback(game)
