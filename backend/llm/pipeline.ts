import { z } from 'zod'
import type { GenerationError, GenerationStage } from '../../shared/api.ts'
import { ATTRIBUTES } from '../../shared/character.ts'
import { resolveEvidence, storySentences, storySources } from './evidence.ts'
import type { StorySource } from './evidence.ts'
import type { BackgroundRole, LlmProvider, PromptSet, ProviderResult, RoleInput, TaskInput } from './provider.ts'
import { concernsSecret } from '../core/special.ts'
import { BACKGROUND_LENGTH, coreGeneratedStorySchema, coreSelectionsSchema, countStoryCharacters, generatedStorySchema, renderGeneratedStory, reviewSchema, selectionsSchema } from './schemas.ts'
import type { BackgroundFacts, ReviewDecision } from './schemas.ts'
import type { PlayTask } from '../play/tasks.ts'
import type { PlayOptions } from '../play/runner.ts'
import { hasCredential, sanitize } from './redact.ts'

interface TaskRecordBase {
  prompt_version: string
  game_id: string
  provider: string
  model: string
  output: unknown
  validation: 'valid' | 'cancelled' | Exclude<GenerationError, 'review_failed' | 'interrupted'>
  retry_count: number
  duration_ms: number
  token_usage: ProviderResult['usage'] | null
  timestamp: string
  request_id?: string | null
  turn?: number | null
  depends_on?: string[]
}
export type TaskRecord = TaskRecordBase & (
  | { task_name: GenerationStage; input: TaskInput }
  | { task_name: PlayTask; input: unknown }
)

export interface PipelineOptions {
  provider: LlmProvider
  prompts: PromptSet
  timeout: number
  maxRetries: number
  maxCalls: number
  log(record: TaskRecord): void
  secrets?: string[]
  play?: PlayOptions
  reserve?(request: unknown): ((total?: number) => void) | undefined
}

export class GenerationFailure extends Error {
  readonly code: GenerationError

  constructor(code: GenerationError) {
    super(code)
    this.code = code
  }
}

const attributeNames = Object.values(ATTRIBUTES).flatMap(attribute => [attribute.name, ...attribute.hidden])
const scoreDisclosure = new RegExp(
  `(?:${attributeNames.join('|')})(?:的?(?:分數|點數|評分|得分))?\\s*[（(：:=＝為是]?\\s*`
  + '(?:[0-9０-９]+|[一二三四五六七八九十]+)(?:\\s*[點分]|\\s*[/／]\\s*[0-9０-９]|\\s*[)）]|(?=\\s*[、，。\\n]|$))',
  'u',
)

const callsNeeded = { generate: 3, extract: 2, review: 1 } as const
const coreStoryLeak = /\b(?:S0[12]|NS[12]|N3\.6|angerLimit|Anger|Trust|Pursuit)\b|(?:下午|當眾).{0,16}(?:遲交|面子|質疑徐教授)|(?:學術推論|學術觀點).{0,14}(?:確實|真的|錯了)|(?:徐教授|教授).{0,12}(?:突然|傳來|傳訊|傳了|發來).{0,15}(?:報告|遲交)|(?:昨天|今天).{0,12}(?:該交|沒交|遲交|補交).{0,8}報告/iu
type ValidationProblem = 'invalid_output' | 'invalid_evidence' | 'invalid_review'
const invalidReviewReminder = '上一次審查的引文或欄位未通過核對。請重新判讀同一份故事與摘要。'
  + '回傳修訂前，確認逐字引文確實出現在指定的原文片段或事實摘要，且能證實所選問題。沒有可核對的問題時回傳 accept。'
const invalidGenerateReminder = `前一次故事未通過格式或篇幅檢查。請只回傳 schema 要求的三段正文，控制在 ${BACKGROUND_LENGTH.min}–${BACKGROUND_LENGTH.max} 字，目標約 530 字。`
  + '保留角色資料和必要事例，精簡重複描述。各段以完整句收尾，省略標題、清單及能力分數。'
const invalidExtractReminder = '前一次選句未通過檢查。請從這次列出的句子中選擇 id，每一類填 1 至 3 個整數。'

function groundedReview(decision: ReviewDecision, sources: StorySource[], facts: BackgroundFacts,
  profile: BackgroundRole['player_profile'], story: string) {
  if (decision.verdict === 'accept') return true
  if (decision.verdict === 'repair_fact') return facts.facts[decision.fact_id - 1]?.fact.includes(decision.quote) === true
  if (!sources[decision.source_id - 1]?.text.includes(decision.quote)) return false
  if (decision.code === 'story_contradiction') {
    const other = decision.comparison_quote
    return decision.profile_field === null && other !== null && !decision.quote.includes(other)
      && !other.includes(decision.quote) && story.includes(other)
  }
  if (decision.comparison_quote !== null) return false
  if (decision.code !== 'profile_conflict') return decision.profile_field === null
  if (decision.profile_field === null || !profile[decision.profile_field]) return false
  if (decision.profile_field === 'degree') {
    const otherDegree = profile.degree === 'master' ? '博士' : '碩士'
    return decision.quote.includes(otherDegree)
  }
  return true
}

