import type { CoreFeedback } from '../../shared/core.ts'
import type { Level } from './config.ts'
import type { State } from './engine.ts'

// Display guidance only: this never participates in scoring or progression.
export function assistanceSuggested(turnCount: number, node: string, outcome: State['outcome']) {
  return !outcome && (turnCount >= 5 || turnCount >= 3 && (node === 'N0' || node === 'N1'))
}

const descriptions = [
  { up: ['徐教授似乎更加不滿了。', '徐教授明顯更生氣了。'], down: ['徐教授的怒氣似乎緩和了一些。', '徐教授明顯消氣了不少。'] },
  { up: ['徐教授似乎比較相信你的說法了。', '徐教授明顯更願意相信你了。'], down: ['徐教授對你的話有些懷疑。', '徐教授對你的說法明顯更不放心了。'] },
  { up: ['徐教授似乎更想追究這件事。', '徐教授明顯更不願意就此罷休。'], down: ['徐教授似乎沒那麼想追究了。', '徐教授明顯沒那麼想繼續追究了。'] },
] as const

export function turnFeedback(before: State, after: State, settings: Level['feedback']): CoreFeedback {
  const mood = before.stats.map((value, index) => ({ index, delta: after.stats[index] - value }))
    .filter(({ delta }) => Math.abs(delta) >= settings.minChange)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.index - b.index)
    .slice(0, settings.maxPerTurn)
    .map(({ index, delta }) => descriptions[index][delta > 0 ? 'up' : 'down'][Math.abs(delta) >= settings.strongChange ? 1 : 0])
  const events = []
  if (!before.meeting_resolved && after.meeting_resolved) events.push('會議衝突已化解。')
  if (after.report_resolved && after.acceptedDeadline && !before.acceptedDeadline) events.push('報告期限已確認。')
  return { mood, events }
}
