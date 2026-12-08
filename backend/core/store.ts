import type { DatabaseSync } from 'node:sqlite'
import type { CoreReview, CoreView } from '../../shared/core.ts'
import type { MainAttributes, PlayerProfile } from '../../shared/character.ts'
import type { BackgroundFacts } from '../llm/schemas.ts'
import type { BudgetEntry } from './budget.ts'
import type { State, ScoredTurn } from './engine.ts'
import type { ReplyContext, specialReplyInput } from './reply-context.ts'
import type { ReplyAudit, ReplySelection } from './dialogue-repair.ts'
import type { SpecialDialoguePhase } from './special.ts'

export type Turn = {
  id: string
  text: string
  pre: State
  score: ScoredTurn
  professor: string[]
  replySource: ReplySelection['source']
  replyAudit?: ReplyAudit
  replyError?: string
  replyErrorCode?: string
  hintCounted?: boolean
  dialoguePhase?: SpecialDialoguePhase
  replyContext?: Pick<ReplyContext, 'currentPlayerMessage' | 'historyRange' | 'memory' | 'narrative'>
    & { special?: ReturnType<typeof specialReplyInput> }
}
export type GameCharacter = {
  id: string
  profile: PlayerProfile
  attributes: MainAttributes
  backgroundStory: string
  backgroundFacts: BackgroundFacts
  backgroundProvider: CoreView['provider']
}
export type Game = {
  id: string
  scenario: string
  provider: CoreView['provider']
  version: string
  levelId: string
  character?: GameCharacter
  initial: State
  state: State
  turns: Turn[]
  review: CoreReview | null
  reviewStatus: CoreView['reviewStatus']
  reviewAttempts: number
  reviewError?: string
}
export type TaskLog = {
  id: string
  requestId: string
  task: 'core_a' | 'core_b' | 'core_c'
  attempt: number
  model: string
  promptVersion: string
  timestamp: string
  latencyMs: number
  raw?: unknown
  input?: unknown
  validated?: unknown
  usage?: BudgetEntry['usage']
  budget?: BudgetEntry
  error?: string
  validationIssue?: string
  providerParam?: string
  providerCode?: string
}

export class CoreStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(`
      CREATE TABLE IF NOT EXISTS core_games (id TEXT PRIMARY KEY, game TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS core_jobs (game_id TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS core_tasks (seq INTEGER PRIMARY KEY, game_id TEXT NOT NULL, entry TEXT NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS core_tasks_game ON core_tasks(game_id, seq);
    `)
  }

  get(id: string): Game | undefined {
    const row = this.db.prepare('SELECT game FROM core_games WHERE id = ?').get(id)
    return row ? JSON.parse(String(row.game)) as Game : undefined
  }

  latestForCharacter(characterId: string, provider: Game['provider']): Game | undefined {
    const row = this.db.prepare(`SELECT game FROM core_games
      WHERE json_extract(game, '$.character.id') = ? AND json_extract(game, '$.provider') = ?
      ORDER BY rowid DESC LIMIT 1`).get(characterId, provider)
    return row ? JSON.parse(String(row.game)) as Game : undefined
  }

  create(game: Game) {
    this.db.prepare('INSERT INTO core_games VALUES (?, ?) ON CONFLICT(id) DO NOTHING').run(game.id, JSON.stringify(game))
    return this.get(game.id)!
  }

  claim(id: string, token: string) {
    const now = Date.now()
    return this.db.prepare(`INSERT INTO core_jobs VALUES (?, ?, ?) ON CONFLICT(game_id) DO UPDATE
      SET token = excluded.token, expires = excluded.expires WHERE core_jobs.expires <= ?`)
      .run(id, token, now + 150_000, now).changes === 1
  }

  save(game: Game, token: string) {
    const updated = this.db.prepare(`UPDATE core_games SET game = ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM core_jobs WHERE game_id = ? AND token = ?)`)
      .run(JSON.stringify(game), game.id, game.id, token)
    if (updated.changes !== 1) throw new Error('Game lease lost')
  }

  busy(id: string) {
    return Boolean(this.db.prepare('SELECT 1 FROM core_jobs WHERE game_id = ? AND expires > ?').get(id, Date.now()))
  }

  release(id: string, token: string) {
    this.db.prepare('DELETE FROM core_jobs WHERE game_id = ? AND token = ?').run(id, token)
  }

  log(id: string, entry: TaskLog) {
    this.db.prepare('INSERT INTO core_tasks (game_id, entry) VALUES (?, ?)').run(id, JSON.stringify(entry))
  }

  tasks(id: string): TaskLog[] {
    return this.db.prepare('SELECT entry FROM core_tasks WHERE game_id = ? ORDER BY seq').all(id)
      .map(row => JSON.parse(String(row.entry)) as TaskLog)
  }
}
