import type { WriteStream } from 'node:tty'

type MaskedInput = {
  isTTY?: boolean
  setRawMode(mode: boolean): unknown
  resume(): unknown
  pause(): unknown
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown
  off(event: 'data', listener: (chunk: Buffer | string) => void): unknown
}
type MaskedOutput = Pick<WriteStream, 'write'>

export function usesRealCore(env: NodeJS.ProcessEnv) {
  return env.CORE_MVP_REAL === '1' || (env.CORE_MVP_REAL !== '0' && env.LLM_PROVIDER !== 'mock')
}

export function readMaskedKey(input: MaskedInput, output: MaskedOutput): Promise<string | null> {
  if (!input.isTTY) return Promise.resolve(null)
  output.write('OpenAI API Key（輸入時不顯示；Ctrl+C 取消）：')
  return new Promise(resolve => {
    let value = ''
    const finish = (result: string | null) => {
      input.off('data', receive)
      input.setRawMode(false)
      input.pause()
      output.write('\n')
      resolve(result)
    }
    const receive = (chunk: Buffer | string) => {
      for (const char of String(chunk)) {
        if (char === '\u0003' || char === '\u001b') { finish(null); return }
        if (char === '\r' || char === '\n') { finish(value.trim()); return }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1)
        else if (char >= ' ' && char !== '\u007f') value += char
      }
    }
    input.setRawMode(true)
    input.resume()
    input.on('data', receive)
  })
}

export async function prepareStartupKey(env: NodeJS.ProcessEnv,
  input: MaskedInput = process.stdin, output: MaskedOutput = process.stdout) {
  if (!usesRealCore(env)) return 'mock' as const
  if (env.OPENAI_API_KEY?.trim()) return 'existing' as const
  if (!input.isTTY) throw new Error('Real 模式缺少 OPENAI_API_KEY；非互動式啟動請先設定環境變數。')
  while (true) {
    const key = await readMaskedKey(input, output)
    if (key === null) throw new Error('已取消啟動，未啟動遊戲伺服器。')
    if (key) {
      env.OPENAI_API_KEY = key
      return 'entered' as const
    }
    output.write('API Key 不可空白，請重新輸入。\n')
  }
}
