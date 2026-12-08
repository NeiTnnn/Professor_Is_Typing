import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CHARACTER_SCHEMA_VERSION, coreProfileDefaults, emptyProfile, initialAttributes } from '../shared/character.ts'
import type { SaveSummary } from '../shared/api.ts'
import { GENERATOR_VERSION } from './generator.ts'
import type { CharacterState } from './state.ts'
import type { TaskRecord } from './llm/pipeline.ts'
import { stringifySafe } from './llm/redact.ts'
import { upgradePlay } from './play/state.ts'
import { CoreStore } from './core/store.ts'

function decode(value: unknown): CharacterState {
  const state = JSON.parse(String(value)) as CharacterState
  if (state.schema_version !== CHARACTER_SCHEMA_VERSION) throw new Error('Unsupported character schema')
  if (state.play) state.play = upgradePlay(state.play)
  return state
}

export class SaveStore {
  private readonly db: DatabaseSync
  readonly core: CoreStore

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path, { timeout: 3000 })
    this.core = new CoreStore(this.db)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL,
        status TEXT NOT NULL, updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS games_updated ON games(updated_at DESC, id);
      CREATE TABLE IF NOT EXISTS llm_tasks (
        seq INTEGER PRIMARY KEY, game_id TEXT NOT NULL, record TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS llm_tasks_game ON llm_tasks(game_id, seq);
      CREATE TABLE IF NOT EXISTS paid_requests (
        seq INTEGER PRIMARY KEY, tokens INTEGER NOT NULL
      ) STRICT;
    `)
  }

  create(id: string, entry?: CharacterState['entry']): CharacterState | undefined {
    const now = new Date().toISOString()
    const game: CharacterState = {
      game_id: id, schema_version: CHARACTER_SCHEMA_VERSION,
      ...(entry && { entry }),
      random_seed: randomUUID(), generator_version: GENERATOR_VERSION,
      player_profile: entry === 'core' ? { ...emptyProfile, ...coreProfileDefaults, nickname: '' } : { ...emptyProfile },
      main_attributes: { ...initialAttributes },
      hidden_attributes: null, background_story: null, background_facts: null,
      background_provider: null, generation_status: 'draft', generation_stage: null,
      generation_error: null, last_generation_request: null,
      step: 'profile', revision: 0, created_at: now, updated_at: now,
    }
    this.db.prepare(`
      INSERT INTO games (id, state, revision, status, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `).run(id, JSON.stringify(game), game.revision, game.generation_status, now)
    return this.get(id)
  }

  get(id: string): CharacterState | undefined {
    const row = this.db.prepare("SELECT state FROM games WHERE id = ? AND status <> 'deleted'").get(id)
    return row ? decode(row.state) : undefined
  }

  list(): SaveSummary[] {
    return this.db.prepare("SELECT state FROM games WHERE status <> 'deleted' ORDER BY updated_at DESC, id").all().map(row => {
      const game = decode(row.state)
      return {
        game_id: game.game_id, name: game.player_profile.name, step: game.step,
        ...(game.entry && { entry: game.entry }),
        generation_status: game.generation_status, updated_at: game.updated_at,
      }
    })
  }

  remove(id: string) {
    // Keep the ID so a delayed repeat of the original create request cannot restore a deleted save.
    this.db.prepare(`
      UPDATE games SET state = '', revision = revision + 1, status = 'deleted', updated_at = ?
      WHERE id = ? AND status <> 'deleted'
    `).run(new Date().toISOString(), id)
  }

  update(game: CharacterState, changes: Partial<CharacterState>): CharacterState | undefined {
    const next = { ...game, ...changes, revision: game.revision + 1, updated_at: new Date().toISOString() }
    const result = this.db.prepare(`
      UPDATE games SET state = ?, revision = ?, status = ?, updated_at = ?
      WHERE id = ? AND revision = ?
    `).run(JSON.stringify(next), next.revision, next.generation_status, next.updated_at, game.game_id, game.revision)
    return result.changes === 1 ? next : undefined
  }

  recoverInterrupted() {
    for (const row of this.db.prepare("SELECT state FROM games WHERE status = 'generating'").all()) {
      this.update(decode(row.state), {
        generation_status: 'failed', generation_stage: null, generation_error: 'interrupted',
      })
    }
    for (const row of this.db.prepare("SELECT state FROM games WHERE status = 'approved' AND json_extract(state, '$.play.job.status') = 'running'").all()) {
      const game = decode(row.state)
      const play = game.play!
      this.update(game, { play: { ...play, job: { ...play.job!, status: 'failed', error: 'interrupted' } } })
    }
  }

  logTask(record: TaskRecord, secrets: string[]) {
    this.db.prepare('INSERT INTO llm_tasks (game_id, record) VALUES (?, ?)').run(record.game_id, stringifySafe(record, secrets))
  }

  tasks(gameId?: string): TaskRecord[] {
    const rows = gameId ? this.db.prepare('SELECT record FROM llm_tasks WHERE game_id = ? ORDER BY seq').all(gameId)
      : this.db.prepare('SELECT record FROM llm_tasks ORDER BY seq').all()
    return rows.map(row => JSON.parse(String(row.record)) as TaskRecord)
  }

  paidUsage() {
    const row = this.db.prepare('SELECT count(*) AS calls, coalesce(sum(tokens), 0) AS tokens FROM paid_requests').get()!
    return { calls: Number(row.calls), tokens: Number(row.tokens) }
  }

  reservePaid(budget: { calls: number; tokens: number }, tokens: number) {
    const result = this.db.prepare(`
      INSERT INTO paid_requests (tokens)
      SELECT ? WHERE (SELECT count(*) FROM paid_requests) < ?
      AND (SELECT coalesce(sum(tokens), 0) FROM paid_requests) + ? <= ?
    `).run(tokens, budget.calls, tokens, budget.tokens)
    return result.changes ? result.lastInsertRowid : null
  }

  settlePaid(id: number | bigint, tokens: number) {
    if (Number.isSafeInteger(tokens) && tokens >= 0) this.db.prepare('UPDATE paid_requests SET tokens = ? WHERE seq = ?').run(tokens, id)
  }

  close() { this.db.close() }
}
