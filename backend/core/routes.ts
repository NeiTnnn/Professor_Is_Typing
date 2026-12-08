import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Express, Response } from 'express'
import type { CoreRecap, CoreStatus, CoreView } from '../../shared/core.ts'
import { redactText, sanitize } from '../llm/redact.ts'
import type { Level } from './config.ts'
import { releaseVersion, rulesFamily, supportsRules, usesCharacterEffects, usesFlexibleRules } from './config.ts'
import { reviewFallback } from './dialogue.ts'
import { fallbackReviewNarrative } from './review-1.7.ts'
import { fallbackReply, fixedReply } from './dialogue-repair.ts'
import type { ReplySelection } from './dialogue-repair.ts'
import { characterInitialState, initialState } from './engine.ts'
import { angerFailureLimit } from './scoring.ts'
import { recordProfessorReply } from './conversation.ts'
import { endingFor } from './endings.ts'
import type { CharacterBackground } from './background.ts'
import { specialDialoguePhase } from './special.ts'
import { assistanceSuggested, turnFeedback } from './feedback.ts'
import { dialogueAnswerUnavailable, stayedTurns } from './narrative.ts'
import { ModelError } from './model.ts'
import type { CoreModel } from './model.ts'
import { specialReplyInput } from './reply-context.ts'
import type { ReplyContext } from './reply-context.ts'
import type { CoreStore, Game, GameCharacter, TaskLog } from './store.ts'
import { xu, xuPublicProfile } from './story.ts'

export type CoreOptions = { level: Level; model: CoreModel; debug: boolean; secrets: string[]; story?: typeof xu;
  requireCharacter?: boolean; characterBackground?: CharacterBackground }
const uuid = z.uuid()
const createSchema = z.strictObject({ id: uuid, scenario: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
  characterId: uuid.optional(), direct: z.literal(true).optional() })
const turnSchema = z.strictObject({ id: uuid, turnCount: z.number().int().nonnegative(), text: z.string().trim().min(1).max(1200) })

const modelErrors: Record<string, string> = {
  invalid_mode: '模型模式設定無效。CORE_MVP_REAL 可設為 1 或 0。',
  missing_api_key: '缺少 OpenAI API Key。請在本機 .env 設定 OPENAI_API_KEY 後重新啟動。',
  unverified_pricing: '目前選用的模型沒有已驗證的 API 費率，已停止真實請求。',
  unverified_endpoint: '目前的 API 端點沒有已驗證的費率，已停止真實請求。',
  budget_ledger: '無法使用真實 API 預算帳本。請檢查或恢復原有帳本。',
  budget_exhausted: '真實 API 預算不足，這次請求未送出。',
  budget_halted: '真實 API 預算守衛已暫停請求。請先核對帳本。',
  provider_quota: 'OpenAI 帳戶或專案的 API 額度不足。',
  http_400: 'OpenAI 拒絕了 API 請求。請檢查模型相容性及設定。',
  http_401: 'OpenAI 拒絕了 API Key。請檢查本機憑證。',
  http_403: '目前的 OpenAI 專案無權使用設定的模型。',
  http_404: 'OpenAI 找不到設定的模型，或目前專案無權使用。',
  http_429: 'OpenAI 目前限制 API 請求頻率，請稍後再試。',
  context_limit: '這局的對話已達模型處理上限。',
  transport: '無法完成 OpenAI API 請求，請檢查連線或稍後再試。',
}

const errorCode = (error: unknown) => error instanceof ModelError ? error.code : 'unavailable'
const modelMessage = (code: string) => modelErrors[code] ?? '模型請求失敗或回應無法使用，請稍後再試。'

