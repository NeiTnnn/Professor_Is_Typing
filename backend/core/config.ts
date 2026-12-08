import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export const actionIds = ['B01', 'B02', 'B03', 'B04', 'B05', 'B06'] as const
export const statNames = ['anger', 'trust', 'pursuit'] as const
const node = z.enum(['N0', 'N1', 'N2', 'N3', 'N3.5', 'N3.6', 'N4', 'NF', 'NS1', 'NS2'])
const action = z.enum(actionIds)
const flag = z.enum(['meeting_resolved', 'report_resolved'])
const integer = z.number().int()
const weight = z.number().min(0).max(1)
const outcome = z.enum(['accepted', 'questioned', 'rejected'])
const vector = z.tuple([integer, integer, integer])
const effect = z.union([vector, z.object({ alias: z.string() })])
const table = z.union([z.object({ inherit: node }), z.record(z.string(), effect)])
const gate = z.object({ target: node, action, minWeight: weight, postAngerMax: integer })
const schema = z.object({
  specVersion: z.string(), levelId: z.string(), nodes: z.array(node),
  contextualRules: z.object({ version: z.literal('1.6.2'), inquiry: z.object({
    id: z.literal('B07'), effects: z.tuple([z.literal(0), z.literal(0), z.literal(0)]), maxAdditionalHintLevels: z.literal(1),
  }) }),
  narrativeBalance: z.object({ version: z.literal('1.6.3'), meetingWeightExclusive: weight,
    meetingAngerMax: integer, reasonAngerMax: integer, reconciliationAngerMax: integer,
    apologyBonusMax: integer.nonnegative() }),
  characterEffects: z.object({
    version: z.literal('1.6.1'), academicTradeoff: integer.positive(),
    resourcePursuitInterval: integer.positive(), resilienceAngerPerPoint: integer.positive(),
  }),
  deltaOrder: z.tuple([z.literal('anger'), z.literal('trust'), z.literal('pursuit')]),
  initial: z.object({ node, anger: integer, trust: integer, pursuit: integer, trustMin: integer, trustMax: integer,
    meeting_resolved: z.boolean(), report_resolved: z.boolean() }),
  bounds: z.object({ angerMin: integer, angerFailureAbove: integer, trust: z.tuple([integer, integer]),
    pursuit: z.tuple([integer, integer]), unresolvedPursuitMin: integer }),
  terminal: z.object({
    win: z.object({ pursuit: integer, meeting_resolved: z.literal(true), report_resolved: z.literal(true), target: node }),
    failure: z.object({ angerGreaterThan: integer, target: node, dialogue: z.string(), priorityBeforeWin: z.literal(true) }),
  }),
  classification: z.object({ minWeight: weight, oneSubtypePerAction: z.literal(true), B06Exclusive: z.literal(true),
    rounding: z.literal('nearest_ties_away_from_zero_after_weighted_sum') }),
  transitions: z.object({
    regression: z.literal(false), maxNormalAdvancesPerTurn: z.literal(1),
    N0: gate,
    N1: gate.extend({ subtype: z.string(), setFlag: flag }),
    N2: gate.extend({ subtype: z.string(), relevant: z.literal(true), explanationTarget: z.string(), postTrustMin: integer,
      resetRepetition: z.array(action) }),
    N3: z.object({ action, minWeight: weight, flagOutcomes: z.array(outcome), setFlag: flag,
      acceptedIfPursuitPositive: z.object({ target: node, resetAllRepetition: z.boolean(), resetSharedPenaltyStreak: z.boolean() }) }),
    'N3.5': z.object({ normalAdvance: z.literal(false), effectSource: node }),
  }),
  promise: z.object({
    deadlineDaysMin: z.number(), deadlineDaysMax: z.number(), evaluation: z.literal('pre_action'),
    priority: z.tuple([z.literal('accepted'), z.literal('questioned'), z.literal('rejected')]),
    accepted: z.object({ trustMin: integer, angerMax: integer }), questioned: z.object({ trustMin: integer, angerMax: integer }),
  }),
  repetition: z.object({
    mode: z.literal('consecutive_action_subtype'),
    eligibleActions: z.array(action), positiveMultipliers: z.array(weight).min(1),
    fourthAndLater: z.object({ positiveMultiplier: weight, extraAnger: integer }), retainNegativeEffects: z.literal(true),
    sharedPenalty: z.object({ initialMultiplier: integer.positive(), growthFactor: integer.positive() }),
  }),
  dialogue: z.object({
    emotionalAngerMin: integer,
    angerBands: z.array(z.object({ max: integer, style: z.enum(['calm', 'uneasy', 'stern', 'angry', 'furious']) })).min(1),
  }),
  feedback: z.object({ minChange: integer.positive(), strongChange: integer.positive(), maxPerTurn: integer.min(1).max(3) }),
  flexible: z.object({ maxTransitions: integer.min(1).max(6), finalNode: z.literal('N3.6'), noActionDeadlinePursuit: integer.negative(),
    special: z.object({ id: z.literal('S01'), probeNode: z.literal('NS1'), winNode: z.literal('NS2'), failedAnger: integer.positive(),
      wonPursuit: integer.nonnegative() }) }),
  effects: z.record(action, z.partialRecord(node, table)),
  provocationBalance: z.object({ version: z.string().min(1), effects: z.object({
    N0: vector, N1: vector, N2: vector, N3: vector, 'N3.5': vector,
  }) }).optional(),
})