function normalizedReview(decision: ReviewDecision) {
  return decision.verdict === 'accept'
    ? { passed: true as const, issues: [], revision_instructions: [] }
    : { passed: false as const, issues: [decision], revision_instructions: [decision.revision_instruction] }
}

export async function generateBackground(
  options: PipelineOptions, gameId: string, fullRole: RoleInput, stage: (value: GenerationStage) => void, signal: AbortSignal,
  requestId?: string | null, resumeStory?: string,
): Promise<{ story: string; facts: BackgroundFacts }> {
  const { familiarity: _score, ...main_attributes } = fullRole.main_attributes
  const { familiarity: _details, ...hidden_attributes } = fullRole.hidden_attributes
  const { name, ...profile } = fullRole.player_profile
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const namedIntroduction = new RegExp(
    `(^|[。！？])\\s*(?:我叫(?:做)?|我是|我的(?:名字|暱稱)是|大家(?:都)?叫我)\\s*${escapedName}(?:\\s*[,，、。！？]|(?=\\s*$))\\s*`,
    'giu',
  )
  const omitIntroduction = (value: string) => value === name ? '' : value.replace(namedIntroduction, '$1').trim()
  const professor = fullRole.professor
  const role: BackgroundRole = {
    player_profile: { ...profile, motivation: omitIntroduction(profile.motivation), description: omitIntroduction(profile.description),
      ...(professor && { name }) },
    main_attributes: professor ? fullRole.main_attributes : main_attributes,
    hidden_attributes: professor ? fullRole.hidden_attributes : hidden_attributes,
    ...(professor && { professor }),
  }
  let calls = 0
  const attempts = { generate: 0, extract: 0, review: 0 }
  let storyInstructions: string[] = []
  let factInstructions: string[] = []

  async function run<Schema extends z.ZodType>(
    input: TaskInput, schema: Schema, verify?: (data: z.output<Schema>) => ValidationProblem | undefined,
    retryAfter?: GenerationError,
  ): Promise<z.output<Schema>> {
    signal.throwIfAborted()
    calls++
    const retryCount = attempts[input.task]++
    stage(input.task)
    const prompt = options.prompts[input.task]
    const reminder = input.task === 'review' && retryAfter === 'invalid_review' ? invalidReviewReminder
      : input.task === 'generate' && retryAfter === 'invalid_output'
        ? professor ? '請寫三段合計 450–650 字、目標約 530 字的自然故事。保留完整的句尾標點，避免超出單段長度，移除內部資料、關卡衝突或附加任務。' : invalidGenerateReminder
        : input.task === 'extract' && (retryAfter === 'invalid_output' || retryAfter === 'invalid_evidence')
          ? invalidExtractReminder : null
    const instructions = reminder ? `${prompt.text}\n\n${reminder}` : prompt.text
    const schemaDefinition = z.toJSONSchema(schema)
    input = sanitize(input, options.secrets ?? [])
    const settle = options.reserve?.({ input, schema: schemaDefinition, prompt: instructions })
    const start = performance.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()
    let cancel: (() => void) | undefined
    let response: ProviderResult | undefined
    let validation: TaskRecord['validation'] = 'unavailable'
    try {
      const interruption = new Promise<never>((_, reject) => {
        cancel = () => reject(signal.reason)
        signal.addEventListener('abort', cancel, { once: true })
        timer = setTimeout(() => {
          reject(new GenerationFailure('timeout'))
          controller.abort()
        }, options.timeout)
      })
      response = await Promise.race([
        options.provider.run({
          input,
          prompt: instructions,
          schema: schemaDefinition,
          signal: AbortSignal.any([signal, controller.signal]),
          ...(requestId && { tracking: { gameId, requestId, attempt: retryCount + 1 } }),
        }), interruption,
      ])
      if (response.failure) {
        validation = response.failure
        throw new GenerationFailure(response.failure)
      }
      validation = 'invalid_output'
      const candidate = typeof response.output === 'string' ? JSON.parse(response.output) : response.output
      const parsed = schema.safeParse(candidate)
      const containsCredential = hasCredential(candidate, options.secrets ?? [])
      if (!parsed.success || containsCredential) throw new GenerationFailure(validation)
      const problem = verify?.(parsed.data)
      if (problem) {
        validation = problem
        throw new GenerationFailure(problem)
      }
      validation = 'valid'
      return parsed.data
    } catch (error) {
      if (signal.aborted) {
        validation = 'cancelled'
        throw signal.reason
      }
      if (controller.signal.aborted || (error instanceof Error && error.name === 'APIConnectionTimeoutError')) {
        validation = 'timeout'
      }
      if (error instanceof GenerationFailure && error.code === 'budget') { validation = 'budget'; throw error }
      throw new GenerationFailure(validation === 'valid' ? 'unavailable' : validation)
    } finally {
      clearTimeout(timer)
      if (cancel) signal.removeEventListener('abort', cancel)
      settle?.(response?.usage?.total)
      options.log({
        task_name: input.task, prompt_version: prompt.version, game_id: gameId,
        provider: options.provider.kind, model: response?.model ?? options.provider.model, input, output: response?.output ?? null,
        validation, retry_count: retryCount, duration_ms: Math.round(performance.now() - start),
        token_usage: response?.usage ?? null, timestamp: new Date().toISOString(),
        request_id: requestId, turn: null, depends_on: input.task === 'generate' ? []
          : input.task === 'extract' ? ['generate'] : ['generate', 'extract'],
      })
    }
  }

  async function execute<Schema extends z.ZodType>(
    input: TaskInput, schema: Schema, verify?: (data: z.output<Schema>) => ValidationProblem | undefined,
  ): Promise<z.output<Schema>> {
    let retryAfter: GenerationError | undefined
    for (let retry = 0; ; retry++) {
      try {
        return await run(input, schema, verify, retryAfter)
      } catch (error) {
        signal.throwIfAborted()
        const failure = error instanceof GenerationFailure ? error : new GenerationFailure('unavailable')
        if (failure.code === 'budget' || failure.code === 'output_limit' || failure.code === 'refused' || retry >= options.maxRetries
          || calls + callsNeeded[input.task] > options.maxCalls) throw failure
        retryAfter = failure.code
      }
    }
  }

  let story = resumeStory && validStory(resumeStory, Boolean(professor)) ? resumeStory : undefined
  if (options.maxCalls < (story ? callsNeeded.extract : callsNeeded.generate)) throw new GenerationFailure('unavailable')
  let previousStory: string | undefined
  for (let revision = 0; ; revision++) {
    if (story === undefined) {
      const generated = await execute({
        task: 'generate', role, revision_instructions: storyInstructions, previous_story: previousStory,
      }, professor ? coreGeneratedStorySchema : generatedStorySchema,
      result => validStory(renderBackground(result, Boolean(professor)), Boolean(professor)) ? undefined : 'invalid_output')
      story = renderBackground(generated, Boolean(professor))
    }
    const sentences = storySentences(story)
    let facts: BackgroundFacts | undefined
    await execute({ task: 'extract', story, sources: sentences, revision_instructions: factInstructions,
      core: Boolean(professor), ...(professor && { professor }) },
      professor ? coreSelectionsSchema : selectionsSchema, selections => {
      const resolved = resolveEvidence(selections, sentences, Boolean(professor))
      if (!resolved.success) return 'invalid_evidence'
      facts = resolved.data
    })
    if (!facts) throw new GenerationFailure('invalid_evidence')
    const groundedFacts = facts
    const reviewedStory = story
    const sources = storySources(reviewedStory)
    const { decision } = await execute({ task: 'review', role, story, sources, facts: groundedFacts }, reviewSchema,
      result => groundedReview(result.decision, sources, groundedFacts, role.player_profile, reviewedStory)
        ? undefined : 'invalid_review')
    const review = normalizedReview(decision)
    if (review.passed) return { story, facts }
    const [issue] = review.issues
    const factOnly = issue.verdict === 'repair_fact'
    const next = factOnly ? 'extract' : 'generate'
    if (revision >= options.maxRetries || calls + callsNeeded[next] > options.maxCalls) throw new GenerationFailure('review_failed')
    const instructions = [...new Set([issue.detail, ...review.revision_instructions])]
    if (factOnly) {
      factInstructions = instructions
    } else {
      previousStory = story
      story = undefined
      storyInstructions = instructions
      factInstructions = []
    }
  }
}

function renderBackground(result: z.infer<typeof generatedStorySchema>, core: boolean) {
  const story = renderGeneratedStory(result)
  if (!core) return story
  return story.split('\n\n').map(paragraph =>
    paragraph.match(/^.*[。！？?!](?:[」』”])?/u)?.[0] ?? '').join('\n\n')
}

function validStory(story: string, core: boolean) {
  const length = countStoryCharacters(story)
  const paragraphs = story.split('\n\n')
  return length >= BACKGROUND_LENGTH.min && length <= BACKGROUND_LENGTH.max
    && paragraphs.length === 3 && paragraphs.every(paragraph => paragraph.trim()) && !scoreDisclosure.test(story)
    && (!core || (!concernsSecret(story) && !coreStoryLeak.test(story)))
}
