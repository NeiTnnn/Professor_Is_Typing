import type { Node, Vector } from './config.ts'
import type { Action } from './classification.ts'
import type { SemanticMemory } from './semantics.ts'
import type { ConversationMemory } from './conversation.ts'

export type SpecialState = { status: 'untriggered' | 'probing' | 'locked' | 'succeeded';
  previousNode?: Node; triggerTurn?: string; triggerText?: string; verifiedTurn?: string }
export type ActionCredit = {
  id: string; turnId: string; turn: number; node: Node; action: Action; factor: number; penalty: number; paid: Vector
}
export type Settlement = {
  event: 'meeting' | 'reason' | 'deadline'; informationId: string; sourceTurn: number; sourceTurnId: string;
  action?: Action; actionId?: string; weight?: number; factor?: number;
  paid: Vector; target: Vector; difference: Vector; settled: true; kind: 'action_difference' | 'knowledge_only' | 'deadline_event'
}
export type Progression = {
  responsibility: boolean
  reason: 'unknown' | 'provided' | 'recognized'
  deadline: 'unknown' | 'proposed' | 'questioned' | 'accepted'
  finalConfirmed: boolean
  memory: SemanticMemory
  conversation?: ConversationMemory
  credits: ActionCredit[]
  settlements: Settlement[]
  special: SpecialState
}
export const freshProgress = (): Progression => ({ responsibility: false, reason: 'unknown', deadline: 'unknown',
  finalConfirmed: false, memory: {}, credits: [], settlements: [], special: { status: 'untriggered' } })
