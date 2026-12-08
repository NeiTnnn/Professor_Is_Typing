import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import { runtimeConfig } from './config.ts'
import { SaveStore } from './store.ts'
import { coreRuntime } from './core/runtime.ts'

export function configureServer(rootUrl: URL) {
  const root = fileURLToPath(rootUrl)
  const config = runtimeConfig(root, { ...process.env, LLM_PROVIDER: 'mock' })
  const store = new SaveStore(config.savePath)
  const core = coreRuntime(root, store.core)
  const { app, drain } = createApp(store, config.pipeline, config.catalog, { ...core, requireCharacter: true })
  const server = createServer(app)
  let closing: Promise<void> | undefined
  const close = () => closing ??= new Promise<void>(resolve => server.close(() => resolve()))
    .then(drain).then(() => {
      core.close()
      store.close()
    })
  return {
    app, server, close,
    run() {
      server.listen(config.port, '127.0.0.1', () => {
        store.recoverInterrupted()
        console.log(`教授正在輸入… http://127.0.0.1:${config.port} (Core MVP ${core.model.kind})`)
      })
      const stop = () => { void close() }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
    },
  }
}
