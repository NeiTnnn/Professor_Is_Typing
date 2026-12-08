import { EVIDENCE_LENGTH, coreFactCategories, coreFactsSchema, factCategories, factsSchema } from './schemas.ts'
import type { CoreFactSelections, FactSelections } from './schemas.ts'

export interface StorySource {
  id: number
  text: string
}

const sentenceSegmenter = new Intl.Segmenter('zh-TW', { granularity: 'sentence' })

export function storySentences(story: string): StorySource[] {
  const sentences = story.split(/\n\s*\n/u).flatMap(paragraph =>
    Array.from(sentenceSegmenter.segment(paragraph), ({ segment }) => segment.trim()))
  return sentences.filter(sentence => sentence.length >= EVIDENCE_LENGTH.min)
    .map((text, index) => ({ id: index + 1, text }))
}

export function storySources(story: string): StorySource[] {
  const sources: StorySource[] = []
  for (const paragraph of story.split(/\n\s*\n/u)) {
    let remaining = paragraph.trim()
    while (remaining) {
      let end = Math.min(EVIDENCE_LENGTH.max, remaining.length)
      if (end < remaining.length) {
        const boundaries = [...remaining.slice(0, end).matchAll(/[。！？；\n]/gu)]
        const boundary = boundaries.at(-1)?.index
        if (boundary !== undefined && boundary + 1 >= EVIDENCE_LENGTH.min) end = boundary + 1
        if (/[\uD800-\uDBFF]/u.test(remaining[end - 1])) end--
      }
      sources.push({ id: sources.length + 1, text: remaining.slice(0, end).trim() })
      remaining = remaining.slice(end).trimStart()
    }
  }
  return sources
}

export function resolveEvidence(selections: FactSelections | CoreFactSelections, sources: StorySource[], core = false) {
  const sourceText = new Map(sources.map(source => [source.id, source.text]))
  const categories = core ? coreFactCategories : factCategories
  return (core ? coreFactsSchema : factsSchema).safeParse({
    facts: categories.flatMap(category => [...new Set((selections.facts as Record<string, number[]>)[category])].map(id => {
      const sentence = sourceText.get(id)
      return { category, fact: sentence, evidence: sentence }
    })),
  })
}
