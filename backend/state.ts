import type { PublicGame } from '../shared/api.ts'
import type { AttributeKey } from '../shared/character.ts'
import type { BackgroundFacts } from './llm/schemas.ts'
import { publicPlay } from './play/state.ts'
import type { PlayState } from './play/state.ts'

export type HiddenAttributes = Record<AttributeKey, Record<string, number>>

export interface CharacterState extends Omit<PublicGame, 'play'> {
  random_seed: string
  generator_version: string
  hidden_attributes: HiddenAttributes | null
  background_facts: BackgroundFacts | null
  last_generation_request: string | null
  read_forums?: string[]
  play?: PlayState
}

export function publicGame(state: CharacterState): PublicGame {
  return {
    game_id: state.game_id, schema_version: state.schema_version,
    ...(state.entry && { entry: state.entry }),
    player_profile: state.player_profile, main_attributes: state.main_attributes, step: state.step,
    generation_status: state.generation_status, generation_stage: state.generation_stage,
    generation_error: state.generation_error, background_story: state.background_story,
    background_provider: state.background_provider, revision: state.revision,
    created_at: state.created_at, updated_at: state.updated_at,
    ...(state.play ? { play: publicPlay(state) } : {}),
  }
}
