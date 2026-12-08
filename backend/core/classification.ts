import { z } from 'zod'

const common = {
  weight: z.number().nonnegative(),
  description: z.string().trim().min(1).max(120).nullable().optional(),
}
export const actionSchema = z.discriminatedUnion('id', [
  z.strictObject({ ...common, id: z.literal('B01'), subtype: z.enum(['general', 'meeting', 'lateReport']) }),
  z.strictObject({ ...common, id: z.literal('B02'), subtype: z.enum(['reasonable', 'vague', 'contradictory']),
    relevant: z.boolean(), target: z.enum(['lateReport', 'meeting', 'other']) }),
  z.strictObject({ ...common, id: z.literal('B03'), subtype: z.enum(['natural', 'excessive']) }),
  z.strictObject({ ...common, id: z.literal('B04'), subtype: z.enum(['reasonable', 'vague', 'unreasonable']),
    deadlineDays: z.number().nonnegative().nullable().optional() }),
  z.strictObject({ ...common, id: z.literal('B05'), subtype: z.enum(['provocation', 'directInsult']) }),
  z.strictObject({ ...common, id: z.literal('B06'), subtype: z.literal('irrelevant') }),
])
export const classificationSchema = z.strictObject({ actions: z.array(actionSchema).min(1).max(6) })
export type Action = z.infer<typeof actionSchema>
export type Classification = z.infer<typeof classificationSchema>
export class InvalidClassification extends Error {}
export const epsilon = 1e-12
export const effectiveSubtype = (action: Action) =>
  action.id === 'B02' && action.subtype === 'reasonable' && !action.relevant ? 'vague' : action.subtype

export function validate(raw: unknown) {
  const result = classificationSchema.safeParse(raw)
  if (!result.success) throw new InvalidClassification('Malformed classification')
  const { actions } = result.data
  const ids = new Set(actions.map(action => action.id))
  if (ids.size !== actions.length || (ids.has('B06') && ids.size !== 1) || !actions.some(action => action.weight > 0)) {
    throw new InvalidClassification('Invalid combination')
  }
  return result.data
}

export function normalize(actions: Action[], minWeight: number) {
  const ordered = actions.filter(action => action.weight > 0).sort((a, b) => a.id.localeCompare(b.id))
  const largest = [...ordered].sort((a, b) => b.weight - a.weight)[0]
  // Scale before summing so even the largest finite weights remain valid.
  const scaled = ordered.map(action => ({ ...action, weight: action.weight / largest.weight }))
  const sum = scaled.reduce((total, action) => total + action.weight, 0)
  const retained = scaled.filter(action => action.weight / sum + epsilon >= minWeight)
  if (!retained.length) return [{ ...largest, weight: 1 }]
  const retainedSum = retained.reduce((total, action) => total + action.weight, 0)
  return retained.map(action => ({ ...action, weight: action.weight / retainedSum }))
}
