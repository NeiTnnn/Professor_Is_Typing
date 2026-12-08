export const endingRevealDelayMs = 2000

/** The final batch is committed before this is called. Paint it and scroll synchronously,
 * then begin the reading delay. Cancelling covers both paints and the pending timeout. */
export function scheduleEndingReveal(displayed: () => void, reveal: () => void) {
  let cancelled = false
  let secondFrame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const firstFrame = requestAnimationFrame(() => {
    secondFrame = requestAnimationFrame(() => {
      if (cancelled) return
      displayed()
      timer = setTimeout(() => { if (!cancelled) reveal() }, endingRevealDelayMs)
    })
  })
  return () => {
    cancelled = true
    cancelAnimationFrame(firstFrame)
    cancelAnimationFrame(secondFrame)
    clearTimeout(timer)
  }
}
