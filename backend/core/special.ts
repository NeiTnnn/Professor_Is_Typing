import type { SpecialState } from './progression-state.ts'
import type { SemanticClassification } from './semantics.ts'
import type { ScoredTurn } from './engine.ts'

// Server-side story. Full details are available only to the unlocked special ending and review.
export const secretStory = '幾個禮拜前的某個晚上，你偶然看見徐教授與一名女性有說有笑，一同進入住處。你知道她不是師母。經過一段時間的觀察，你發現兩人有不正當的感情關係。徐教授一直不知道你掌握這件事。'

const relationship = /外遇|婚外情|出軌|劈腿|不正當.{0,6}(?:關係|感情)|婚外.{0,4}關係|偷情|偷吃|背著師母.{0,14}(?:交往|在一起|約會)/
const woman = /女[人子生士性伴孩同]|另一名.{0,3}女|一個女|那個女|她|不是師母/
const suspiciousPlace = /飯店|旅館|賓館|汽車旅館|摩鐵|情趣旅館|開房|開房間|旅社|酒店|夜店|酒吧|紅燈區|成人會館|聲色場所/
export const mentionsSuspiciousPlaceOrWoman = (text: string) => suspiciousPlace.test(text) || woman.test(text)
const residence = /進[入了]?[^。！？!?]{0,9}(?:租屋處|住處|住所|住宅|公寓|房[子屋間]|屋|家)|回到?[^。！？!?]{0,5}(?:家|住處|租屋處|住所)|(?:走|步)[進入][^。！？!?]{0,7}(?:門|屋|房|住處|住宅)|(?:進了|走進).{0,8}住的地方/
const joint = /一起|一同|一道|雙雙|兩(?:個)?人|你們|帶.{0,4}(?:她|女)|跟.{0,10}(?:女|她)|和.{0,10}(?:女|她)/
const deniesEntry = /(?:並未|沒有|沒|從未|根本沒)(?:真的|曾經|一起|一同|兩個人|跟她|和她){0,3}(?:走進|進入|進去|進門|進屋|回家|回去)|(?:不曾|沒打算|不要).{0,5}(?:一起|一同)?(?:進門|進屋|進去|回家)/
const clauses = (text: string) => text.split(/[。！？!?；;\n]/).map(clause => clause.trim())

export function jointResidenceExcerpt(text: string, earlier = '') {
  const residenceAlreadyNamed = /租屋處|住處|住所|住宅|公寓|房[子屋]|那間屋/.test(earlier)
  return clauses(text).find(clause => clause.length <= 180 && joint.test(clause) && !deniesEntry.test(clause)
    && (residence.test(clause) || (residenceAlreadyNamed && /進去了|進了門|走進去|進了那(?:間|棟)|也進去/.test(clause))))
}

export const concernsSecret = (text: string) => relationship.test(text) || (woman.test(text) && joint.test(text)
  && (residence.test(text) || /師母.{0,8}(?:知道|知情)|不是師母/.test(text)))

const nearby = /旁邊|身邊|身旁|旁有|跟(?:在)?.{0,5}(?:旁邊|身邊)/
const insinuation = /(?:知道|發現).{0,8}(?:你的|教授的|老師的|您(?:的|有))?.{0,5}秘密|(?:看到|看見|瞧見|目睹).{0,6}(?:什麼|甚麼|一些|不該看).{0,5}(?:東西|事|了)|(?:那天|上次|那晚|有一晚|那個晚上).{0,14}(?:你|您|教授).{0,10}(?:跟誰|和誰|帶了誰)|(?:我|師母).{0,8}(?:那晚|那天|私下).{0,10}(?:看到了|知道|知情)/
const secretHint = (text: string) => concernsSecret(text) || woman.test(text)
  && (nearby.test(text) || joint.test(text) || /不是師母/.test(text)) || insinuation.test(text)
  || Boolean(/你們|教授|老師/.test(text) && jointResidenceExcerpt(text))
  || suspiciousPlace.test(text)

export function probeExcerpt(text: string) {
  if (text.length <= 180 && secretHint(text)) return text
  return text.split(/[。！？!?；;\n]/).find(line => line.trim().length <= 180 && secretHint(line))?.trim()
}

export function directResidenceExcerpt(text: string) {
  for (const clause of clauses(text)) {
    if (woman.test(clause) && suspiciousPlace.test(clause)) return clause
    if (!/你|您|教授|老師/.test(clause) || !woman.test(clause)) continue
    const entry = jointResidenceExcerpt(clause)
    if (entry) return entry
  }
}

export type SpecialDialoguePhase = 'S01' | 'S02' | 'S_EXIT'
export function specialDialoguePhase(directive: ScoredTurn['directive']): SpecialDialoguePhase | undefined {
  if (directive.special === 'probe') return 'S01'
  if (directive.special === 'success') return 'S02'
  if (directive.special === 'failed') return 'S_EXIT'
}

export function specialStudentCue(text: string) {
  return text.split(/[，,。！？!?；;\n]/)
    .map(line => line.trim()).find(line => line.length <= 180 && secretHint(line))
}

export function specialDecision(special: SemanticClassification['specialEvent'], status: SpecialState, current: string,
  verifying: boolean) {
  if (verifying) {
    const twoClues = (woman.test(current) || woman.test(status.triggerText ?? ''))
      && (suspiciousPlace.test(current) || suspiciousPlace.test(status.triggerText ?? ''))
      && (woman.test(current) || suspiciousPlace.test(current))
    return special?.phase === 'verification' && (jointResidenceExcerpt(current, status.triggerText) || twoClues)
      ? 'success' : 'failed'
  }
  if (status.status === 'untriggered' && special?.phase === 'verification' && directResidenceExcerpt(current)) return 'success'
  if (!special || !secretHint(special.evidence)) return undefined
  if (status.status === 'locked') return 'locked_retry'
  return status.status === 'untriggered' && special.phase === 'trigger' ? 'probe' : undefined
}
