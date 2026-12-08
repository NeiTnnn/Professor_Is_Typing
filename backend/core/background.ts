import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { GenerationFailure } from '../llm/pipeline.ts'
import type { PipelineOptions } from '../llm/pipeline.ts'
import { loadPrompts } from '../llm/prompts.ts'
import type { LlmProvider, ProviderResult } from '../llm/provider.ts'
import { BudgetError, framingAllowance, maxInputBytes } from './budget.ts'
import type { Budget } from './budget.ts'

export type CharacterBackground = Pick<PipelineOptions, 'provider' | 'prompts'> & { error?: string }
export const backgroundGenerationOutputLimit = 6144
const backgroundOtherOutputLimit = 3072

export function backgroundPrompts(root: string) {
  const directory = join(root, 'prompts')
  return { ...loadPrompts(directory), ...loadPrompts(join(directory, 'character')) }
}

export function guardedBackgroundProvider(provider: LlmProvider, budget: Budget, scenario: string): LlmProvider {
  const maximum = provider.maxOutputTokens
  if (!maximum) throw new Error('Missing background output bound')
  let stopped = false
  return {
    kind: 'openai', model: provider.model, maxOutputTokens: maximum,
    async run(request) {
      request.signal.throwIfAborted()
      if (stopped || !request.tracking) throw new GenerationFailure('unavailable')
      const limit = Math.min(maximum, request.input.task === 'generate'
        ? backgroundGenerationOutputLimit : backgroundOtherOutputLimit)
      const bytes = Buffer.byteLength(JSON.stringify({ instructions: request.prompt, input: JSON.stringify(request.input),
        schema: request.schema }))
      if (bytes > maxInputBytes) throw new GenerationFailure('invalid_output')
      const { gameId, requestId, attempt } = request.tracking
      const started = performance.now()
      let reservation
      try {
        reservation = budget.reserve({ id: randomUUID(), game: gameId, scenario, task: 'background_' + request.input.task,
          requestId, attempt, model: provider.model, inputLimit: bytes + framingAllowance, outputLimit: limit })
      } catch (error) {
        if (error instanceof BudgetError) throw new GenerationFailure('budget')
        throw error
      }
      let result: ProviderResult | undefined
      let issue: string | undefined
      try {
        result = await provider.run({ ...request, outputLimit: limit })
      } catch (error) {
        const status = typeof error === 'object' && error && 'status' in error ? error.status : undefined
        issue = typeof status === 'number' ? 'http_' + status : 'transport'
        stopped = status === 400 || status === 401 || status === 403 || status === 404
      }
      const entry = budget.settle(reservation, result, Math.round(performance.now() - started), issue)
      if (entry.status === 'bound_violation') throw new GenerationFailure('budget')
      return result ?? { output: null, failure: 'unavailable' }
    },
  }
}
