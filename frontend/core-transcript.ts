import type { CoreView } from '../shared/core.ts'

export function coreTranscript(game: Pick<CoreView, 'professor' | 'messages'>): string {
  const lines = game.messages.map(message =>
    `${message.role === 'player' ? '你' : game.professor}：${message.text}`)
  return `教授正在輸入… 對話紀錄\r\n\r\n${lines.join('\r\n\r\n')}\r\n`
}
