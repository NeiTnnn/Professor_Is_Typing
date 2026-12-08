import { effectFor, effectSubtype, usesCharacterEffects, usesSharedPenalty } from './config.ts'
import { POINTS } from '../../shared/character.ts'
import type { Level, PromiseOutcome, Vector } from './config.ts'
import { effectiveSubtype, epsilon } from './classification.ts'
import type { Action } from './classification.ts'
import type { State } from './engine.ts'

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const atLeast = (value: number | undefined, minimum: number) => value !== undefined && value + epsilon >= minimum
export const round = (value: number) => Math.sign(value) * Math.floor(Math.abs(value) + 0.5 + epsilon) || 0
export const mapVector = (value: Vector, map: (n: number, i: number) => number): Vector =>
  [map(value[0], 0), map(value[1], 1), map(value[2], 2)]
export const addVector = (a: Vector, b: Vector) => mapVector(a, (value, index) => value + b[index])
export const subtractVector = (a: Vector, b: Vector) => mapVector(a, (value, index) => value - b[index])

export function angerFailureLimit(state: State, level: Level) {
  const base = level.terminal.failure.angerGreaterThan
  if (!usesCharacterEffects(state.rulesVersion)) return base
  const points = ((state.angerLimit ?? NaN) - base) / level.characterEffects.resilienceAngerPerPoint
  if (!Number.isInteger(points) || points < POINTS.min || points > POINTS.max) throw new Error('Invalid saved anger limit')
  return state.angerLimit!
}

export function applyRounded(stats: Vector, delta: Vector, level: Level): Vector {
  return [Math.max(level.bounds.angerMin, stats[0] + delta[0]), clamp(stats[1] + delta[1], ...level.bounds.trust),
    clamp(stats[2] + delta[2], ...level.bounds.pursuit)]
}

function promiseSubtype(level: Level, action: Extract<Action, { id: 'B04' }>) {
  if (action.subtype !== 'reasonable') return action.subtype
  if (action.deadlineDays == null) return 'vague'
  return action.deadlineDays < level.promise.deadlineDaysMin || action.deadlineDays > level.promise.deadlineDaysMax
    ? 'unreasonable' : 'reasonable'
}

export function promiseOutcome(stats: Vector, level: Level): PromiseOutcome {
  const [anger, trust] = stats
  for (const outcome of level.promise.priority) {
    if (outcome === 'rejected') return outcome
    const limits = level.promise[outcome]
    if (trust >= limits.trustMin && anger <= limits.angerMax) return outcome
  }
  throw new Error('No promise outcome configured')
}

const isBenefit = (value: number, index: number) => index === 1 ? value > 0 : value < 0
export type CounterReset = { reason: 'not_used' | 'enter_n3' | 'enter_n35'; keys: string[] }
export const scoreVector = (base: Vector, factor: number, penalty: number, shared = false) =>
  mapVector(base, (value, index) => shared ? value * factor : value * (isBenefit(value, index) ? factor : 1) + (index === 0 ? penalty : 0))

export function scoreActions(state: State, actions: Action[], level: Level) {
  const counters: State['counters'] = {}
  const sharedPenaltyUsed = actions.some(action => usesSharedPenalty(action.id, action.subtype))
  const streak = sharedPenaltyUsed ? state.streak + 1 : 0
  const repetition = level.repetition
  const { initialMultiplier, growthFactor } = repetition.sharedPenalty
  const streakMultiplier = streak ? Math.min(2 ** 40, initialMultiplier * growthFactor ** (streak - 1)) : 1
  const traces = actions.map(action => {
    const subtype = action.id === 'B04' ? promiseSubtype(level, action)
      : action.id === 'B01' ? effectSubtype(level, action.id, state.node, action.subtype) : effectiveSubtype(action)
    const key = action.id + '_' + subtype
    const eligible = repetition.eligibleActions.includes(action.id)
    const sharedPenalty = usesSharedPenalty(action.id, subtype)
    const count = sharedPenalty ? streak : eligible ? (state.counters[key] ?? 0) + 1 : 0
    if (eligible) counters[key] = count
    const resolved = action.id === 'B04' && subtype === 'reasonable' && state.node === 'N3' ? promiseOutcome(state.stats, level) : subtype
    const { value: base } = effectFor(level, action.id, state.node, resolved, state.provocationProfile)
    const canDecay = eligible && base.some(isBenefit)
    const penalty = canDecay && count > repetition.positiveMultipliers.length ? repetition.fourthAndLater.extraAnger : 0
    const factor = sharedPenalty ? streakMultiplier : canDecay
      ? repetition.positiveMultipliers[count - 1] ?? repetition.fourthAndLater.positiveMultiplier : 1
    const adjusted = scoreVector(base, factor, penalty, sharedPenalty)
    return { action, key, subtype, resolved, base, adjusted, count, factor, penalty, sharedPenalty }
  })
  const missing = Object.keys(state.counters).filter(key => !(key in counters))
  if (state.streak && !streak) missing.push('provocation_or_irrelevant')
  const resets: CounterReset[] = missing.length ? [{ reason: 'not_used', keys: missing }] : []
  const weighted = traces.reduce<Vector>((sum, trace) => mapVector(sum, (value, index) => value + trace.adjusted[index] * trace.action.weight), [0, 0, 0])
  const rounded = mapVector(weighted, round)
  const stats = applyRounded(state.stats, rounded, level)
  return { traces, counters, streak, resets, stats, weighted, rounded,
    sharedPenalty: { used: sharedPenaltyUsed, count: streak, factor: streakMultiplier, postCount: streak } }
}
