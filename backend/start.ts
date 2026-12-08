import express from 'express'
import { fileURLToPath } from 'node:url'
import { configureServer } from './server.ts'
import { prepareStartupKey, usesRealCore } from './startup-key.ts'

const root = new URL('../../../', import.meta.url)
try {
  console.log('教授正在輸入…')
  if (usesRealCore(process.env)) {
    console.log('LLM provider: OpenAI｜模型: ' + (process.env.OPENAI_MODEL?.trim() || 'gpt-5-nano'))
    console.log('Real API 呼叫可能產生費用，費用由所使用的 API Key 帳戶負擔。')
  }
  const source = await prepareStartupKey(process.env)
  if (source === 'mock') console.log('已明確選擇 Mock 模式。')
  else console.log(source === 'entered' ? '已取得本次程序使用的 API Key。' : '使用目前環境設定的 API Key。')
  const { app, run } = configureServer(root)
  app.use(express.static(fileURLToPath(new URL('dist/client/', root))))
  run()
} catch (error) {
  console.error(error instanceof Error ? error.message : '啟動失敗。')
  process.exitCode = 1
}
