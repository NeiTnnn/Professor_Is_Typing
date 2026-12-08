import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { MockProvider } from './llm/mock.ts'
import { DEFAULT_OPENAI_MAX_OUTPUT_TOKENS, DEFAULT_OPENAI_MODEL, OpenAiProvider } from './llm/openai.ts'
import { loadPrompts } from './llm/prompts.ts'
import type { PipelineOptions, TaskRecord } from './llm/pipeline.ts'
import { stringifySafe } from './llm/redact.ts'
import { loadCatalog } from './play/catalog.ts'
import { MockPlayProvider } from './play/mock.ts'
import { loadPlayPrompts } from './play/runner.ts'
import { playSchemas } from './play/tasks.ts'
import type { PlayProvider, PlayTask } from './play/tasks.ts'

export function createTaskLogger(path: string, secrets: string[]) {
  mkdirSync(dirname(path), { recursive: true })
  return (record: TaskRecord) => {
    appendFileSync(path, stringifySafe(record, secrets) + '\n', 'utf8')
  }
}

export function runtimeConfig(root: string, env: NodeJS.ProcessEnv = process.env) {
  const parsed = z.object({
    LLM_PROVIDER: z.enum(['mock', 'openai']).default('mock'),
    OPENAI_MODEL: z.string().trim().min(1).default(DEFAULT_OPENAI_MODEL),
    OPENAI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(32768).default(DEFAULT_OPENAI_MAX_OUTPUT_TOKENS),
    LLM_TIMEOUT: z.coerce.number().int().min(1).max(120_000).default(60_000),
    LLM_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
    LLM_MAX_CALLS: z.coerce.number().int().min(3).max(12).default(6),
    LLM_PLAY_MAX_CALLS: z.coerce.number().int().min(4).max(12).default(6),
    LLM_PROJECT_MAX_PAID_CALLS: z.coerce.number().int().min(0).max(10000).default(150),
    LLM_PROJECT_MAX_PAID_TOKENS: z.coerce.number().int().min(0).max(100000000).default(1500000),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  }).safeParse(env)
  if (!parsed.success) {
    const fields = parsed.error.issues.map(issue => issue.path.join('.')).join(', ')
    throw new Error('Invalid environment settings: ' + fields)
  }
  const config = parsed.data
  const apiKey = env.OPENAI_API_KEY?.trim() ?? ''
  if (config.LLM_PROVIDER === 'openai' && !apiKey) throw new Error('OpenAI mode requires OPENAI_API_KEY.')
  const secrets = [apiKey].filter(Boolean)
  const openai = (model: string) => new OpenAiProvider(apiKey, model, config.LLM_TIMEOUT, config.OPENAI_MAX_OUTPUT_TOKENS)
  const paid = config.LLM_PROVIDER === 'openai' ? openai(config.OPENAI_MODEL) : undefined
  const byTask: Partial<Record<PlayTask, PlayProvider>> = {}
  if (paid) for (const task of Object.keys(playSchemas) as PlayTask[]) {
    const model = env['OPENAI_MODEL_' + task.toUpperCase()]?.trim()
    if (model && model !== paid.model) byTask[task] = openai(model)
  }
  const log = createTaskLogger(env.GAME_LOG_PATH || join(root, 'runs', 'llm-tasks.jsonl'), secrets)
  const pipeline: PipelineOptions = {
    provider: paid ?? new MockProvider(),
    prompts: loadPrompts(join(root, 'prompts')),
    timeout: config.LLM_TIMEOUT,
    maxRetries: config.LLM_MAX_RETRIES,
    maxCalls: config.LLM_MAX_CALLS,
    secrets,
    log,
    play: {
      provider: paid ?? new MockPlayProvider(), byTask, prompts: loadPlayPrompts(join(root, 'prompts', 'play')),
      timeout: config.LLM_TIMEOUT, maxRetries: config.LLM_MAX_RETRIES, maxCalls: config.LLM_PLAY_MAX_CALLS,
      secrets, log, paidBudget: { calls: config.LLM_PROJECT_MAX_PAID_CALLS, tokens: config.LLM_PROJECT_MAX_PAID_TOKENS },
    },
  }
  return { pipeline, port: config.PORT, savePath: env.GAME_DB_PATH || join(root, 'data', 'games.sqlite'),
    catalog: loadCatalog(join(root, 'data', 'professors')) }
}
