/** Presentation only: never write these slices back into the approved character. */
export function backgroundSections(original: string | null) {
  const full = original ?? ''
  const paragraphs = full.split(/\r?\n[\t ]*\r?\n(?:[\t ]*\r?\n)*/u).filter(paragraph => paragraph.trim())
  if (paragraphs.length === 3 && paragraphs.every(paragraph => paragraph.trim())) {
    return { personal: paragraphs[0], choice: paragraphs[1], relationship: paragraphs[2], legacy: false }
  }
  // Older free-form backgrounds have no reliable section boundaries. Keep them intact.
  return { personal: full, choice: null, relationship: null, legacy: Boolean(full) }
}
