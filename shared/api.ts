import type { DraftProfile, MainAttributes } from './character.ts'
import type { PublicPlay } from './play.ts'

export type Step = 'profile' | 'attributes' | 'story' | 'lab' | 'chat' | 'ending'
export type GenerationStatus = 'draft' | 'generating' | 'failed' | 'approved'
export type GenerationStage = 'generate' | 'extract' | 'review'
export type ProviderKind = 'mock' | 'openai'
export type GenerationError =
  | 'timeout' | 'invalid_output' | 'invalid_evidence' | 'invalid_review'
  | 'output_limit' | 'refused' | 'review_failed' | 'unavailable' | 'interrupted' | 'budget'

export interface PublicGame {
  game_id: string
  entry?: 'core'
  schema_version: number
  player_profile: DraftProfile
  main_attributes: MainAttributes
  step: Step
  generation_status: GenerationStatus
  generation_stage: GenerationStage | null
  generation_error: GenerationError | null
  background_story: string | null
  background_provider: ProviderKind | null
  revision: number
  created_at: string
  updated_at: string
  play?: PublicPlay
}

export interface SaveSummary {
  game_id: string
  entry?: 'core'
  name: string
  step: Step
  generation_status: GenerationStatus
  updated_at: string
}

export interface DraftUpdate {
  revision: number
  player_profile: DraftProfile
  main_attributes: MainAttributes
  step: 'profile' | 'attributes'
}
