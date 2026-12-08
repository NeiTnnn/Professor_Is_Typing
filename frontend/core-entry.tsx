import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { CorePublicProfessor } from '../shared/core.ts'
import { api } from './api.ts'
import { backgroundSections } from './core-background.ts'
import './core-entry.css'

// UI catalog references the existing level; professor and prologue text come from its public API.
const laboratories = [{ id: 'xu_professor_01', loadProfile: api.coreProfessor }] as const
type EntryStage = 'background' | 'laboratories' | 'prologue'
type EntrySelection = { stage: EntryStage; laboratoryId?: string }
const storageKey = (characterId: string) => 'professor-core-entry-v1:' + characterId
function restore(characterId: string): EntrySelection {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(characterId)) ?? 'null') as EntrySelection | null
    if (saved?.stage === 'laboratories') return { stage: 'laboratories' }
    if (saved?.stage === 'prologue' && laboratories.some(lab => lab.id === saved.laboratoryId)) return saved
  } catch { /* The approved background remains in the existing character save. */ }
  return { stage: 'background' }
}

export function CoreEntryFlow({ characterId, backgroundStory, renderBackground, onEnter }: {
  characterId: string; backgroundStory: string | null; renderBackground: (confirm: () => void) => ReactNode; onEnter: () => void
}) {
  const [selection, setSelection] = useState(() => restore(characterId))
  const [profiles, setProfiles] = useState<Record<string, CorePublicProfessor>>({})
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [opening, setOpening] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const entering = useRef(false)
  const notificationVisits = useRef(new Set<string>())
  const chosen = selection.laboratoryId ? profiles[selection.laboratoryId] : undefined
  const prologue = selection.stage === 'prologue'
  const notificationKey = characterId + ':' + selection.laboratoryId

  function navigate(next: EntrySelection) {
    try { sessionStorage.setItem(storageKey(characterId), JSON.stringify(next)) } catch { /* In-memory navigation remains available. */ }
    setSelection(next)
  }

  useEffect(() => { heading.current?.focus() }, [selection.stage])
  useEffect(() => {
    if (prologue && chosen?.openingMessage) notificationVisits.current.add(notificationKey)
  }, [prologue, chosen?.openingMessage, notificationKey])
  useEffect(() => {
    let active = true
    setError('')
    void Promise.all(laboratories.map(async lab => [lab.id, await lab.loadProfile()] as const)).then(entries => {
      if (active) setProfiles(Object.fromEntries(entries))
    }, failure => { if (active) setError(failure instanceof Error ? failure.message : '暫時無法讀取實驗室資料。') })
    return () => { active = false }
  }, [retry])

  if (selection.stage === 'background') return renderBackground(() => navigate({ stage: 'laboratories' }))
  const background = backgroundSections(backgroundStory)
  return <section className="workbench core-entry-workbench" aria-label={prologue ? '劇情序章' : '實驗室選擇'}>
    <div className="sheet-heading core-entry-heading">
      <p className="eyebrow">{prologue ? 'PROLOGUE' : 'CHOOSE YOUR LABORATORY'}</p>
      <h1 ref={heading} tabIndex={-1}>{prologue ? '研究生涯的序章' : '選擇你的實驗室'}</h1>
      <p>{prologue ? chosen ? chosen.name + '的實驗室' : '正在讀取序章…'
        : '研究方向、指導風格與師生關係，都將影響你的研究生涯。'}</p>
    </div>
    {error && <div role="alert" className="alert">{error}
      <button type="button" className="secondary" onClick={() => setRetry(value => value + 1)}>重試讀取教授資料</button>
    </div>}
    {prologue ? <div className="sheet core-prologue">
      {chosen ? <>
        {background.choice !== null && <section className="core-prologue-background"><h2>你的選擇</h2><p>{background.choice}</p></section>}
        {background.relationship !== null && <section className="core-prologue-background"><h2>你與教授的關係</h2><p>{background.relationship}</p></section>}
        {background.legacy && <p className="save-status">這份舊版背景沒有可可靠區分的三段格式，完整內容保留在背景確認頁。</p>}
        <div className="core-prologue-text">{chosen.openingEvent.split(/(?<=。)/u).filter(Boolean).map(line => <p key={line}>{line}</p>)}</div>
        {chosen.openingMessage && <aside className="core-prologue-notice" aria-label="教授的新訊息通知"
          data-notice-animate={notificationVisits.current.has(notificationKey) ? 'false' : 'true'}>
          <p className="core-prologue-notice-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z" /><path d="M7 9h10M7 13h7" /></svg>
            <strong>收到新訊息</strong>
          </p>
          <div className="core-prologue-preview">
            <span className="professor-portrait" aria-hidden="true">{chosen.avatar}</span>
            <div className="core-prologue-preview-content"><strong>{chosen.name}</strong><p>{chosen.openingMessage}</p></div>
            {chosen.openingMessageCount !== undefined && chosen.openingMessageCount > 0 &&
              <span className="core-prologue-unread" aria-label={`${chosen.openingMessageCount} 則未讀訊息`}>{chosen.openingMessageCount}</span>}
          </div>
        </aside>}
        <div className="sheet-actions">
          <button type="button" className="secondary" disabled={opening} onClick={() => navigate({ stage: 'laboratories' })}>返回實驗室選擇</button>
          <button type="button" className="primary on-paper" disabled={opening} onClick={() => {
            if (entering.current) return
            entering.current = true
            setOpening(true)
            onEnter()
          }}>{opening ? '正在開啟…' : '開啟聊天室'}</button>
        </div>
      </> : !error && <p role="status">讀取教授資料…</p>}
      {!chosen && <button type="button" className="secondary" onClick={() => navigate({ stage: 'laboratories' })}>返回實驗室選擇</button>}
    </div> : <>
      <div className="core-laboratory-grid">
        {laboratories.map(lab => {
          const profile = profiles[lab.id]
          return <article key={lab.id} className="sheet core-laboratory-card" aria-label={profile ? profile.name + '的實驗室' : '實驗室資料'}>
            {profile ? <>
              <div className="professor-entry-heading">
                <span className="professor-portrait" aria-hidden="true">{profile.avatar}</span>
                <div><h2>{profile.name}的實驗室</h2><p>{profile.name} · {profile.position}</p></div>
              </div>
              <p>{profile.introduction}</p>
              <p><strong>研究領域：</strong>{profile.researchAreas.join('、')}</p>
              <p><strong>研究子領域：</strong>{profile.researchSubfields.join('、')}</p>
              {profile.publicBackground.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
              <ul className="core-laboratory-traits" aria-label="性格特徵">{profile.traits.map(trait => <li key={trait}>{trait}</li>)}</ul>
              <p>{profile.studentImpression}</p>
              <div className="sheet-actions"><button type="button" className="primary on-paper"
                onClick={() => navigate({ stage: 'prologue', laboratoryId: lab.id })}>選擇實驗室</button></div>
            </> : !error && <p role="status">讀取教授資料…</p>}
          </article>
        })}
        <article className="sheet core-laboratory-card core-laboratory-unavailable" aria-label="更多可能性">
          <div className="professor-entry-heading"><span className="professor-portrait" aria-hidden="true">…</span>
            <div><h2>更多可能性</h2><p>未來的研究旅程</p></div></div>
          <p>隨著能力提升，你的實驗室選擇可能越來越多。</p>
          <p>這是未來規劃，本版沒有能力成長或可解鎖的其他實驗室。</p>
          <div className="core-laboratory-status">尚未開放</div>
        </article>
      </div>
      <div className="sheet-actions core-entry-back"><button type="button" className="quiet"
        onClick={() => navigate({ stage: 'background' })}>返回背景故事</button></div>
    </>}
  </section>
}
