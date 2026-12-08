import { z } from 'zod'

export const factCategories = [
  'academic_experience', 'academic_strengths', 'academic_weaknesses',
  'financial_resources', 'academic_connections', 'student_connections',
  'external_opportunities', 'personal_limitations', 'psychological_traits',
] as const
export const coreFactCategories = [...factCategories, 'research_motivation', 'professor_choice',
  'cross_discipline_motivation', 'professor_relationship'] as const

export const storySchema = z.strictObject({ story: z.string().trim().min(120).max(3000) })
export const BACKGROUND_LENGTH = {
  min: 450, max: 650, paragraphs: { background_resources: 255, theory_practice: 155, research_efficiency: 240 },
} as const
const storyParagraph = (max: number) => z.string().trim().min(20).max(max)
export const generatedStorySchema = z.strictObject({
  background_resources: storyParagraph(BACKGROUND_LENGTH.paragraphs.background_resources),
  theory_practice: storyParagraph(BACKGROUND_LENGTH.paragraphs.theory_practice),
  research_efficiency: storyParagraph(BACKGROUND_LENGTH.paragraphs.research_efficiency),
})
export const coreGeneratedStorySchema = z.strictObject({
  background_resources: storyParagraph(255), theory_practice: storyParagraph(225),
  research_efficiency: storyParagraph(225),
})
export type GeneratedStory = z.infer<typeof generatedStorySchema>

export function renderGeneratedStory(sections: GeneratedStory) {
  return [sections.background_resources, sections.theory_practice, sections.research_efficiency]
    .map(paragraph => paragraph.replace(/(?:\\r\\n|\\[rn]|[\r\n\u2028\u2029])+/gu, ' ').trim())
    .join('\n\n')
}

export function countStoryCharacters(story: string) {
  return [...story.replace(/\s/gu, '')].length
}

export const EVIDENCE_LENGTH = { min: 8, max: 360 } as const
const factFields = { category: z.enum(coreFactCategories), fact: z.string().trim().min(4).max(EVIDENCE_LENGTH.max) }
const hasEveryCategory = (output: { facts: { category: string }[] }) =>
  factCategories.every(category => output.facts.some(fact => fact.category === category))
const coverageMessage = 'Every fact category must be grounded in the story'

export const factsSchema = z.strictObject({
  facts: z.array(z.strictObject({
    ...factFields,
    evidence: z.string().trim().min(EVIDENCE_LENGTH.min).max(EVIDENCE_LENGTH.max),
  })).min(factCategories.length).max(27),
}).refine(hasEveryCategory, coverageMessage)
export const coreFactsSchema = z.strictObject({ facts: z.array(z.strictObject({
  ...factFields, evidence: z.string().trim().min(EVIDENCE_LENGTH.min).max(EVIDENCE_LENGTH.max),
})).max(39) })
const selectionGroup = z.array(z.number().int().min(1)).min(1).max(3)
const selectionGroups = Object.fromEntries(factCategories.map(category => [category, selectionGroup])) as
  Record<(typeof factCategories)[number], typeof selectionGroup>
export const selectionsSchema = z.strictObject({ facts: z.strictObject(selectionGroups) })
export const coreSelectionsSchema = z.strictObject({ facts: z.strictObject(Object.fromEntries(coreFactCategories.map(category =>
  [category, z.array(z.number().int().min(1)).max(3)])) as Record<(typeof coreFactCategories)[number], z.ZodArray<z.ZodNumber>>) })
export type CoreFactSelections = z.infer<typeof coreSelectionsSchema>

const reviewReference = z.number().int().min(1)
const reviewQuote = z.string().trim().min(4).max(100)
const reviewFeedback = {
  detail: z.string().trim().min(1).max(400),
  revision_instruction: z.string().trim().min(1).max(400),
  quote: reviewQuote,
}
export const reviewSchema = z.strictObject({
  decision: z.union([
    z.strictObject({ verdict: z.enum(['accept']) }),
    z.strictObject({ verdict: z.enum(['repair_fact']), fact_id: reviewReference, ...reviewFeedback }),
    z.strictObject({
      verdict: z.enum(['repair_story']),
      code: z.enum([
        'profile_conflict', 'story_contradiction', 'attribute_conflict',
        'missing_required_trait', 'premature_professor', 'score_disclosure',
      ]),
      source_id: reviewReference,
      profile_field: z.enum(['name', 'nickname', 'field', 'degree', 'gender', 'age', 'motivation', 'description']).nullable(),
      comparison_quote: reviewQuote.nullable(),
      ...reviewFeedback,
    }),
  ]),
})

export type BackgroundFacts = z.infer<typeof factsSchema>
export type FactSelections = z.infer<typeof selectionsSchema>
export type ReviewDecision = z.infer<typeof reviewSchema>['decision']
