import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ProviderResult } from '../llm/provider.ts'

export const capMicros = 800_000
export const ledgerFile = 'core-mvp-budget.sqlite'
export const maxInputBytes = 96_000
export const framingAllowance = 4096
const source = 'https://developers.openai.com/api/docs/pricing'
const verified = '2026-12-06'

// Prices in USD per million tokens, which also equals microdollars per token.
export type Pricing = { input: number; output: number; cached: number; cacheWrite?: number; source: string; verified: string }
export function priceFor(model: string): Pricing | undefined {
  if (/^gpt-5-nano(?:-2025-08-07)?$/.test(model)) return { input: 0.05, output: 0.40, cached: 0.005, source, verified }
  if (model === 'gpt-6-luna') return { input: 0.10, output: 0.50, cached: 0.01, cacheWrite: 0.125, source, verified }
}

const meteredInput = (price: Pricing) => Math.max(price.input, price.cacheWrite ?? 0)

export type Call = {
  id: string; game: string; scenario: string; task: string; requestId: string; attempt: number; model: string
  inputLimit: number; outputLimit: number
}
type Usage = NonNullable<ProviderResult['usage']>
export type BudgetEntry = Call & {
  timestamp: string; provider: 'openai'; pricing: Pricing; status: string; durationMs?: number
  reservedMicros: number; estimatedMicros: number; uncertainMicros: number
  usage?: Usage; resolvedModel?: string; error?: string
}
export class BudgetError extends Error {}
export type BudgetScope = { scenarioPrefix: string; limit: number }

export function initializeLedger(path: string) {
  if (existsSync(path) || existsSync(path + '.id')) throw new BudgetError('Ledger already initialized or incomplete')
  mkdirSync(dirname(path), { recursive: true })
  const id = randomUUID()
  // The identity survives removal of the database and prevents ordinary reinitialization.
  writeFileSync(path + '.id', id, { flag: 'wx' })
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE meta (identity TEXT NOT NULL, halted INTEGER NOT NULL) STRICT;
      CREATE TABLE calls (id TEXT PRIMARY KEY, exposure INTEGER NOT NULL CHECK(exposure >= 0), entry TEXT NOT NULL CHECK(json_valid(entry))) STRICT;
    `)
    db.prepare('INSERT INTO meta VALUES (?, 0)').run(id)
  } finally { db.close() }
}

export class Budget {
  private readonly db: DatabaseSync
  private readonly id: string
  private readonly path: string
  private readonly price: (model: string) => Pricing | undefined
  private readonly limit: number
  private readonly scope?: BudgetScope

  constructor(path: string, price: (model: string) => Pricing | undefined = priceFor, limit = capMicros, scope?: BudgetScope) {
    this.path = path
    this.price = price
    this.limit = limit
    this.scope = scope
    if (!existsSync(path) || !existsSync(path + '.id')) throw new BudgetError('Budget ledger missing')
    this.id = readFileSync(path + '.id', 'utf8')
    this.db = new DatabaseSync(path, { timeout: 3000 })
    try {
      this.db.exec('PRAGMA synchronous = FULL')
      if (this.db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw new BudgetError('Budget ledger is corrupt')
      this.meta()
      const inconsistent = this.db.prepare(`SELECT 1 FROM calls WHERE
        json_extract(entry, '$.id') IS NOT id OR exposure IS NOT
          (json_extract(entry, '$.estimatedMicros') + json_extract(entry, '$.uncertainMicros')) LIMIT 1`).get()
      if (inconsistent) throw new BudgetError('Budget ledger is inconsistent')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private meta() {
    const meta = this.db.prepare('SELECT identity, halted FROM meta').get()
    if (!meta || meta.identity !== this.id) throw new BudgetError('Budget ledger identity mismatch')
    return meta
  }

  private transaction<T>(work: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  reserve(call: Call): BudgetEntry {
    if (!existsSync(this.path) || readFileSync(this.path + '.id', 'utf8') !== this.id) throw new BudgetError('Ledger missing or replaced')
    const pricing = this.price(call.model)
    if (!pricing || !Number.isFinite(pricing.input) || !Number.isFinite(pricing.output)
      || pricing.input <= 0 || pricing.output <= 0) throw new BudgetError('Unverified model pricing')
    const proposed = Math.ceil(call.inputLimit * meteredInput(pricing) + call.outputLimit * pricing.output)
    const entry = this.transaction(() => {
      const meta = this.meta()
      const exposure = Number(this.db.prepare('SELECT coalesce(sum(exposure), 0) AS total FROM calls').get()?.total)
      let exceedsScope = false
      if (this.scope) {
        const { scenarioPrefix, limit } = this.scope
        const scoped = Number(this.db.prepare(`SELECT coalesce(sum(exposure), 0) AS total FROM calls
          WHERE substr(json_extract(entry, '$.scenario'), 1, ?) = ?`).get(scenarioPrefix.length, scenarioPrefix)?.total)
        exceedsScope = !call.scenario.startsWith(scenarioPrefix) || scoped + proposed > limit
      }
      const status = meta.halted ? 'blocked_halted' : proposed + exposure > this.limit || exceedsScope ? 'blocked_cap' : 'reserved'
      const reservedMicros = status === 'reserved' ? proposed : 0
      const record: BudgetEntry = {
        ...call, timestamp: new Date().toISOString(), provider: 'openai', pricing, status,
        reservedMicros, estimatedMicros: 0, uncertainMicros: reservedMicros,
      }
      this.db.prepare('INSERT INTO calls VALUES (?, ?, ?)').run(call.id, reservedMicros, JSON.stringify(record))
      return record
    })
    if (entry.status !== 'reserved') throw new BudgetError(entry.status)
    return entry
  }

  settle(entry: BudgetEntry, result: ProviderResult | undefined, durationMs: number, error?: string): BudgetEntry {
    return this.transaction(() => {
      const usage = result?.usage
      const price = this.price(result?.model ?? entry.model)
      const samePrice = price && meteredInput(price) === meteredInput(entry.pricing) && price.output === entry.pricing.output
      const valid = usage && [usage.input, usage.output].every(n => Number.isSafeInteger(n) && n >= 0)
      const estimate = valid && price ? Math.ceil(usage.input * meteredInput(price) + usage.output * price.output) : 0
      const status = !samePrice || (valid && (estimate > entry.reservedMicros
        || usage.input > entry.inputLimit || usage.output > entry.outputLimit)) ? 'bound_violation'
        : !valid ? 'uncertain' : result?.failure ? 'provider_' + result.failure : 'settled'
      if (status === 'bound_violation') this.db.exec('UPDATE meta SET halted = 1')
      const estimatedMicros = valid && price ? estimate : 0
      const uncertainMicros = status === 'uncertain' || status === 'bound_violation'
        ? Math.max(0, entry.reservedMicros - estimatedMicros) : 0
      const record = { ...entry, durationMs, status, resolvedModel: result?.model, usage, estimatedMicros, uncertainMicros, error }
      const updated = this.db.prepare(`UPDATE calls SET exposure = ?, entry = ?
        WHERE id = ? AND json_extract(entry, '$.status') = 'reserved'`)
        .run(estimatedMicros + uncertainMicros, JSON.stringify(record), entry.id)
      if (updated.changes !== 1) throw new BudgetError('Reservation already reconciled')
      return record
    })
  }

  entries() {
    return this.db.prepare('SELECT entry FROM calls ORDER BY rowid').all()
      .map(row => JSON.parse(String(row.entry)) as BudgetEntry)
  }

  close() { this.db.close() }
}
