import type { CoreView } from '../shared/core.ts'

export type FeedbackMode = 'immersive' | 'intuitive' | 'assisted'
const modeKey = (gameId: string) => 'professor-core-feedback-mode:' + gameId
const dismissedKey = 'professor-core-assistance-tip-dismissed'

export function savedFeedbackMode(gameId: string): FeedbackMode {
  try {
    const saved = localStorage.getItem(modeKey(gameId))
    return saved === 'intuitive' || saved === 'assisted' ? saved : 'immersive'
  } catch { return 'immersive' }
}
export function saveFeedbackMode(gameId: string, mode: FeedbackMode) {
  try { localStorage.setItem(modeKey(gameId), mode) } catch { /* Local UI remains usable. */ }
}
export function assistanceTipDismissed() {
  try { return localStorage.getItem(dismissedKey) === '1' } catch { return false }
}
export function dismissAssistanceTip() {
  try { localStorage.setItem(dismissedKey, '1') } catch { /* Dismissal still lasts for the mounted chat. */ }
}
export function showAssistanceTip(game: CoreView | undefined, mode: FeedbackMode, dismissed: boolean) {
  return Boolean(game?.assistanceSuggested && !game.outcome && !game.readOnly && mode === 'immersive' && !dismissed)
}
