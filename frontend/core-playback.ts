/** Display already committed professor messages; never request or score a turn. */
const professorMessageIntervalMs = 1500

/** Local read/typing presentation only; callers start their API request immediately. */
export function scheduleProfessorRead(show: () => void) {
  const timer = setTimeout(show, 1000)
  return () => clearTimeout(timer)
}

export function playProfessorBatch(first: number, total: number, show: (count: number) => void, done: () => void) {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let count = first
  const next = () => {
    if (cancelled) return
    show(++count)
    if (count >= total) done()
    else timer = setTimeout(next, professorMessageIntervalMs)
  }
  if (first >= total) done()
  else timer = setTimeout(next, professorMessageIntervalMs)
  return () => { cancelled = true; clearTimeout(timer) }
}
