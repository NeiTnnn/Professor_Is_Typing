import { useEffect, useRef, useState } from 'react'
import type { DraftUpdate, PublicGame } from '../shared/api.ts'
import { mainAttributesSchema, draftProfileSchema } from '../shared/character.ts'
import { api } from './api.ts'

type Draft = Omit<DraftUpdate, 'revision'>
type Cache = { revision: number; draft: Draft; sent?: Draft }
const key = (id: string) => 'professor-draft-v1:' + id
const editable = (game: PublicGame) => game.generation_status === 'draft' || game.generation_status === 'failed'
const fromGame = (game: PublicGame): Draft => ({
  player_profile: game.player_profile,
  main_attributes: game.main_attributes,
  step: game.step === 'attributes' ? 'attributes' : 'profile',
})
const same = (first: Draft, second: Draft) => JSON.stringify(first) === JSON.stringify(second)
const valid = (draft: Draft) => draftProfileSchema.safeParse(draft.player_profile).success
  && mainAttributesSchema.safeParse(draft.main_attributes).success

function restored(game: PublicGame): Draft {
  const fallback = fromGame(game)
  if (!editable(game)) return fallback
  try {
    const raw = localStorage.getItem(key(game.game_id))
    if (!raw) return fallback
    const cache = JSON.parse(raw) as Cache
    const followsSavedWrite = cache.sent && game.revision === cache.revision + 1 && same(cache.sent, fallback)
    if ((cache.revision === game.revision || followsSavedWrite)
      && valid(cache.draft) && cache.draft.step === fallback.step) return cache.draft
  } catch { /* SQLite remains available when browser storage is disabled. */ }
  return fallback
}

function writeCache(id: string, value: Cache | null) {
  try {
    if (value) localStorage.setItem(key(id), JSON.stringify(value))
    else localStorage.removeItem(key(id))
  } catch { /* SQLite remains available when browser storage is disabled. */ }
}

export const forgetDraft = (id: string) => writeCache(id, null)

export function useDraft(initial: PublicGame) {
  const [game, setGame] = useState(initial)
  const [draft, setDraft] = useState(() => restored(initial))
  const [saveStatus, setSaveStatus] = useState<'saved' | 'pending' | 'error'>('saved')
  const gameRef = useRef(game)
  const draftRef = useRef(draft)
  const sent = useRef<Draft | undefined>(undefined)
  const queue = useRef<Promise<PublicGame>>(Promise.resolve(initial))

  function sync(next: PublicGame) {
    if (next.revision < gameRef.current.revision) return
    gameRef.current = next
    setGame(next)
    if (!editable(next)) writeCache(next.game_id, null)
  }

  function cache() {
    const current = gameRef.current
    const wanted = draftRef.current
    if (!editable(current) || !valid(wanted)) return
    writeCache(current.game_id, same(wanted, fromGame(current)) && !sent.current
      ? null : { revision: current.revision, draft: wanted, sent: sent.current })
  }

  function change(next: Draft) {
    draftRef.current = next
    setDraft(next)
    cache()
    setSaveStatus('pending')
  }

  function flush(step?: Draft['step']) {
    const next = queue.current.catch(() => gameRef.current).then(async () => {
      const current = gameRef.current
      if (!editable(current)) return current
      const wanted = step ? { ...draftRef.current, step } : draftRef.current
      if (!valid(wanted)) return current
      const payload = { ...wanted, player_profile: draftProfileSchema.parse(wanted.player_profile) }
      if (same(payload, fromGame(current))) {
        setSaveStatus('saved')
        return current
      }
      sent.current = payload
      cache()
      try {
        const saved = await api.save(current.game_id, { ...payload, revision: current.revision })
        if (step) {
          draftRef.current = { ...draftRef.current, step }
          setDraft(draftRef.current)
        }
        sync(saved)
        setSaveStatus(same(draftRef.current, wanted) || step ? 'saved' : 'pending')
        return saved
      } catch (error) {
        setSaveStatus('error')
        throw error
      } finally {
        sent.current = undefined
        cache()
      }
    })
    queue.current = next
    return next
  }

  useEffect(() => {
    if (!editable(game) || !valid(draft) || same(draft, fromGame(game))) return
    const timer = window.setTimeout(() => { void flush().catch(() => {}) }, 260)
    return () => window.clearTimeout(timer)
  }, [draft]) // A new draft schedules a save. Failed writes wait for user action.

  return { game, draft, saveStatus, change, flush, sync }
}
