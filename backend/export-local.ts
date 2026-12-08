import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { makeExports } from './play/export.ts'
import { SaveStore } from './store.ts'

const parsed = z.uuid().safeParse(process.argv[2])
if (!parsed.success || process.argv.slice(3).some(argument => argument !== '--developer')) {
  console.error('Usage: npm.cmd run export -- <game UUID> [--developer]')
  process.exitCode = 1
} else {
  const developer = process.argv.includes('--developer')
  const store = new SaveStore(process.env.GAME_DB_PATH || join(process.cwd(), 'data', 'games.sqlite'))
  try {
    const game = store.get(parsed.data)
    if (!game?.play?.ending) {
      console.error('找不到已完成的遊戲。')
      process.exitCode = 1
    } else {
      const folder = join(process.cwd(), 'runs', 'exports', parsed.data, developer ? 'developer' : 'player')
      mkdirSync(folder, { recursive: true })
      const secrets = [process.env.OPENAI_API_KEY?.trim() ?? ''].filter(Boolean)
      for (const [filename, file] of Object.entries(makeExports(game, store, developer, secrets))) {
        writeFileSync(join(folder, filename), file, 'utf8')
      }
      console.log(folder)
    }
  } finally { store.close() }
}

