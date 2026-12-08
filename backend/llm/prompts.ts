import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GenerationStage } from '../../shared/api.ts'
import type { PromptSet } from './provider.ts'

export function loadPrompts(directory: string): PromptSet
export function loadPrompts<T extends GenerationStage>(directory: string, tasks: readonly T[]): Pick<PromptSet, T>
export function loadPrompts(directory: string, tasks: readonly GenerationStage[] = ['generate', 'extract', 'review']): Partial<PromptSet> {
  return Object.fromEntries(tasks.map(task => {
    const [header, ...lines] = readFileSync(join(directory, task + '.md'), 'utf8').trim().split(/\r?\n/)
    const version = /^version: (\d+\.\d+\.\d+)$/.exec(header)?.[1]
    if (!version) throw new Error('Missing prompt version for ' + task)
    return [task, { version, text: lines.join('\n').trim() }]
  }))
}
