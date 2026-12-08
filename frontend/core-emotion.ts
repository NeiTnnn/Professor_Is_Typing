import type { CoreEmotion } from '../shared/core.ts'

const emotionColors: Record<CoreEmotion, string> = {
  calm: 'var(--game-success)', uneasy: 'var(--game-emotion-uneasy)', stern: 'var(--game-emotion-stern)',
  angry: 'var(--game-emotion-angry)', furious: 'var(--game-danger)',
}
export function emotionColor(mode: 'immersive' | 'intuitive' | 'assisted', emotion?: CoreEmotion, terminal = false) {
  return mode === 'immersive' || terminal || !emotion ? 'var(--chat-border)' : emotionColors[emotion]
}
