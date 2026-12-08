import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { rules } from './rules.ts'
import { ATTRIBUTES } from '../../shared/character.ts'
import type { AcquiredInformation, LabEntry } from '../../shared/play.ts'
import type { CharacterState } from '../state.ts'

const id = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/)
const line = z.string().trim().min(1).max(600)
const lines = z.array(line).min(1).max(20)
const score = z.number().int().min(rules.min).max(rules.max)
const terms = z.array(z.string().min(1).max(48)).min(1).max(30)
const reliability = z.enum(['verified', 'rumor', 'conditional', 'player_claim', 'professor_claim'])
const resourceDetail = z.enum(ATTRIBUTES.personalResources.hidden)

export const psychologySchema = z.strictObject({
  anger: score, trust: score, dissatisfaction: score, patience: score, pursuit: score, expectation: score, mental_energy: score,
})
export type Psychology = z.infer<typeof psychologySchema>

const information = z.strictObject({
  information_id: id, professor_id: id, title: line, content: line, source: line,
  information_type: z.enum(['evidence', 'tip', 'promise', 'record']), reliability,
  topic: z.enum(['secret', 'leverage', 'prior_promise', 'contradiction', 'pressure', 'evidence', 'practice']),
  unlock_condition: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('initial') }),
    z.strictObject({ kind: z.literal('resources'), minimum: z.number().int().min(1).max(10),
      detail: resourceDetail, detail_minimum: z.number().int().min(1).max(10) }),
    z.strictObject({ kind: z.literal('ask'), terms }),
    z.strictObject({ kind: z.literal('sealed') }),
  ]),
  related_fact_ids: z.array(id), related_event_ids: z.array(id),
  leverage: z.boolean(), aliases: terms,
})

const claim = z.strictObject({ id, text: line })
const responseLines = z.array(line).min(1).max(3)
const professorSchema = z.strictObject({
  schema_version: z.literal(2),
  status: z.enum(['draft', 'canonical']),
  labels: z.array(line),
  profile: z.strictObject({
    professor_id: id, name: line, gender: line, age: z.number().int().min(18).max(120),
    title: line, education: line, research: lines, career: lines, bio: line, avatar: z.string().min(1).max(12),
    laboratory: z.strictObject({
      name: line, theme: z.enum(['indigo', 'teal']), publications: lines, culture: line, members: lines,
      admissions: line, graduation: line, philosophy: line, contact: line,
    }),
  }),
  private_profile: z.strictObject({
    personality: line, values: lines, interests: lines, triggers: lines, weaknesses: lines,
    non_negotiables: lines, speech: line, attitude: line, ability_reactions: line,
    strategy_reactions: line, forgiveness: line,
  }),
  forum: z.array(z.strictObject({
    id, author: line, label: line, title: line, content: line, reliability,
  })).min(1).max(40),
  information: z.array(information).max(40),
  relationship: z.array(z.strictObject({
    id, familiarity_min: z.number().int().min(1).max(10), familiarity_max: z.number().int().min(1).max(10),
    experience: line, commitment: line, quoted_commitment: line, player_commitment: line, impression: line,
  })).min(1),
  entry_event_id: id,
  events: z.array(z.strictObject({
    event_id: id, title: line, background: line, happened: line, completed: line, mistake: line,
    professor_position: line, misunderstanding: line, prior_commitment: line,
    facts: z.array(claim).min(1), focus: z.array(claim).min(1),
    information_ids: z.array(id), evidence_ids: z.array(id),
    negotiation: z.strictObject({
      priority: z.enum(['accountability', 'coordination']), severity: score, pressure: score, promise_trust: score,
      condition: line, heightened_opening: line,
    }),
    initial: psychologySchema,
    opening: responseLines,
    replies: z.strictObject({
      continue: responseLines, doubt: responseLines, apology: responseLines, explain: responseLines, plan: responseLines,
      hostile: responseLines, question: responseLines, callback: responseLines, calmed: responseLines, deferred: responseLines,
      truce: responseLines, redirected: responseLines, reversal: responseLines, patience: responseLines,
      breakdown: responseLines, escalation: responseLines,
    }),
  })).min(1).max(20),
})

