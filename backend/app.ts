import express from 'express'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { join } from 'node:path'
import { coreProfileDefaults, draftProfileSchema, mainAttributesSchema, profileSchema } from '../shared/character.ts'
import { GENERATOR_VERSION, generateHidden } from './generator.ts'
import { GenerationFailure, generateBackground } from './llm/pipeline.ts'
import type { PipelineOptions } from './llm/pipeline.ts'
import type { SaveStore } from './store.ts'
import { publicGame } from './state.ts'
import type { CharacterState } from './state.ts'
import { loadCatalog } from './play/catalog.ts'
import { MockPlayProvider } from './play/mock.ts'
import { mountPlay } from './play/routes.ts'
import { GAMEPLAY_RULES_VERSION } from './play/rules.ts'
import { loadPlayPrompts, PlayFailure, reservePaid } from './play/runner.ts'
import type { PlayOptions } from './play/runner.ts'
import { sanitize } from './llm/redact.ts'
import { mountCore } from './core/routes.ts'
import type { CoreOptions } from './core/routes.ts'
import { xuBackgroundProfile } from './core/story.ts'

const uuid = z.uuid()
const revision = z.number().int().nonnegative()
const draftSchema = z.strictObject({
  revision, player_profile: draftProfileSchema, main_attributes: mainAttributesSchema,
  step: z.enum(['profile', 'attributes']),
})
const generateSchema = z.strictObject({ revision, request_id: uuid })
const transitionSchema = z.strictObject({ revision })

function error(response: Response, status: number, code: string, message: string) {
  return response.status(status).json({ code, message })
}
const badInput = (response: Response) => error(response, 400, 'invalid_input', '請確認角色資料與點數配置。')
const conflict = (response: Response) => error(response, 409, 'conflict', '存檔狀態已變動，請重新載入。')

