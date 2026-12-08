import { randomUUID } from 'node:crypto'
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import { exportFiles } from '../../shared/play.ts'
import { redactText } from '../llm/redact.ts'
import { publicGame } from '../state.ts'
import type { CharacterState } from '../state.ts'
import type { SaveStore } from '../store.ts'
import { initiallyAcquired, labEntry } from './catalog.ts'
import type { Catalog } from './catalog.ts'
import { playTurn, reviewGame, setupPlay } from './engine.ts'
import { makeExports } from './export.ts'
import { PlayFailure, taskRunner } from './runner.ts'
import type { PlayOptions } from './runner.ts'
import { initialPsychology } from './state.ts'
import type { PlayJob, PlayState } from './state.ts'

const base = '/api/games/:id'
const id = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/)
const action = { revision: z.number().int().nonnegative(), request_id: z.uuid() }
const select = z.strictObject({ ...action, professor_id: id })
const turn = z.strictObject({ ...action, text: z.string().trim().min(1).max(700), evidence_ids: z.array(id).max(6).default([]) })
const retry = z.strictObject(action)
const forum = z.strictObject({ revision: action.revision, professor_id: id })

export function mountPlay(app: Express, store: SaveStore, catalog: Catalog, options: PlayOptions,
  find: (request: Request, response: Response) => CharacterState | undefined,
  pending: Map<string, { controller: AbortController; job: Promise<void> }>) {
  const reject = (res: Response, status = 409, message = '存檔狀態已變動，請重新載入。') =>
    res.status(status).json({ code: status === 400 ? 'invalid_input' : 'conflict', message })
  async function execute(game: CharacterState, signal: AbortSignal) {
    const play = game.play!
    const job = play.job!
    try {
      const nextTurn = job.kind === 'turn' ? play.turns.length + 1 : null
      const runner = taskRunner(options, store, game.game_id, job.request_id, nextTurn,
        job.kind === 'turn' ? 4 : job.kind === 'setup' ? 2 : 1, signal)
      const next = job.kind === 'setup' ? await setupPlay(game, play, runner)
        : job.kind === 'turn' ? await playTurn(game, play, job, runner)
          : { ...play, review: await reviewGame(game, play, runner), job: null }
      if (signal.aborted) return
      if (job.kind === 'turn' && next.ending) {
        const reviewJob: PlayJob = { kind: 'review', request_id: randomUUID(), status: 'running', error: null }
        const saved = store.update(game, { step: 'ending', play: { ...next, job: reviewJob } })
        if (saved) await execute(saved, signal)
      } else {
        store.update(game, { step: next.ending ? 'ending' : 'chat', play: next })
      }
    } catch (failure) {
      if (signal.aborted) return
      const error = failure instanceof PlayFailure ? failure.code : 'unavailable'
      store.update(game, { play: { ...play, job: { ...job, status: 'failed', error } } })
    }
  }

  function start(res: Response, game: CharacterState, play: PlayState) {
    if (pending.has(game.game_id)) return reject(res)
    const saved = store.update(game, { play })
    if (!saved) return reject(res)
    const controller = new AbortController()
    const job = execute(saved, controller.signal)
    pending.set(game.game_id, { controller, job })
    void job.then(() => pending.delete(game.game_id), () => pending.delete(game.game_id))
    return res.status(202).json(publicGame(saved))
  }

  app.get(base + '/labs', (req, res) => {
    const game = find(req, res)
    if (!game) return
    if (!['lab', 'chat', 'ending'].includes(game.step)) return reject(res)
    if (game.play) return res.json([publicGame(game).play!.lab])
    return res.json([...catalog.values()].map(professor => labEntry(professor, initiallyAcquired(professor, game),
      game.read_forums?.includes(professor.profile.professor_id) ?? false)))
  })

  app.post(base + '/forum', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = forum.safeParse(req.body)
    if (!parsed.success || !catalog.has(parsed.data.professor_id) && game.play?.selected_professor_id !== parsed.data.professor_id) return reject(res, 400)
    const { professor_id, revision } = parsed.data
    if (game.read_forums?.includes(professor_id)) return res.json(publicGame(game))
    if (game.step !== 'lab' || game.play || game.revision !== revision) return reject(res)
    const updated = store.update(game, { read_forums: [...(game.read_forums ?? []), professor_id] })
    return updated ? res.json(publicGame(updated)) : reject(res)
  })

  app.post(base + '/select', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = select.safeParse(req.body)
    if (!parsed.success) return reject(res, 400)
    const { professor_id, request_id, revision } = parsed.data
    if (game.play) return game.play.selected_professor_id === professor_id ? res.json(publicGame(game)) : reject(res)
    const professor = catalog.get(professor_id)
    if (!professor) return reject(res, 400, '找不到這間實驗室。')
    if (game.step !== 'lab' || !game.hidden_attributes || game.revision !== revision) return reject(res)
    const initial = initialPsychology(professor, game.main_attributes.familiarity, game.hidden_attributes.familiarity['過往信用'])
    const play: PlayState = {
      version: 2, selected_professor_id: professor_id, professor, acquired: initiallyAcquired(professor, game),
      relationship: null, event: null, initial_psychological: initial, psychological: initial,
      evidence_used: [], messages: [], turns: [], ending: null, review: null,
      memory: { summary: '', summarized_through: 0, promises: [], professor_promises: [], player_claims: [],
        world_fact_ids: [], professor_beliefs: [], contradictions: [] },
      job: { kind: 'setup', request_id, status: 'running', error: null },
    }
    return start(res, game, play)
  })

  app.post(base + '/turn', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = turn.safeParse(req.body)
    if (!parsed.success) return reject(res, 400, '請輸入 1 至 700 字。可引用已取得的情報。')
    const { play } = game
    const { request_id, revision, text, evidence_ids } = parsed.data
    if (play?.turns.some(item => item.request_id === request_id) || (play?.job?.kind === 'turn' && play.job.request_id === request_id)) {
      return res.json(publicGame(game))
    }
    if (!play || game.step !== 'chat' || play.job || game.revision !== revision) return reject(res)
    if (!evidence_ids.every(id => play.acquired.includes(id))) return reject(res, 400, '請引用已取得的情報。')
    return start(res, game, { ...play, job: { kind: 'turn', request_id, text: redactText(text, options.secrets),
      evidence_ids: [...new Set(evidence_ids)], time: new Date().toISOString(), status: 'running', error: null } })
  })

  app.post(base + '/retry', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const parsed = retry.safeParse(req.body)
    if (!parsed.success) return reject(res, 400)
    const { play } = game
    if (!play?.job || play.job.request_id !== parsed.data.request_id) return reject(res)
    if (play.job.status === 'running') return res.json(publicGame(game))
    if (game.revision !== parsed.data.revision) return reject(res)
    return start(res, game, { ...play, job: { ...play.job, status: 'running', error: null } })
  })

  app.get(base + '/export/:file', (req, res) => {
    const game = find(req, res)
    if (!game) return
    const file = exportFiles.find(name => name === req.params.file)
    if (!file || !game.play?.ending) return reject(res, 404, '完成遊戲後可下載紀錄。')
    res.attachment(file).type(file.endsWith('.md') || file.endsWith('.jsonl') ? 'text' : 'application/json')
      .send(makeExports(game, store, false, options.secrets)[file])
  })
}