export function taskTotals(tasks: TaskLog[]) {
  return {
    calls: tasks.length, inputTokens: tasks.reduce((sum, task) => sum + (task.usage?.input ?? 0), 0),
    apiCalls: tasks.filter(task => (task.budget?.reservedMicros ?? 0) > 0).length,
    outputTokens: tasks.reduce((sum, task) => sum + (task.usage?.output ?? 0), 0),
    estimatedMicros: tasks.reduce((sum, task) => sum + (task.budget?.estimatedMicros ?? 0), 0),
    uncertainMicros: tasks.reduce((sum, task) => sum + (task.budget?.uncertainMicros ?? 0), 0),
    latencyMs: tasks.reduce((sum, task) => sum + task.latencyMs, 0),
  }
}

export function mountCore(app: Express, store: CoreStore,
  { level, model, debug, secrets, story = xu, requireCharacter = false }: CoreOptions,
  loadCharacter: (id: string) => GameCharacter | undefined,
) {
  const jobs = new Set<Promise<void>>()
  const archived = (game: Game) => {
    if (!supportsRules(level, game.version) || game.levelId !== level.levelId
      || rulesFamily(game.state.rulesVersion) !== rulesFamily(game.version)) return true
    if (!usesCharacterEffects(game.version)) return false
    try {
      const limit = angerFailureLimit(game.state, level)
      const bounds = [[level.bounds.angerMin, limit], level.bounds.trust, level.bounds.pursuit]
      return game.initial.rulesVersion !== game.version || game.initial.angerLimit !== limit
        || !game.character || [game.initial, game.state].some(({ stats }) =>
          stats.length !== bounds.length || stats.some((value, i) =>
            !Number.isInteger(value) || value < bounds[i][0] || value > bounds[i][1]))
    } catch { return true }
  }
  const messages = (game: Game, annotated = false): CoreView['messages'] => [
    ...story.opening.map(text => ({ role: 'professor' as const, text })),
    ...game.turns.flatMap(turn => {
      const dialoguePhase = annotated ? turn.dialoguePhase ?? specialDialoguePhase(turn.score.directive) : undefined
      const tag = dialoguePhase ? { dialoguePhase } : {}
      return [
        { role: 'player' as const, text: turn.text, ...tag },
        ...turn.professor.map((text, index) => {
          const feedback = index === turn.professor.length - 1 && turnFeedback(turn.pre, turn.score.next, level.feedback)
          return { role: 'professor' as const, text, ...tag, ...(feedback && (feedback.mood.length || feedback.events.length) && { feedback }) }
        }),
      ]
    }),
  ]
  const recap = (game: Game): CoreRecap | undefined => {
    if (!game.state.outcome) return
    return {
      initial: game.initial.stats, final: game.state.stats,
      angerLimit: game.state.angerLimit ?? level.terminal.failure.angerGreaterThan,
      ...(game.state.closureReason && { closureReason: game.state.closureReason }),
      apologyCount: game.state.apologyTurnIds?.length ?? 0,
      points: [{ turn: 0, stats: game.initial.stats }, ...game.turns.map((entry, index) =>
        ({ turn: index + 1, stats: entry.score.next.stats }))],
      turns: game.turns.map((entry, index) => ({
        id: entry.id, turn: index + 1, player: entry.text, professor: entry.professor,
        from: entry.score.directive.from, to: entry.score.directive.to,
        transitions: entry.score.directive.transitions ?? [],
        actions: [...entry.score.traces.map(trace => trace.action),
          ...entry.score.classification.actions.filter(action => action.id === 'B07')].map(action =>
          ({ id: action.id, subtype: action.subtype, weight: action.weight })),
        before: entry.pre.stats, after: entry.score.next.stats, delta: entry.score.applied,
        ...(entry.score.rawAnger !== undefined && { rawAnger: entry.score.rawAnger }),
        ...(entry.score.apologyBonus && { bonus: entry.score.apologyBonus.applied }),
        ...(entry.score.sharedPenalty && { sharedFactor: entry.score.sharedPenalty.factor }),
        replySource: entry.replySource,
      })),
    }
  }
  const view = (game: Game): CoreView => ({
    id: game.id, professor: story.name, provider: game.provider, messages: messages(game), turnCount: game.turns.length,
    rulesVersion: game.version, readOnly: archived(game),
    assistanceSuggested: !archived(game) && assistanceSuggested(game.turns.length, game.state.node, game.state.outcome),
    // Qualitative display projection only. Reuse the configured engine bands; never expose their thresholds or raw stats here.
    ...(!game.state.outcome && { emotion: (level.dialogue.angerBands.find(band => game.state.stats[0] <= band.max)
      ?? level.dialogue.angerBands.at(-1)!).style }),
    ...(game.character && { character: { id: game.character.id,
      displayName: game.character.profile.nickname || game.character.profile.name } }),
    outcome: game.state.outcome, ending: usesFlexibleRules(game.version) ? endingFor(game.state) : undefined,
    review: game.review, reviewStatus: game.reviewStatus, recap: recap(game),
    reviewRetry: game.reviewStatus === 'fallback' && game.reviewAttempts < 2 && game.provider === model.kind
      && !model.configurationError && !archived(game),
    replyError: game.turns.at(-1)?.replyError,
    reviewError: game.reviewError,
  })
  const fail = (res: Response, status: number, code: string, message: string, retryable = false) =>
    res.status(status).json({ code, message, retryable })
  const find = (id: unknown, res: Response) => {
    const parsed = uuid.safeParse(id)
    const game = parsed.success ? store.get(parsed.data) : undefined
    if (!game) fail(res, 404, 'not_found', '找不到這一局。')
    return game
  }

  function startReview(game: Game, retry = false) {
    if (archived(game) || !game.state.outcome || (retry && game.provider !== model.kind)) return
    const token = randomUUID()
    if (!store.claim(game.id, token)) return
    const current = store.get(game.id)!
    if (current.reviewStatus !== (retry ? 'fallback' : 'pending') || current.reviewAttempts >= 2) {
      store.release(game.id, token)
      return
    }
    const safeFallback = (value: Game) => ({ ...reviewFallback(value),
      ...(value.version === releaseVersion && { narrative: fallbackReviewNarrative(value), narrativeSource: 'fallback' as const }) })
    if (current.reviewStatus === 'pending' && (current.reviewAttempts > 0 || game.provider !== model.kind)) {
      // A previously started review was interrupted before its result was saved.
      store.save({ ...current, review: safeFallback(current), reviewStatus: 'fallback' }, token)
      store.release(game.id, token)
      return
    }
    const pending: Game = { ...current, reviewStatus: 'pending', reviewAttempts: current.reviewAttempts + 1,
      reviewError: undefined }
    store.save(pending, token)
    const job = async () => {
      try {
        const review = await model.review(pending, token)
        store.save({ ...pending, review, reviewStatus: 'ready' }, token)
      } catch (error) {
        store.save({ ...pending, review: safeFallback(pending), reviewStatus: 'fallback',
          reviewError: modelMessage(errorCode(error)) }, token)
      } finally {
        store.release(game.id, token)
      }
    }
    const promise = job()
    jobs.add(promise)
    void promise.then(() => jobs.delete(promise), () => {
      jobs.delete(promise)
      console.error('Could not write Core MVP review.')
    })
  }

  app.get('/api/core/status', (_req, res) => res.json({
    provider: model.kind, model: model.model, mode: model.kind === 'openai' ? 'Real' : 'Mock',
    debug, rules: level.specVersion, characterRules: releaseVersion,
    error: model.configurationError ? modelMessage(model.configurationError) : undefined,
  } satisfies CoreStatus))

  app.get('/api/core/professor', (_req, res) => res.json(xuPublicProfile))

  app.post('/api/core/games', (req, res) => {
    const parsed = createSchema.safeParse(req.body)
    if (!parsed.success) return fail(res, 400, 'invalid', '無法建立這一局。')
    if (model.configurationError) return fail(res, 503, model.configurationError, modelMessage(model.configurationError))
    const { id, scenario = 'play', characterId, direct } = parsed.data
    if (direct && (characterId || (requireCharacter && !debug))) return fail(res, 400, 'invalid', '無法建立這一局。')
    if (!characterId && requireCharacter && !direct) {
      return fail(res, 400, 'character_required', '請先完成角色建立與背景生成。')
    }
    const existing = store.get(id)
    if (existing) {
      if (existing.character?.id !== characterId || existing.provider !== model.kind) {
        return fail(res, 409, 'conflict', '這筆對局編號已使用。')
      }
      return res.status(201).json(view(existing))
    }
    const character = characterId ? loadCharacter(characterId) : undefined
    if (characterId && !character) return fail(res, 409, 'character_unavailable', '找不到已完成背景生成的角色。')
    const initial = character ? characterInitialState(level, id, character.attributes, releaseVersion) : initialState(level, id)
    const game = store.create({ id, scenario, provider: model.kind, version: initial.rulesVersion, levelId: level.levelId,
      initial, state: initial, turns: [], review: null, reviewStatus: 'idle', reviewAttempts: 0,
      ...(character && { character }) })
    return res.status(201).json(view(game))
  })

  function resume(game: Game, res: Response) {
    if (game.reviewStatus === 'pending' && !store.busy(game.id)) startReview(game)
    return res.json(view(store.get(game.id)!))
  }

  app.get('/api/core/characters/:id/game', (req, res) => {
    const id = uuid.safeParse(req.params.id)
    const game = id.success ? store.latestForCharacter(id.data, model.kind) : undefined
    return game ? resume(game, res) : fail(res, 404, 'not_found', '找不到這一局。')
  })

  app.get('/api/core/games/:id', (req, res) => {
    const game = find(req.params.id, res)
    if (game) return resume(game, res)
  })

  app.post('/api/core/games/:id/turns', async (req, res) => {
    const game = find(req.params.id, res)
    if (!game) return
    const parsed = turnSchema.safeParse(req.body)
    if (!parsed.success) return fail(res, 400, 'invalid', '請輸入 1 到 1,200 字的訊息。')
    if (archived(game)) return fail(res, 409, 'rules_archived', '此局使用舊版規則，請重新開始使用目前版本。')
    if (game.provider !== model.kind) {
      return fail(res, 409, 'mode_changed', '此局的版本或模型模式已變動，請開新局。')
    }
    if (model.configurationError) return fail(res, 503, model.configurationError, modelMessage(model.configurationError))
    const { id, turnCount } = parsed.data
    const text = redactText(parsed.data.text, secrets)
    const previous = game.turns.find(turn => turn.id === id)
    if (previous) return previous.text === text ? res.json(view(game)) : fail(res, 409, 'conflict', '這筆訊息已送出。')
    const token = randomUUID()
    if (!store.claim(game.id, token)) return fail(res, 409, 'busy', '徐教授正在處理上一則訊息。', true)
    let finished: Game | undefined
    try {
      const current = store.get(game.id)!
      const other = current.turns.find(turn => turn.id === id)
      if (other) return other.text === text ? res.json(view(current)) : fail(res, 409, 'conflict', '這筆訊息已送出。')
      if (current.state.outcome) return fail(res, 409, 'terminal', '這一局已經結束。')
      if (current.turns.length !== turnCount) return fail(res, 409, 'stale', '對話已更新，請確認後再送出。')
      const tasks = store.tasks(game.id).filter(task => task.requestId === id)
      const attempts = Math.max(tasks.filter(task => task.task === 'core_a').length, tasks.filter(task => task.task === 'core_b').length)
      if (attempts >= 3) return fail(res, 503, 'attempt_limit', '重試次數已達上限，可以改寫這則訊息再送出。')
      let score
      try {
        score = await model.classify(current, text, id, attempts + 1, level)
      } catch (error) {
        const code = errorCode(error)
        const retryable = !/^(?:budget_|http_40|provider_quota|context_limit)/.test(code)
        const message = code !== 'invalid_output' ? modelMessage(code) : current.state.node === 'NS1'
          ? '模型回傳的目擊分類無法驗證。這則訊息未計入回合，可以重送。'
          : '模型回傳的分類無法驗證。這則訊息未計入回合，可以重送。'
        return fail(res, 503, code, message, retryable)
      }
      const stays = stayedTurns(current.turns)
      let context: ReplyContext | undefined
      let reply: ReplySelection
      let replyError: string | undefined
      let replyErrorCode: string | undefined
      let hintCounted = true
      if (score.fixedReply) reply = fixedReply(score.fixedReply)
      else {
        context = model.replyContext(current, text, score, stays)
        try {
          reply = await model.replyWithRepair(current, id, score, context)
        } catch (error) {
          replyErrorCode = errorCode(error)
          replyError = modelMessage(replyErrorCode)
          const result = error instanceof ModelError && error.dialogue
          if (score.directive.special && score.directive.special !== 'locked_retry'
            && (!result || dialogueAnswerUnavailable(replyErrorCode))) {
            return fail(res, 503, replyErrorCode, replyError, true)
          }
          hintCounted = Boolean(result) && !dialogueAnswerUnavailable(replyErrorCode)
          if (!hintCounted) context = model.replyContext(current, text, score, stays, false)
          reply = (hintCounted && result) || fallbackReply(score, context, replyErrorCode)
        }
      }
      score = recordProfessorReply(score, reply.messages)
      finished = { ...current, state: score.next, turns: [...current.turns, {
        id, text, pre: current.state, score, professor: reply.messages, replySource: reply.source, replyAudit: reply.audit, replyError, replyErrorCode,
        hintCounted, dialoguePhase: specialDialoguePhase(score.directive),
        replyContext: context && { currentPlayerMessage: context.currentPlayerMessage, historyRange: context.historyRange,
          memory: context.memory, narrative: context.narrative, special: specialReplyInput(context) },
      }], reviewStatus: score.next.outcome ? 'pending' : 'idle' }
      store.save(finished, token)
    } finally {
      store.release(game.id, token)
    }
    if (finished.reviewStatus === 'pending') startReview(finished)
    return res.json(view(finished))
  })

  app.post('/api/core/games/:id/review', (req, res) => {
    const game = find(req.params.id, res)
    if (!game) return
    if (archived(game)) return fail(res, 409, 'rules_archived', '舊版存檔保留原有回顧。')
    if (model.configurationError) return fail(res, 503, model.configurationError, modelMessage(model.configurationError))
    if (game.reviewStatus === 'fallback') startReview(game, true)
    return res.json(view(store.get(game.id)!))
  })

  app.get('/api/core/games/:id/debug', (req, res) => {
    if (!debug) return fail(res, 404, 'not_found', '開發者功能未啟用。')
    const game = find(req.params.id, res)
    if (!game) return
    const tasks = store.tasks(game.id)
    return res.json(sanitize({ ...game, ending: usesFlexibleRules(game.version) ? endingFor(game.state) : undefined,
      messages: messages(game, true), tasks, usage: taskTotals(tasks) }, secrets))
  })
  app.get('/api/core/games/:id/export', (req, res) => {
    const game = find(req.params.id, res)
    if (!game) return
    const tasks = store.tasks(game.id)
    res.attachment('core-' + game.id + '.json')
    return res.json(sanitize({ ...game, ending: usesFlexibleRules(game.version) ? endingFor(game.state) : undefined,
      messages: messages(game, true), recap: recap(game), tasks, usage: taskTotals(tasks) }, secrets))
  })

  return () => Promise.allSettled([...jobs])
}