export function createApp(store: SaveStore, pipeline: PipelineOptions,
  catalog = loadCatalog(join(process.cwd(), 'data', 'professors')), core?: CoreOptions) {
  const app = express()
  const pending = new Map<string, { controller: AbortController; job: Promise<void> }>()
  const secrets = pipeline.secrets ?? []
  const play: PlayOptions = pipeline.play ?? {
    provider: new MockPlayProvider(), prompts: loadPlayPrompts(join(process.cwd(), 'prompts', 'play')),
    timeout: pipeline.timeout, maxRetries: pipeline.maxRetries, maxCalls: Math.max(4, pipeline.maxCalls),
    secrets, log: pipeline.log,
  }
  const persist = (sink: PipelineOptions['log']) => (record: Parameters<PipelineOptions['log']>[0]) => {
    store.logTask(record, secrets)
    try { sink(sanitize(record, secrets)) } catch { console.error('Could not append local task log.') }
  }
  const background = {
    ...pipeline, log: persist(pipeline.log),
    reserve: pipeline.reserve ?? (pipeline.provider.kind === 'openai' ? (request: unknown) => {
      try { return reservePaid(store, play.paidBudget, pipeline.provider.maxOutputTokens ?? 8192, request) } catch (failure) {
        if (failure instanceof PlayFailure && failure.code === 'budget') throw new GenerationFailure('budget')
        throw failure
      }
    } : undefined),
  }
  const characterBackground = core?.characterBackground && { ...background, ...core.characterBackground, reserve: undefined }
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    if (req.hostname !== '127.0.0.1' && req.hostname !== 'localhost') {
      return error(res, 403, 'local_only', '請從本機位址開啟遊戲。')
    }
    next()
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'DELETE' && !req.is('application/json')) {
      return error(res, 415, 'unsupported_media', '請使用 JSON 傳送資料。')
    }
    next()
  }, express.json({ limit: '16kb' }))

  const find = (request: Request, response: Response) => {
    const id = uuid.safeParse(request.params.id)
    const game = id.success ? store.get(id.data) : undefined
    if (!game) error(response, 404, 'not_found', '找不到這個本機存檔。')
    return game
  }

  const drainCore = core ? mountCore(app, store.core, core, id => {
    const character = store.get(id)
    if (character?.entry !== 'core' || character.generation_status !== 'approved' || !character.background_story
      || !character.background_facts || !character.background_provider) return
    const profile = profileSchema.safeParse(character.player_profile)
    const attributes = mainAttributesSchema.safeParse(character.main_attributes)
    if (!profile.success || !attributes.success) return
    return { id, profile: profile.data, attributes: attributes.data, backgroundStory: character.background_story,
      backgroundFacts: character.background_facts, backgroundProvider: character.background_provider }
  }) : undefined
  app.get('/api/health', (_req, res) => res.json({
    ok: true, provider: pipeline.provider.kind, gameplay_rules: GAMEPLAY_RULES_VERSION,
    background_prompt: pipeline.prompts.generate.version, extraction_prompt: pipeline.prompts.extract.version,
  }))
  app.get('/api/games', (_req, res) => res.json(store.list()))
  app.post('/api/games', (req, res) => {
    const parsed = z.strictObject({ game_id: uuid, entry: z.literal('core').optional() }).safeParse(req.body)
    if (!parsed.success) return badInput(res)
    const game = store.create(parsed.data.game_id, parsed.data.entry)
    if (!game) return error(res, 410, 'deleted', '這個本機存檔已刪除。')
    if (game.entry !== parsed.data.entry) return conflict(res)
    return res.status(201).json(publicGame(game))
  })
  app.get('/api/games/:id', (req, res) => {
    const game = find(req, res)
    if (game) res.json(publicGame(game))
  })
  app.delete('/api/games/:id', (req, res) => {
    const id = uuid.safeParse(req.params.id)
    if (!id.success) return badInput(res)
    store.remove(id.data)
    pending.get(id.data)?.controller.abort()
    return res.status(204).end()
  })

  app.put('/api/games/:id/draft', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = draftSchema.safeParse(req.body)
    if (!parsed.success) return badInput(res)
    const { revision: version, ...draft } = sanitize(parsed.data, secrets)
    if (game.entry === 'core') Object.assign(draft.player_profile, coreProfileDefaults)
    if (game.generation_status !== 'draft' && game.generation_status !== 'failed') return conflict(res)
    if (draft.step === 'attributes' && !profileSchema.safeParse(draft.player_profile).success) return badInput(res)
    const changed = JSON.stringify(game.player_profile) !== JSON.stringify(draft.player_profile)
      || JSON.stringify(game.main_attributes) !== JSON.stringify(draft.main_attributes)
    if (!changed && game.step === draft.step) return res.json(publicGame(game))
    if (game.revision !== version) return conflict(res)
    const updated = store.update(game, {
      ...draft,
      ...(changed ? { hidden_attributes: null, generation_status: 'draft', generation_error: null } : {}),
    })
    return updated ? res.json(publicGame(updated)) : conflict(res)
  })

  async function finishGeneration(
    initial: CharacterState, profile: z.infer<typeof profileSchema>, hidden: NonNullable<CharacterState['hidden_attributes']>,
    signal: AbortSignal, options: PipelineOptions, resumeStory?: string,
  ) {
    let active = initial
    try {
      const result = await generateBackground(options, active.game_id, {
        player_profile: profile, main_attributes: active.main_attributes, hidden_attributes: hidden,
        ...(active.entry === 'core' && { professor: xuBackgroundProfile }),
      }, generation_stage => {
        if (active.generation_stage === generation_stage) return
        const updated = store.update(active, { generation_stage })
        if (!updated) throw new GenerationFailure('interrupted')
        active = updated
      }, signal, initial.last_generation_request, resumeStory)
      if (signal.aborted) return
      store.update(active, {
        generation_status: 'approved', generation_stage: null, generation_error: null, step: 'story',
        background_story: result.story, background_facts: result.facts, background_provider: options.provider.kind,
      })
    } catch (failure) {
      if (signal.aborted) return
      store.update(active, {
        generation_status: 'failed', generation_stage: null, step: 'attributes',
        generation_error: failure instanceof GenerationFailure ? failure.code : 'unavailable',
      })
    }
  }

  app.post('/api/games/:id/generate', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = generateSchema.safeParse(req.body)
    if (!parsed.success) return badInput(res)
    const { request_id, revision: version } = parsed.data
    if (game.generation_status === 'approved' || game.last_generation_request === request_id) {
      return res.json(publicGame(game))
    }
    if (game.generation_status === 'generating') return res.status(202).json(publicGame(game))
    if (game.revision !== version) return conflict(res)
    const profile = profileSchema.safeParse(game.player_profile)
    if (game.step !== 'attributes' || !profile.success || !mainAttributesSchema.safeParse(game.main_attributes).success) {
      return badInput(res)
    }
    if (game.entry === 'core' && characterBackground?.error) {
      const code = characterBackground.error
      const message = code === 'missing_api_key' ? '缺少 OpenAI API Key，無法生成角色背景。'
        : '真實背景生成服務目前無法使用。請確認模型、預算帳本與本機設定後再試。'
      return error(res, 503, code, message)
    }
    const options = game.entry === 'core' && characterBackground ? characterBackground : background
    const hidden = game.hidden_attributes ?? generateHidden(game.random_seed, game.main_attributes)
    const priorTask = game.generation_status === 'failed' && game.last_generation_request
      ? store.tasks(game.game_id).findLast(task => task.request_id === game.last_generation_request) : undefined
    const resumeStory = priorTask?.task_name === 'extract' && priorTask.input.task === 'extract'
      && priorTask.provider === options.provider.kind ? priorTask.input.story : undefined
    const running = store.update(game, {
      generation_status: 'generating', generation_stage: resumeStory ? 'extract' : 'generate', generation_error: null,
      last_generation_request: request_id, hidden_attributes: hidden, generator_version: GENERATOR_VERSION,
    })
    if (!running) return conflict(res)
    const controller = new AbortController()
    const job = finishGeneration(running, profile.data, hidden, controller.signal, options, resumeStory)
    pending.set(game.game_id, { controller, job })
    void job.then(() => pending.delete(game.game_id), () => {
      pending.delete(game.game_id)
      console.error('Could not update generation state in SQLite.')
    })
    return res.status(202).json(publicGame(running))
  })

  app.post('/api/games/:id/lab', (req, res) => {
    const game = find(req, res)
    if (!game) return
    if (game.entry === 'core') return conflict(res)
    const parsed = transitionSchema.safeParse(req.body)
    if (!parsed.success) return badInput(res)
    if (game.generation_status !== 'approved') return conflict(res)
    if (game.step === 'lab' || game.play) return res.json(publicGame(game))
    if (game.step !== 'story') return conflict(res)
    if (game.revision !== parsed.data.revision) return conflict(res)
    const updated = store.update(game, { step: 'lab' })
    return updated ? res.json(publicGame(updated)) : conflict(res)
  })

  mountPlay(app, store, catalog, { ...play, log: persist(play.log) }, find, pending)

  app.use('/api', (_req, res) => error(res, 404, 'not_found', '找不到這個 API。'))
  const onError: express.ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.status === 400 || err.status === 413) return badInput(res)
    console.error('Local server request failed.')
    error(res, 500, 'server_error', '本機服務暫時無法處理此請求。')
  }
  app.use('/api', onError)
  return { app, drain: () => Promise.allSettled([...pending.values()].map(entry => entry.job).concat(
    drainCore ? [drainCore().then(() => undefined)] : [])) }
}
