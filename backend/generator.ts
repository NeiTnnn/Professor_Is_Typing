import { createHash } from 'node:crypto'
import { ATTRIBUTE_KEYS, ATTRIBUTES, POINTS, mainAttributesSchema } from '../shared/character.ts'
import type { MainAttributes } from '../shared/character.ts'
import type { HiddenAttributes } from './state.ts'

export const GENERATOR_VERSION = '1'

function randomStream(seed: string) {
  let state = createHash('sha256').update(seed).digest().readUInt32LE(0)
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  }
}

export function generateHidden(seed: string, input: MainAttributes): HiddenAttributes {
  const values = mainAttributesSchema.parse(input)
  const result = {} as HiddenAttributes
  for (const key of ATTRIBUTE_KEYS) {
    const names = [...ATTRIBUTES[key].hidden]
    const random = randomStream(JSON.stringify([GENERATOR_VERSION, seed, key, values[key]]))
    for (let index = names.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1))
      ;[names[index], names[other]] = [names[other], names[index]]
    }
    let remaining = names.length * values[key]
    result[key] = Object.fromEntries(names.map((name, index) => {
      const after = names.length - index - 1
      const minimum = Math.max(POINTS.hiddenMin, remaining - after * POINTS.hiddenMax)
      const maximum = Math.min(POINTS.hiddenMax, remaining - after * POINTS.hiddenMin)
      const next = minimum + Math.floor(random() * (maximum - minimum + 1))
      remaining -= next
      return [name, next]
    }))
  }
  return result
}
