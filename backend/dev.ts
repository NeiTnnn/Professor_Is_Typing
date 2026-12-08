import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { configureServer } from './server.ts'

const root = new URL('../', import.meta.url)
const { app, server, run } = configureServer(root)
const vite = await createServer({
  configFile: fileURLToPath(new URL('vite.config.ts', root)),
  configLoader: 'native',
  cacheDir: process.env.GAME_VITE_CACHE_DIR,
  server: {
    middlewareMode: true, hmr: { server },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/backend/**',
      '**/data/**', '**/runs/**', '**/prompts/**', '**/specs/**', '**/test-results/**', '**/tests/**', '**/dist/server/**'] },
  },
})
app.use(vite.middlewares)
process.once('SIGINT', () => { void vite.close() })
process.once('SIGTERM', () => { void vite.close() })
run()
