export type CoreOutcome = 'win' | 'loss' | null
export type CoreProvider = 'mock' | 'openai'
export type CoreEmotion = 'calm' | 'uneasy' | 'stern' | 'angry' | 'furious'
export type CoreEnding = { id: 'E00' | 'E01' | 'E02' | 'E03'; title: string; description: string; story: string }
export type CoreFeedback = { mood: string[]; events: string[] }
export type CorePublicProfessor = {
  name: string
  avatar: string
  position: string
  introduction: string
  researchAreas: string[]
  researchSubfields: string[]
  publicBackground: string[]
  traits: string[]
  studentImpression: string
  openingEvent: string
  openingMessage?: string
  openingMessageCount?: number
}
export type CoreStatus = {
  provider: CoreProvider
  model: string
  mode: 'Real' | 'Mock'
  debug: boolean
  rules: string
  characterRules?: string
  error?: string
}
export type CoreReview = {
  result: Exclude<CoreOutcome, null>
  cause: string
  strategies: string[]
  effective: { turn: number; note: string }[]
  ineffective: { turn: number; note: string }[]
  changes: { turn: number; note: string }[]
  turningPoints: { turn: number; note: string }[]
  improvements: string[]
  narrative?: {
    playerTitle: string
    overallAssessment: string
    turnHighlights: { turnId: string; title: string; analysis: string }[]
    strengths: { title: string; analysis: string; turnIds: string[] }[]
    improvements: { title: string; analysis: string; turnIds: string[]; alternativeReply?: string }[]
    closingRemark: string
  }
  narrativeSource?: 'model' | 'repaired' | 'fallback'
  narrativeIssues?: string[]
}
export type CoreRecap = {
  initial: [number, number, number]
  final: [number, number, number]
  angerLimit: number
  closureReason?: 'explicit_confirmation' | 'natural_closing' | 'sufficient_apologies'
  apologyCount: number
  points: { turn: number; stats: [number, number, number] }[]
  turns: { id: string; turn: number; player: string; professor: string[];
    from: string; to: string; transitions: string[]; actions: { id: string; subtype?: string; weight: number }[];
    before: [number, number, number]; after: [number, number, number]; delta: [number, number, number];
    rawAnger?: number; bonus?: number; sharedFactor?: number; replySource: string }[]
}
export type CoreView = {
  id: string
  professor: string
  provider: CoreProvider
  turnCount: number
  rulesVersion: string
  readOnly: boolean
  emotion?: CoreEmotion
  assistanceSuggested?: boolean
  character?: { id: string; displayName: string }
  messages: { role: 'professor' | 'player'; text: string; feedback?: CoreFeedback }[]
  outcome: CoreOutcome
  ending?: CoreEnding
  reviewStatus: 'idle' | 'pending' | 'ready' | 'fallback'
  review: CoreReview | null
  recap?: CoreRecap
  reviewRetry: boolean
  replyError?: string
  reviewError?: string
}
