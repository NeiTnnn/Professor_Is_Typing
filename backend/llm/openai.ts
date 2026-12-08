import OpenAI from 'openai'
import type { LlmProvider, ProviderRequest, ProviderResult } from './provider.ts'
import type { PlayProvider, PlayRequest, PlayTask } from '../play/tasks.ts'

export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna'
export const DEFAULT_OPENAI_MAX_OUTPUT_TOKENS = 8192

function reasoningForModel(model: string, task: string) {
  if (/^gpt-5-nano(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    return { effort: task === 'review' || task.startsWith('core_') ? 'low' : 'minimal' } as const
  }
  if (/^gpt-6-luna(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) return { effort: 'low' } as const
  return undefined
}

function taskPayload(input: ProviderRequest['input']) {
  if (input.task === 'extract') return { sources: input.sources, revision_instructions: input.revision_instructions,
    ...(input.professor && { professor: input.professor }) }
  const { field, gender, age, motivation, description, degree, name, nickname } = input.role.player_profile
  const playerProfile = {
    field,
    degree: input.role.professor ? (degree === 'master' ? '準備攻讀碩士班，尚未正式入學' : '準備攻讀博士班，尚未正式入學')
      : (degree === 'master' ? '即將攻讀碩士班，目前尚未正式入學' : '即將攻讀博士班，目前尚未正式入學'),
    ...(input.role.professor && name && { name }), ...(input.role.professor && nickname && { nickname }),
    ...(gender && { gender }), ...(age !== null && { age }),
    ...(motivation && { motivation }), ...(description && { description }),
  }
  const role = { ...input.role, player_profile: playerProfile }
  if (input.task === 'generate') return { role, revision_instructions: input.revision_instructions, previous_story: input.previous_story }
  return {
    role, sources: input.sources,
    facts: input.facts.facts.map((fact, index) => ({ id: index + 1, ...fact })),
  }
}

export class OpenAiProvider implements LlmProvider, PlayProvider {
  readonly kind = 'openai'
  readonly model: string
  readonly maxOutputTokens: number
  private readonly client: OpenAI

  constructor(apiKey: string, model: string, timeout: number, maxOutputTokens: number) {
    this.model = model
    this.maxOutputTokens = maxOutputTokens
    this.client = new OpenAI({ apiKey, timeout, maxRetries: 0, logLevel: 'off' })
  }

  async run(request: ProviderRequest): Promise<ProviderResult> {
    return this.send(request.input.task, taskPayload(request.input), request, request.outputLimit ?? this.maxOutputTokens)
  }

  async runPlay(request: PlayRequest): Promise<ProviderResult> {
    return this.send(request.task, request.input, request)
  }

  async runCore(task: 'core_a' | 'core_b' | 'core_c', input: unknown,
    request: Pick<ProviderRequest, 'schema' | 'signal' | 'prompt'>, maxOutputTokens: number): Promise<ProviderResult> {
    return this.send(task, input, request, maxOutputTokens)
  }

  private async send(task: string, input: unknown,
    request: Pick<ProviderRequest, 'schema' | 'signal' | 'prompt'>, maxOutputTokens = this.maxOutputTokens): Promise<ProviderResult> {
    const response = await this.client.responses.create({
      model: this.model,
      instructions: request.prompt,
      input: JSON.stringify(input),
      store: false,
      ...(task.startsWith('core_') ? { service_tier: 'default' } as const : {}),
      max_output_tokens: maxOutputTokens,
      reasoning: reasoningForModel(this.model, task),
      text: {
        format: { type: 'json_schema', name: task, strict: true, schema: request.schema },
      },
    }, { signal: request.signal })
    const usage = response.usage ? {
      input: response.usage.input_tokens, output: response.usage.output_tokens, total: response.usage.total_tokens,
      reasoning: response.usage.output_tokens_details?.reasoning_tokens,
      ...(response.usage.input_tokens_details?.cached_tokens !== undefined
        ? { cached: response.usage.input_tokens_details.cached_tokens } : {}),
    } : undefined
    const reason = response.incomplete_details?.reason
    const model = response.model
    if (reason === 'max_output_tokens') return { output: null, usage, model, failure: 'output_limit' }
    if (reason === 'content_filter' || response.output.some(item =>
      item.type === 'message' && item.content.some(part => part.type === 'refusal'))) {
      return { output: null, usage, model, failure: 'refused' }
    }
    if (response.status !== 'completed') return { output: null, usage, model, failure: 'unavailable' }
    return { output: response.output_text, usage, model }
  }
}
