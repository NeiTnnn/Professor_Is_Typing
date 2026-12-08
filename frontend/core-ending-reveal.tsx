import { useEffect, useId, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { CoreEnding } from '../shared/core.ts'
import './core-ending-reveal.css'

// Presentation labels only. The server's formal ending supplies the title and description.
export const endingPresentation = {
  E01: { type: '關係修復', english: 'RECONCILIATION', accent: 'var(--game-ending-reconciliation)' },
  E00: { type: '挑戰失敗', english: 'BROKEN RELATIONSHIP', accent: 'var(--game-danger)' },
  E02: { type: '特殊結局', english: 'TURNING THE TABLES', accent: 'var(--game-ending-secret)' },
  E03: { type: '主動離開', english: 'VOLUNTARY DEPARTURE', accent: 'var(--game-ending-departure)' },
} as const

function EndingIcon({ id }: { id: CoreEnding['id'] }) {
  return <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {id === 'E01' ? <><path d="M24 37V22m0 9C12 31 10 22 11 16c9 0 13 5 13 15Zm0-7c0-10 5-15 13-16 2 9-2 16-13 16Z" /><path d="m18 22 6 9m7-15-7 8" /></>
      : id === 'E00' ? <><path d="m18 29-3 3a8 8 0 0 1-11-11l9-9a8 8 0 0 1 11 0m6 7 3-3a8 8 0 0 1 11 11l-9 9a8 8 0 0 1-11 0" /><path d="m22 18-4 6 8 0-4 6" /></>
        : id === 'E02' ? <><path d="M9 20a16 16 0 0 1 28-6l4 5M7 29l4 5a16 16 0 0 0 28-6" /><path d="M41 9v10H31M7 39V29h10" /><path d="m19 26 5-8 5 8-5 5-5-5Z" /></>
          : <><path d="M25 39H10V9h15v9m0 12v9M20 24h20m-7-7 7 7-7 7" /><path d="M15 15v18" /></>}
  </svg>
}

export function CoreEndingReveal({ ending, onClose, onViewReview }: {
  ending: Pick<CoreEnding, 'id' | 'title' | 'description'>
  onClose: () => void
  onViewReview: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const finished = useRef(false)
  const unlock = useRef<() => void>(() => {})
  const prefix = useId()
  const presentation = endingPresentation[ending.id]

  useEffect(() => {
    const element = dialog.current!
    const root = document.documentElement
    const previousRoot = root.style.overflow
    const previousBody = document.body.style.overflow
    const previousFocus = document.activeElement
    let locked = true
    finished.current = false
    unlock.current = () => {
      if (!locked) return
      locked = false
      root.style.overflow = previousRoot
      document.body.style.overflow = previousBody
    }
    root.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    element.showModal()
    return () => {
      finished.current = true
      unlock.current()
      element.close()
      const focus = previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.matches(':disabled')
        ? previousFocus : document.querySelector<HTMLElement>('.core-ending-trigger')
      focus?.focus({ preventScroll: true })
    }
  }, [])

  function finish(viewReview = false) {
    if (finished.current) return
    finished.current = true
    unlock.current()
    dialog.current?.close()
    if (viewReview) onViewReview()
    else onClose()
  }

  return <dialog ref={dialog} className="core-ending-reveal" data-ending-id={ending.id}
    style={{ '--ending-accent': presentation.accent } as CSSProperties}
    aria-labelledby={prefix + '-title'} aria-describedby={prefix + '-description ' + prefix + '-hint'}
    onClose={() => finish()} onCancel={event => { event.preventDefault(); finish() }}>
    <button type="button" className="core-ending-close" aria-label="關閉結局揭曉" onClick={() => finish()}>×</button>
    <div className="core-ending-icon"><EndingIcon id={ending.id} /></div>
    <p className="core-ending-english">{presentation.english}</p>
    <p className="core-ending-type">{presentation.type}</p>
    <h2 id={prefix + '-title'}>{ending.title}</h2>
    <p className="core-ending-description" id={prefix + '-description'}>{ending.description}</p>
    <p className="core-ending-hint" id={prefix + '-hint'}>你的故事已告一段落。向下滑動，查看本次遊戲的完整回顧。</p>
    <button type="button" className="core-ending-review-button" autoFocus onClick={() => finish(true)}>查看遊戲回顧 ↓</button>
  </dialog>
}
