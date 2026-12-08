export interface ProfessorPublic {
  professor_id: string
  name: string
  gender: string
  age: number
  title: string
  education: string
  research: string[]
  career: string[]
  bio: string
  avatar: string
  laboratory: {
    name: string; theme: 'indigo' | 'teal'; publications: string[]; culture: string; members: string[]
    admissions: string; graduation: string; philosophy: string; contact: string
  }
  status: 'draft' | 'canonical'
}

export interface ForumPost {
  id: string
  author: string
  label: string
  title: string
  content: string
}

export interface AcquiredInformation {
  information_id: string
  professor_id: string
  title: string
  content: string
  source: string
  information_type: 'evidence' | 'tip' | 'promise' | 'record'
  reliability: 'verified' | 'rumor' | 'conditional' | 'player_claim' | 'professor_claim'
  acquired_status: 'acquired'
  related_fact_ids: string[]
  related_event_ids: string[]
}

export interface LabEntry {
  professor: ProfessorPublic
  forum: ForumPost[]
  information: AcquiredInformation[]
  forum_read: boolean
}

export interface Message {
  id: string
  speaker: 'player' | 'professor'
  text: string
  time: string
  evidence_ids: string[]
}

export interface Relationship {
  story: string
  experiences: string[]
  impression: string
  promises: string[]
  professor_knows: string[]
  player_knows: string[]
}

export interface Briefing {
  event_id: string
  title: string
  background: string
  happened: string
  completed: string
  mistake: string
  professor_position: string
  prior_commitment: string
  focus: string
}

export const endingLabels = {
  calmed: '完全平息', deferred: '暫時交差', truce: '有條件休戰', redirected: '成功轉移',
  escalation: '教授升高處理層級',
  explanation: '合理解釋', redemption: '戴罪立功', reversal: '反客為主', agreement: '達成協議',
  patience: '教授失去耐心', breakdown: '談判破裂', exhausted: '精神值耗盡', stalled: '對話長時間無法取得進展',
} as const
export type Ending = keyof typeof endingLabels

export interface ReviewNote {
  message_id: string
  comment: string
}

export interface GameReview {
  title: string
  summary: string
  strategies: string[]
  best: ReviewNote | null
  riskiest: ReviewNote | null
  evidence: string[]
  missed: string[]
  impression: string
  joke: string
}

export interface PendingPromise {
  message_id: string
  text: string
  made_at: string
  action: string | null
  deadline: string | null
  credibility: 'vague' | 'doubtful' | 'credible'
  accepted: boolean
  conditions: string | null
}

export interface SurvivalSummary {
  mood: string
  dissatisfaction: string
  pursuit: 'continues' | 'paused' | 'dropped'
  accepted_explanation: boolean
  conditions: string | null
  belief_summary: 'believed' | 'doubted' | 'mixed' | 'undecided'
  promises: PendingPromise[]
}

export interface PublicPlay {
  selected_professor_id: string
  lab: LabEntry
  relationship: Relationship | null
  event: Briefing | null
  messages: Message[]
  mental_energy: number | null
  effective_turns: number
  max_turns: number
  job: {
    kind: 'setup' | 'turn' | 'review'
    status: 'running' | 'failed'
    request_id: string
    player_message: string | null
    error: string | null
  } | null
  ending: { code: Ending; turn: number; reason: string } | null
  review: GameReview | null
  survival: SurvivalSummary | null
  changes: { turn: number; anger: string; trust: string; dissatisfaction: string; pursuit: string | null; mental_energy: number }[]
}

export const exportFiles = ['final-state.json', 'conversation.md', 'event-history.json',
  'final-review.md', 'llm-task-log.jsonl', 'usage-summary.json'] as const
export type ExportFile = typeof exportFiles[number]