type ProfessorData = z.infer<typeof professorSchema>
export type Professor = Omit<ProfessorData, 'entry_event_id' | 'events'> & { event: ProfessorData['events'][number] }
export type Information = z.infer<typeof information>
export type Catalog = Map<string, Professor>
const unique = (values: string[]) => new Set(values).size === values.length

export function loadCatalog(directory: string): Catalog {
  const catalog: Catalog = new Map()
  for (const filename of readdirSync(directory).filter(name => name.endsWith('.json')).sort()) {
    const { events, entry_event_id, ...professor } = professorSchema.parse(JSON.parse(readFileSync(join(directory, filename), 'utf8')))
    const { profile } = professor
    const informationById = new Map(professor.information.map(item => [item.information_id, item]))
    const eventsById = new Map(events.map(event => [event.event_id, event]))
    const entry = eventsById.get(entry_event_id)
    const validEvents = events.every(event => unique(event.facts.map(item => item.id))
      && unique(event.focus.map(item => item.id))
      && event.information_ids.every(key => informationById.get(key)?.related_event_ids.includes(event.event_id))
      && event.evidence_ids.every(key => {
        const item = informationById.get(key)
        return item?.reliability === 'verified' && item.information_type === 'evidence' && event.information_ids.includes(key)
      })
      && event.opening.length >= 2)
    if (!entry || catalog.has(profile.professor_id) || informationById.size !== professor.information.length
      || eventsById.size !== events.length || !validEvents
      || !unique(professor.forum.map(item => item.id)) || !unique(professor.relationship.map(item => item.id))
      || professor.relationship.some(item => item.familiarity_min > item.familiarity_max)
      || !Array.from({ length: 10 }, (_, index) => index + 1).every(score =>
        professor.relationship.some(item => item.familiarity_min <= score && item.familiarity_max >= score))
      || (professor.status === 'draft' && !['draft', 'development fixture', 'non-canonical'].every(
        label => professor.labels.includes(label)))
      || !professor.information.every(item => item.professor_id === profile.professor_id
        && item.related_event_ids.every(key => eventsById.has(key))
        && item.related_fact_ids.every(key => item.related_event_ids.some(eventId =>
          eventsById.get(eventId)?.facts.some(fact => fact.id === key))))) {
      throw new Error('Invalid professor references or route coverage in ' + filename)
    }
    catalog.set(profile.professor_id, { ...professor, event: entry })
  }
  if (!catalog.size) throw new Error('Professor data directory is empty.')
  return catalog
}

export function initiallyAcquired(professor: Professor, game: CharacterState) {
  return professor.information.filter(({ unlock_condition: rule }) => rule.kind === 'initial' || (
    rule.kind === 'resources' && game.main_attributes.personalResources >= rule.minimum
      && (game.hidden_attributes?.personalResources[rule.detail] ?? 0) >= rule.detail_minimum
  )).map(item => item.information_id)
}

export function publicInformation(professor: Professor, acquired: string[]): AcquiredInformation[] {
  return professor.information.filter(item => acquired.includes(item.information_id)).map(item => ({
    information_id: item.information_id, professor_id: item.professor_id, title: item.title, content: item.content,
    source: item.source, information_type: item.information_type, reliability: item.reliability,
    acquired_status: 'acquired', related_fact_ids: item.related_fact_ids, related_event_ids: item.related_event_ids,
  }))
}

export function labEntry(professor: Professor, acquired: string[], read: boolean): LabEntry {
  return {
    professor: { ...professor.profile, status: professor.status }, forum_read: read,
    forum: professor.forum.map(({ id, author, label, title, content }) => ({ id, author, label, title, content })),
    information: publicInformation(professor, acquired),
  }
}

