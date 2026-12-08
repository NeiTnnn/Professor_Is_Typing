import { join } from 'node:path'
import { OpenAiProvider } from '../llm/openai.ts'
import { MockProvider } from '../llm/mock.ts'
import { redactText } from '../llm/redact.ts'
import { Budget, ledgerFile, priceFor } from './budget.ts'
import type { BudgetScope } from './budget.ts'
import { backgroundGenerationOutputLimit, backgroundPrompts, guardedBackgroundProvider } from './background.ts'
import { loadLevel } from './config.ts'
import { CoreModel } from './model.ts'
import type { CoreStore } from './store.ts'

export function coreRuntime(root: string, store: CoreStore, env: NodeJS.ProcessEnv = process.env, budgetLimit?: number, scope?: BudgetScope) {
  const key = env.OPENAI_API_KEY?.trim() ?? ''
  const secrets = key ? [key] : []
  const modelName = env.OPENAI_MODEL?.trim() || 'gpt-5-nano'
  const selection = env.CORE_MVP_REAL
  const mock = selection === '0' || (selection === undefined && env.LLM_PROVIDER === 'mock')
  const level = loadLevel(root)
  const configuredTimeout = Number(env.LLM_TIMEOUT ?? 25_000)
  const timeout = Math.min(Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 25_000, 40_000)
  let budget: Budget | undefined
  let openai: OpenAiProvider | undefined
  let real: ConstructorParameters<typeof CoreModel>[4]
  if (!mock) {
    const unavailable = (error: string) => ({ model: redactText(modelName, secrets), error })
    if (selection !== undefined && selection !== '1') real = unavailable('invalid_mode')
    else if (!key) real = unavailable('missing_api_key')
    else if (!priceFor(modelName)) real = unavailable('unverified_pricing')
    else if (env.OPENAI_BASE_URL && env.OPENAI_BASE_URL.replace(/\/$/, '') !== 'https://api.openai.com/v1') {
      real = unavailable('unverified_endpoint')
    } else {
      try {
        budget = new Budget(join(root, 'runs', ledgerFile), priceFor, budgetLimit, scope)
      } catch {
        real = unavailable('budget_ledger')
      }
      if (budget) {
        openai = new OpenAiProvider(key, modelName, timeout, backgroundGenerationOutputLimit)
        real = { provider: openai, budget }
      }
    }
  }
  const model = new CoreModel(root, store, secrets, timeout, real)
  const provider = openai && budget
    ? guardedBackgroundProvider(openai, budget, scope ? scope.scenarioPrefix + 'background' : 'character-background')
    : new MockProvider()
  const characterBackground = { provider, prompts: backgroundPrompts(root), error: model.configurationError }
  return { level, model, characterBackground, debug: env.CORE_MVP_DEBUG === '1', secrets, close: () => budget?.close() }
}
