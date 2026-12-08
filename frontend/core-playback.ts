/** Display already committed professor messages; never request or score a turn. */
export function playProfessorBatch(first: number, total: number, show: (count: number) => void, done: () => void) {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let count = first
  const next = () => {
    if (cancelled) return
    show(++count)
    if (count >= total) done()
    else timer = setTimeout(next, 460)
  }
  if (first >= total) done()
  else timer = setTimeout(next, 460)
  return () => { cancelled = true; clearTimeout(timer) }
}