export type Level = z.infer<typeof schema>
export type Node = z.infer<typeof node>
export type ActionId = z.infer<typeof action>
export type Vector = z.infer<typeof vector>
export type PromiseOutcome = z.infer<typeof outcome>
// Versions 1.2 and 1.3.1 share all per-turn rules with 1.4. Only new sessions use the new starting Anger.
export const rulesFamily = (version: string) => version === '1.3.1' ? '1.2' : version
export const contextualVersion = '1.6.2'
export const narrativeVersion = '1.6.3'
export const releaseVersion = '1.7.0'
export const usesReleaseRules = (version: string) => version === releaseVersion
export const usesNarrativeBalance = (version: string) => version === narrativeVersion || usesReleaseRules(version)
export const usesContextualRules = (version: string) => version === contextualVersion || usesNarrativeBalance(version)
export const usesCharacterEffects = (version: string) => version === '1.6.1' || usesContextualRules(version)
export const usesFlexibleRules = (version: string) => version === '1.5' || usesCharacterEffects(version)
export const supportsRules = (level: Level, version: string) => version === level.specVersion
  || (['1.4', '1.5'].includes(level.specVersion) && rulesFamily(version) === '1.2')
  || (level.specVersion === '1.5' && (version === '1.4' || usesCharacterEffects(version)))
export const usesSharedPenalty = (id: ActionId, subtype: string) =>
  (id === 'B05' && subtype === 'provocation') || (id === 'B06' && subtype === 'irrelevant')

export function loadLevel(root: string, file = 'LEVEL_01.json'): Level {
  const level = schema.parse(JSON.parse(readFileSync(join(root, 'specs', 'core_mvp', file), 'utf8')))
  if (level.terminal.failure.angerGreaterThan !== level.bounds.angerFailureAbove) {
    throw new Error('Inconsistent anger limit')
  }
  return level
}

function effectTable(level: Level, id: ActionId, nodeId: Node) {
  const group = level.effects[id]
  const entry = group[nodeId === 'N3.6' ? 'N3.5' : nodeId]
  const source = entry && 'inherit' in entry && typeof entry.inherit === 'string' ? group[entry.inherit] : entry
  if (!source || 'inherit' in source) throw new Error('Missing or invalid effect table')
  return source
}

export function effectSubtype(level: Level, id: ActionId, nodeId: Node, subtype: string) {
  const candidate = effectTable(level, id, nodeId)[subtype]
  return candidate && 'alias' in candidate ? candidate.alias : subtype
}

export function effectFor(level: Level, id: ActionId, nodeId: Node, subtype: string, provocationProfile?: Level['provocationBalance']) {
  if (id === 'B05' && subtype === 'provocation' && provocationProfile) {
    const node = nodeId === 'N3.6' ? 'N3.5' : nodeId
    if (!(node in provocationProfile.effects)) throw new Error('Missing provocation effect vector')
    return { key: subtype, value: provocationProfile.effects[node as keyof typeof provocationProfile.effects] }
  }
  if (id === 'B05' && usesSharedPenalty(id, subtype)) return effectFor(level, 'B06', nodeId, 'irrelevant')
  const source = effectTable(level, id, nodeId)
  const candidate = source[subtype]
  const key = candidate && 'alias' in candidate ? candidate.alias : subtype
  const value = source[key] ?? source.any
  if (!Array.isArray(value)) throw new Error('Missing or invalid effect vector')
  return { key, value }
}
