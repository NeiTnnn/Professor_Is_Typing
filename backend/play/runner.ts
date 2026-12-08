import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { hasCredential, sanitize } from '../llm/redact.ts'
import type { TaskRecord } from '../llm/pipeline.ts'
import type { SaveStore } from '../store.ts'
import type { TaskRunner } from './engine.ts'
import { playSchemas } from './tasks.ts'
import type { PlayOutput, PlayProvider, PlayTask } from './tasks.ts'

export const PLAY_DEPENDENCIES: Record<PlayTask, string[]> = {
  relationship: ['generate', 'extract', 'review'], scenario: ['relationship', 'extract'],
  analyze: ['scenario', 'prior_audit', 'prior_respond'], react: ['analyze', 'prior_audit'],
  respond: ['react', 'prior_audit'], audit: ['respond', 'prior_audit'],
  game_review: ['relationship', 'scenario', 'analyze', 'react', 'respond', 'audit', 'backend_ending'],
}

export function loadPlayPrompts(directory: string) {
  return Object.fromEntries((Object.keys(playSchemas) as PlayTask[]).map(task => {
    const [header, ...lines] = readFileSync(join(directory, task + '.md'), 'utf8').trim().split(/\r?\n/)
    const version = /^version: (\d+\.\d+\.\d+)$/.exec(header)?.[1]
    if (!version) throw new Error('Missing prompt version for ' + task)
    return [task, { version, text: lines.join('\n').trim() }]
  })) as Record<PlayTask, { version: string; text: string }>
}

export interface PlayOptions {
  provider: PlayProvider
  byTask?: Partial<Record<PlayTask, PlayProvider>>
  prompts: ReturnType<typeof loadPlayPrompts>
  timeout: number
  maxRetries: number
  maxCalls: number
  secrets: string[]
  paidBudget?: { calls: number; tokens: number }
  log(record: TaskRecord): void
}

export class PlayFailure extends Error {
  readonly code: string
  constructor(code: string) { super(code); this.code = code }
}

export function reservePaid(store: SaveStore, budget: PlayOptions['paidBudget'], maxOutput: number, request: unknown) {
  if (!budget) return undefined
  const reserved = Buffer.byteLength(JSON.stringify(request), 'utf8') + 2048 + maxOutput
  const charge = store.reservePaid(budget, reserved)
  if (charge === null) throw new PlayFailure('budget')
  return (total?: number) => { if (total !== undefined) store.settlePaid(charge, total) }
}

export function taskRunner(options: PlayOptions, store: SaveStore, gameId: string,
  requestId: string, turn: number | null, totalTasks: number, signal: AbortSignal): TaskRunner {
  let calls = 0
  let startedTasks = 0
  return {
    async run<K extends PlayTask>(task: K, input: unknown, verify?: (output: PlayOutput<K>) => boolean,
      variant?: z.ZodType<PlayOutput<K>>) {
      const earliestRemaining = totalTasks - ++startedTasks
      const provider = options.byTask?.[task] ?? options.provider
      const definition = options.prompts[task]
      const validator = variant ?? playSchemas[task]
      const schema = z.toJSONSchema(validator)
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted()
        if (calls + earliestRemaining >= options.maxCalls) throw new PlayFailure('budget')
        const cleanInput = sanitize(input, options.secrets)
        const settle = provider.kind === 'openai'
          ? reservePaid(store, options.paidBudget, provider.maxOutputTokens ?? 8192, { input: cleanInput, schema, prompt: definition.text })
          : undefined
        calls++
        const start = performance.now()
        const timeout = AbortSignal.timeout(options.timeout)
        const combined = AbortSignal.any([signal, timeout])
        let listener: (() => void) | undefined
        let validation: TaskRecord['validation'] = 'unavailable'
        let result: Awaited<ReturnType<PlayProvider['runPlay']>> | undefined
        try {
          const interrupt = new Promise<never>((_, reject) => {
            listener = () => reject(combined.reason)
            combined.addEventListener('abort', listener, { once: true })
          })
          result = await Promise.race([interrupt, provider.runPlay({
            task, prompt: definition.text, schema, signal: combined, input: cleanInput,
          })])
          if (result.failure) throw new PlayFailure(result.failure)
          validation = 'invalid_output'
          const data = typeof result.output === 'string' ? JSON.parse(result.output) : result.output
          const parsed = validator.safeParse(data)
          if (!parsed.success || hasCredential(data, options.secrets)
            || (verify && !verify(parsed.data as PlayOutput<K>))) throw new PlayFailure('invalid_output')
          validation = 'valid'
          return parsed.data as PlayOutput<K>
        } catch (failure) {
          if (signal.aborted) validation = 'cancelled'
          else if (timeout.aborted || (failure instanceof Error && failure.name === 'APIConnectionTimeoutError')) validation = 'timeout'
          else if (failure instanceof PlayFailure) validation = failure.code as TaskRecord['validation']
          if (validation === 'cancelled' || validation === 'refused' || validation === 'output_limit' || attempt >= options.maxRetries
            || calls + earliestRemaining >= options.maxCalls) throw new PlayFailure(validation)
        } finally {
          if (listener) combined.removeEventListener('abort', listener)
          settle?.(result?.usage?.total)
          const record: TaskRecord = {
            task_name: task, game_id: gameId, provider: provider.kind, model: result?.model ?? provider.model,
            prompt_version: definition.version, input: cleanInput, output: result?.output ?? null, validation,
            retry_count: attempt, duration_ms: Math.round(performance.now() - start), token_usage: result?.usage ?? null,
            timestamp: new Date().toISOString(), request_id: requestId, turn, depends_on: PLAY_DEPENDENCIES[task],
          }
          options.log(record)
        }
      }
    },
  }
}

