export type ChatTheme = 'light' | 'dark'
const key = 'professor-core-chat-theme'
export function savedChatTheme(): ChatTheme {
  try { return localStorage.getItem(key) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}
export function saveChatTheme(theme: ChatTheme) {
  try { localStorage.setItem(key, theme) } catch { /* Switching remains available in memory. */ }
}
