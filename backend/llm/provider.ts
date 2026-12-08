import type { GenerationError, GenerationStage, ProviderKind } from '../../shared/api.ts'
import type { CorePublicProfessor } from '../../shared/core.ts'
import type { MainAttributes, PlayerProfile } from '../../shared/character.ts'
import type { HiddenAttributes } from '../state.ts'
import type { StorySource } from './evidence.ts'
import type { BackgroundFacts } from './schemas.ts'

export interface RoleInput {
  player_profile: PlayerProfile
  main_attributes: MainAttributes
  hidden_attributes: HiddenAttributes
  professor?: Omit<CorePublicProfessor, 'openingEvent'>
}

export interface BackgroundRole {
  player_profile: Omit<PlayerProfile, 'name'> & { name?: string }
  main_attributes: Omit<MainAttributes, 'familiarity'> & Partial<Pick<MainAttributes, 'familiarity'>>
  hidden_attributes: Omit<HiddenAttributes, 'familiarity'> & Partial<Pick<HiddenAttributes, 'familiarity'>>
  professor?: Omit<CorePublicProfessor, 'openingEvent'>
}

export type TaskInput =
  | { task: 'generate'; role: BackgroundRole; revision_instructions: string[]; previous_story?: string }
  | { task: 'extract'; story: string; sources: StorySource[]; revision_instructions: string[]; core?: boolean;
      professor?: Omit<CorePublicProfessor, 'openingEvent'> }
  | { task: 'review'; role: BackgroundRole; story: string; sources: StorySource[]; facts: BackgroundFacts }

export interface ProviderRequest {
  input: TaskInput
  prompt: string
  schema: Record<string, unknown>
  signal: AbortSignal
  outputLimit?: number
  tracking?: { gameId: string; requestId: string; attempt: number }
}

export interface ProviderResult {
  output: unknown
  failure?: Extract<GenerationError, 'output_limit' | 'refused' | 'unavailable'>
  usage?: { input: number; output: number; total: number; reasoning?: number; cached?: number }
  model?: string
}

export interface LlmProvider {
  kind: ProviderKind
  model: string
  maxOutputTokens?: number
  run(request: ProviderRequest): Promise<ProviderResult>
}

export type PromptSet = Record<GenerationStage, { version: string; text: string }>
