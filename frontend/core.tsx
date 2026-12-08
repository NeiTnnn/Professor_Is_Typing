import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, KeyboardEvent } from 'react'
import type { CoreStatus, CoreView } from '../shared/core.ts'
import { coreTranscript } from './core-transcript.ts'
import { CoreHelpButton } from './core-help.tsx'
import { CoreReviewPanel } from './core-review.tsx'
import { CoreEndingReveal } from './core-ending-reveal.tsx'
import { scheduleEndingReveal } from './core-ending-timing.ts'
import { savedChatTheme, saveChatTheme } from './core-chat-theme.ts'
import type { ChatTheme } from './core-chat-theme.ts'
import { playProfessorBatch, scheduleProfessorRead } from './core-playback.ts'
import { emotionColor } from './core-emotion.ts'
import { assistanceTipDismissed, dismissAssistanceTip, savedFeedbackMode, saveFeedbackMode, showAssistanceTip } from './core-assistance.ts'
import type { FeedbackMode } from './core-assistance.ts'
import './core.css'

type Debug = {
  state: { node: string; stats: number[]; angerLimit?: number; meeting_resolved: boolean; report_resolved: boolean }
  turns: { id: string; text: string; professor: string[]; replySource: string; replyErrorCode?: string; dialoguePhase?: string;
    replyAudit?: { originalCount: number | null; displayedCount: number };
    pre?: { stats: number[] }; replyContext?: { currentPlayerMessage: string;
      special?: { studentCue: string };
      narrative?: { hintLevel: number; stayTurns: number; direction: string };
      historyRange: { first: number | null; last: number | null; omitted: number } }; score: {
    traces: { key?: string; count: number; factor: number; penalty: number; base: number[]; adjusted: number[] }[]
    resets?: { reason: 'not_used' | 'enter_n3' | 'enter_n35'; keys: string[] }[]
    weighted: number[]; rounded: number[]; applied: number[]; rawAnger?: number
    next?: { stats: number[] }
    sharedPenalty?: { used: boolean; count: number; factor: number; postCount: number }
    directive?: { mode?: string; angerBand?: string; angerTrend?: string; triggers?: string[]; blockers?: string[];
      from?: string; transitions?: string[]; topic?: string }
  } }[]
  tasks: { requestId: string; task: string; raw?: unknown; error?: string; budget?: { resolvedModel?: string } }[]
  usage: { calls: number; apiCalls: number; inputTokens: number; outputTokens: number; estimatedMicros: number; uncertainMicros: number; latencyMs: number }
}
const resetLabels = { not_used: '本回合未使用', enter_n3: '進入 N3，清除 B04', enter_n35: '進入 N3.5，清除全部' }

class CoreError extends Error {
  constructor(message: string, readonly code?: string, readonly retryable = false) { super(message) }
}

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/core/' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}))
    throw new CoreError(failure.message ?? '本機服務暫時無法使用。', failure.code, failure.retryable)
  }
  return response.json()
}

const saveKey = 'professor-core-game'
const feedbackLabels = { immersive: '沉浸模式', intuitive: '感知模式', assisted: '輔助模式' } as const
const playerConnectionError = '聊天連線問題，請再試一次。'
const gamePath = (id: string) => 'games/' + id
const messageOf = (error: unknown) => error instanceof CoreError ? error.message : '無法連線到本機服務。'
const modeSaveKey = (provider: CoreStatus['provider'], direct = false) =>
  saveKey + '-' + provider + (direct ? '-direct' : '')
export const coreStatus = () => call<CoreStatus>('status')

async function savedGame(provider: CoreStatus['provider'], characterId?: string, direct = false) {
  const id = localStorage.getItem(modeSaveKey(provider, direct)) ?? (direct ? null : localStorage.getItem(saveKey))
  const path = characterId ? 'characters/' + characterId + '/game' : id ? gamePath(id) : undefined
  if (!path) return
  try {
    const game = await call<CoreView>(path)
    if (game.provider === provider) return game
  } catch (failure) {
    if (!(failure instanceof CoreError) || failure.code !== 'not_found') throw failure
  }
}

export function hasSavedCoreGame() {
  return Boolean(localStorage.getItem(saveKey) || localStorage.getItem(modeSaveKey('mock'))
    || localStorage.getItem(modeSaveKey('openai')))
}

export async function restoreCoreGame() {
  return savedGame((await coreStatus()).provider)
}

export function CoreChat({ characterId, restored, direct = false, onEntry }: {
  characterId?: string; restored?: CoreView; direct?: boolean; onEntry?: (characterId?: string) => void
}) {
  const [game, setGame] = useState<CoreView | undefined>(restored)
  const [text, setText] = useState('')
  const [pending, setPending] = useState('')
  const [busy, setBusy] = useState(true)
  const [opening, setOpening] = useState(true)
  const [error, setError] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [status, setStatus] = useState<CoreStatus>()
  const [showDebug, setShowDebug] = useState(false)
  const [feedbackMode, setFeedbackMode] = useState<FeedbackMode>('immersive')
  const [chatTheme, setChatTheme] = useState<ChatTheme>(savedChatTheme)
  const [visibleCount, setVisibleCount] = useState(restored?.messages.length ?? 0)
  const [playing, setPlaying] = useState(false)
  const [professorRead, setProfessorRead] = useState(false)
  const [readThrough, setReadThrough] = useState((restored?.messages.length ?? 0) - 1)
  const [tipDismissed, setTipDismissed] = useState(assistanceTipDismissed)
  const [debug, setDebug] = useState<Debug>()
  const [debugError, setDebugError] = useState('')
  const [revealedGame, setRevealedGame] = useState<string | null>(null)
  const seenEndings = useRef(new Set(restored?.outcome ? [restored.id] : []))
  const generation = useRef(0)
  const operation = useRef(false)
  const request = useRef<{ text: string; id: string } | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const reviewRegion = useRef<HTMLDivElement>(null)
  const messageLog = useRef<HTMLDivElement>(null)
  const cancelEndingReveal = useRef<() => void>(() => {})
  const cancelPlayback = useRef<() => void>(() => {})
  const cancelReadStatus = useRef<() => void>(() => {})

  async function load(restore: boolean) {
    cancelEndingReveal.current()
    cancelPlayback.current()
    cancelReadStatus.current()
    setProfessorRead(false)
    setPlaying(false)
    const epoch = ++generation.current
    setBusy(true)
    setOpening(true)
    operation.current = true
    setText('')
    setPending('')
    setError('')
    setReviewError('')
    setDebug(undefined)
    setRevealedGame(null)
    request.current = null
    try {
      const active = await coreStatus()
      if (generation.current !== epoch) return
      setStatus(active)
      const owner = characterId ?? game?.character?.id
      let next = restore
        ? (restored?.provider === active.provider ? restored : await savedGame(active.provider, owner, direct))
        : undefined
      if (!next) {
        if (active.error) throw new CoreError(active.error)
        if (!owner && !direct && onEntry) { onEntry(); return }
        next = await call<CoreView>('games', { id: crypto.randomUUID(),
          ...(owner ? { characterId: owner } : { direct: true }) })
      }
      if (generation.current !== epoch) return
      localStorage.setItem(modeSaveKey(active.provider, direct), next.id)
      setFeedbackMode(savedFeedbackMode(next.id))
      // Loading a completed save preserves reading position and never replays its reveal.
      if (next.outcome) seenEndings.current.add(next.id)
      setVisibleCount(next.messages.length)
      setReadThrough(next.messages.length - 1)
      setGame(next)
    } catch (failure) {
      if (generation.current === epoch) setError(messageOf(failure))
    } finally {
      if (generation.current === epoch) {
        operation.current = false
        setBusy(false)
        setOpening(false)
      }
    }
  }

  useEffect(() => {
    void load(true)
    return () => { generation.current++; cancelPlayback.current(); cancelReadStatus.current() }
  }, [])

  useEffect(() => {
    if (game?.reviewStatus !== 'pending' || game.readOnly) return
    let active = true
    const update = async () => {
      try {
        const next = await call<CoreView>(gamePath(game.id))
        if (active) setGame(current => current?.id === next.id ? next : current)
      } catch (failure) {
        if (active) setReviewError(messageOf(failure))
      }
    }
    const timer = window.setInterval(() => { void update() }, 800)
    return () => { active = false; window.clearInterval(timer) }
  }, [game?.id, game?.reviewStatus, game?.readOnly])

  useEffect(() => {
    if (!showDebug || !game) return
    let active = true
    setDebugError('')
    void call<Debug>(gamePath(game.id) + '/debug').then(data => {
      if (active) setDebug(data)
    }, failure => {
      if (active) setDebugError(messageOf(failure))
    })
    return () => { active = false }
  }, [showDebug, game?.id, game?.turnCount, game?.reviewStatus, busy])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }) }, [game?.id, game?.turnCount, pending, visibleCount, professorRead])

  useEffect(() => {
    if (!game?.outcome || !game.ending || busy || pending || opening || playing || visibleCount < game.messages.length || seenEndings.current.has(game.id)) return
    // Review polling and local mode changes are deliberately absent from these dependencies.
    const cancel = scheduleEndingReveal(() => {
      const log = messageLog.current
      log?.scrollTo({ top: log.scrollHeight, behavior: 'instant' })
      bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }, () => {
        if (seenEndings.current.has(game.id)) return
        seenEndings.current.add(game.id)
        setRevealedGame(game.id)
    })
    cancelEndingReveal.current = cancel
    return cancel
  }, [game?.id, game?.outcome, game?.ending?.id, busy, pending, opening, playing, visibleCount, game?.messages.length])

  function viewReview() {
    setRevealedGame(null)
    requestAnimationFrame(() => {
      const region = reviewRegion.current
      region?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' })
      region?.focus({ preventScroll: true })
    })
  }

  async function send(event?: FormEvent) {
    event?.preventDefault()
    const clean = text.trim()
    if (!game || !clean || clean.length > 1200 || operation.current || playing || game.outcome || game.readOnly || status?.error) return
    const epoch = generation.current
    if (request.current?.text !== clean) request.current = { text: clean, id: crypto.randomUUID() }
    setBusy(true)
    operation.current = true
    setPending(clean)
    setError('')
    cancelReadStatus.current()
    setProfessorRead(false)
    cancelReadStatus.current = scheduleProfessorRead(() => {
      if (generation.current !== epoch) return
      setReadThrough(game.messages.length)
      setProfessorRead(true)
    })
    try {
      const next = await call<CoreView>(gamePath(game.id) + '/turns', {
        id: request.current.id, turnCount: game.turnCount, text: clean,
      })
      if (generation.current !== epoch) return
      request.current = null
      setGame(next)
      const first = next.messages.findIndex((message, index) => index >= game.messages.length && message.role === 'professor')
      if (first >= 0) {
        setVisibleCount(first)
        setPlaying(true)
        cancelPlayback.current = playProfessorBatch(first, next.messages.length,
          count => { if (generation.current === epoch) setVisibleCount(count) },
          () => { if (generation.current === epoch) setPlaying(false) })
      } else setVisibleCount(next.messages.length)
      setText('')
    } catch (failure) {
      if (generation.current !== epoch) return
      cancelReadStatus.current()
      setProfessorRead(false)
      setReadThrough(current => Math.min(current, game.messages.length - 1))
      if (failure instanceof CoreError && (failure.code === 'stale' || failure.code === 'terminal')) {
        const latest = await call<CoreView>(gamePath(game.id)).catch(() => undefined)
        if (latest && generation.current === epoch) { setGame(latest); setVisibleCount(latest.messages.length) }
      }
      if (generation.current === epoch) setError(messageOf(failure))
    } finally {
      if (generation.current === epoch) {
        operation.current = false
        setPending('')
        setBusy(false)
        requestAnimationFrame(() => { if (generation.current === epoch) editor.current?.focus() })
      }
    }
  }

  function composerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault()
      void send()
    }
  }

  async function retryReview() {
    if (!game?.reviewRetry || operation.current) return
    const epoch = generation.current
    operation.current = true
    setReviewError('')
    try {
      const next = await call<CoreView>(gamePath(game.id) + '/review', {})
      if (generation.current === epoch) setGame(next)
    } catch (failure) {
      if (generation.current === epoch) setReviewError(messageOf(failure))
    } finally {
      if (generation.current === epoch) operation.current = false
    }
  }

  function exportTranscript() {
    if (!game) return
    const file = new Blob(['\uFEFF', coreTranscript(game)], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = '教授正在輸入-對話紀錄.txt'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const blocked = Boolean(!game || busy || playing || game.outcome || game.readOnly || status?.error)
  function changeFeedbackMode(mode: FeedbackMode) {
    setFeedbackMode(mode)
    if (game) saveFeedbackMode(game.id, mode)
  }
  const actualModel = debug?.tasks.findLast(task => task.budget?.resolvedModel)?.budget?.resolvedModel
  const activeChatTheme = game?.readOnly ? 'light' : chatTheme
  return <div className="core-shell">
    <header className="core-titlebar">
      <div className="core-brand"><span className="core-mark" aria-hidden="true">•••</span>教授正在輸入<span>…</span></div>
      <div className="core-actions">
        <CoreHelpButton />
        <button type="button" disabled={!game} onClick={exportTranscript}>匯出對話</button>
        {status?.debug && <button type="button" aria-expanded={showDebug} onClick={() => setShowDebug(open => !open)}>除錯</button>}
        {onEntry && <button type="button" disabled={busy} onClick={() => onEntry(game?.character?.id ?? characterId)}>角色入口</button>}
        <button type="button" disabled={opening} onClick={() => {
          if (!characterId && !game?.character && !direct && onEntry) onEntry()
          else void load(false)
        }}>重新開始</button>
      </div>
    </header>

    <main className="core-main">
      <section className="core-chat" data-chat-theme={activeChatTheme} aria-label="徐教授聊天室" style={{
        '--chat-emotion-color': emotionColor(feedbackMode, game?.emotion, Boolean(game?.outcome)),
      } as CSSProperties}>
        <header className="core-contact">
          <span className="core-avatar" aria-hidden="true">徐</span>
          <div><h1>{game?.professor ?? '徐教授'}</h1>
            <p className="core-online"><span className="core-online-dot" aria-hidden="true" />在線上</p></div>
          <div className="core-contact-actions"><label className="core-feedback-picker">
            <span className="sr-only">心理回饋模式</span>
            <select value={feedbackMode} onChange={event => {
              const mode = event.target.value as FeedbackMode
              changeFeedbackMode(mode)
            }}>
              {Object.entries(feedbackLabels).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
            </select>
          </label>
          <button type="button" className="core-theme-toggle" disabled={game?.readOnly} aria-label={activeChatTheme === 'light' ? '切換為深色聊天室' : '切換為淺色聊天室'}
            title={game?.readOnly ? '歷史對局固定使用淺色主題' : chatTheme === 'light' ? '切換為深色聊天室' : '切換為淺色聊天室'} onClick={() => {
              const next = chatTheme === 'light' ? 'dark' : 'light'
              setChatTheme(next)
              saveChatTheme(next)
            }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              {activeChatTheme === 'light' ? <path d="M20 14.2A8.5 8.5 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z" />
                : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" /></>}
            </svg>
          </button></div>
        </header>

        <div className="core-messages" ref={messageLog} role="log" aria-label="對話紀錄" aria-live="polite">
          {!game && busy && <p className="core-loading" role="status">開啟聊天室中…</p>}
          {game?.messages.slice(0, visibleCount).flatMap((message, index) => [
            <div className={'core-message-row is-' + message.role} key={index}>
              {message.role === 'professor' && <span className="core-avatar-slot" aria-hidden="true">
                {(index === 0 || game.messages[index - 1].role !== 'professor') && <span className="core-message-avatar">徐</span>}
              </span>}
              {message.role === 'player' && index <= readThrough && <span className="core-read-receipt">已讀</span>}
              <div className={'core-bubble is-' + message.role}><span className="sr-only">{message.role === 'player' ? '你：' : '徐教授：'}</span>{message.text}</div>
            </div>,
            ...(feedbackMode !== 'immersive' && message.feedback ? [...message.feedback.mood, ...(feedbackMode === 'assisted' ? message.feedback.events : [])]
              .map((line, item) => <p className="core-feedback-marker" key={`${index}-feedback-${item}`}>{line}</p>) : []),
          ])}
          {pending && <div className="core-message-row is-player">{professorRead && <span className="core-read-receipt">已讀</span>}<div className="core-bubble is-player"><span className="sr-only">你：</span>{pending}</div></div>}
          {professorRead && (pending || playing) && <p className="core-typing" role="status"><span aria-hidden="true"><i /><i /><i /></span> 徐教授正在輸入…</p>}
          <div ref={bottom} />
        </div>

        {!busy && !opening && showAssistanceTip(game, feedbackMode, tipDismissed) &&
          <aside className="core-assistance-tip" aria-label="提示模式建議">
            <span>需要一點線索嗎？</span>
            <button type="button" onClick={() => changeFeedbackMode('assisted')}>開啟輔助模式</button>
            <button type="button" onClick={() => { setTipDismissed(true); dismissAssistanceTip() }}>不再提示</button>
          </aside>}
        {(error || status?.error) && <p className="core-error" role="alert">{playerConnectionError}</p>}
          {game?.readOnly && <p className="core-outcome">此局使用 {game.rulesVersion} 規則，保留原有紀錄。重新開始可遊玩 {direct ? status?.rules : status?.characterRules ?? status?.rules}。</p>}
        <form className="core-composer" onSubmit={send}>
          <label className="sr-only" htmlFor="core-message">回覆徐教授</label>
          <textarea id="core-message" ref={editor} rows={2} maxLength={1200} value={text}
            placeholder={game?.readOnly ? '舊版存檔唯讀' : game?.outcome ? '這一局已結束' : '輸入訊息…'} disabled={blocked}
            onKeyDown={composerKey} onChange={event => setText(event.target.value)} />
          <button type="submit" aria-label="送出" title="送出" disabled={blocked || !text.trim()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 4 17 8-17 8 3-8-3-8Zm3 8h14" /></svg>
          </button>
        </form>
      </section>

      {game?.outcome && game.ending && !busy && !opening && seenEndings.current.has(game.id) && <div className="core-ending-access">
        <button className="core-ending-trigger" type="button" aria-haspopup="dialog" onClick={() => {
          seenEndings.current.add(game.id)
          setRevealedGame(game.id)
        }}>查看結局</button>
      </div>}

      {game?.outcome && <div className="core-review-region" ref={reviewRegion} tabIndex={-1} role="region" aria-label="遊戲回顧">
        {game.rulesVersion === '1.7.0'
        ? <CoreReviewPanel game={game} onRetry={() => { void retryReview() }} onReplay={() => { void load(false) }}
          onEntry={onEntry ? () => onEntry(game.character?.id ?? characterId) : undefined}
          exportHref={'/api/core/' + gamePath(game.id) + '/export'}
          error={reviewError && !game.review ? playerConnectionError : undefined} />
        : <section className="core-review" aria-labelledby="core-review-heading">
        {game.ending && <header className={'core-ending' + (game.ending.id === 'E02' ? ' is-secret' : game.ending.id === 'E00' ? ' is-loss' : '')}>
          {game.ending.id === 'E02' && <span className="core-ending-label">SECRET ENDING</span>}
          <h2>{game.ending.title}</h2>
          <p>{game.ending.description}</p>
        </header>}
        <h2 id="core-review-heading">遊戲回顧</h2>
        {game.ending && <>
          <h3>{game.ending.id === 'E02' ? '隱藏記憶' : '故事真相'}</h3>
          <p>{game.ending.story}</p>
        </>}
        {game.reviewStatus === 'pending' && (game.readOnly ? <p>此存檔的回顧尚未完成。</p> : <p role="status">整理對話中…</p>)}
        {game.review && <>
          {!game.ending && <p>{game.review.cause}</p>}
          <h3>採取的策略</h3><p>{game.review.strategies.join('、') || '這一局沒有可辨識的策略。'}</p>
          {([
            ['有效回覆', game.review.effective, '這一局沒有有效的回覆。'],
            ['效果有限的回覆', game.review.ineffective, '這一局沒有明顯失效的回覆。'],
            ['數值變化', game.review.changes, '沒有顯著的數值變化。'],
            ['轉捩點', game.review.turningPoints, '沒有其他轉捩點。'],
          ] as const).map(([title, notes, empty]) => <div key={title}>
            <h3>{title}</h3>
            {notes.length ? <ul>{notes.map((item, index) => <li key={index}>第 {item.turn} 回合 · {item.note}</li>)}</ul> : <p>{empty}</p>}
          </div>)}
          <h3>下次可以怎麼回</h3>
          <ul>{game.review.improvements.map((item, index) => <li key={index}>{item}</li>)}</ul>
          {game.reviewRetry && <button type="button" onClick={() => { void retryReview() }}>重新生成回顧</button>}
        </>}
        {(reviewError || game.reviewError) && !game.review && <p role="alert" className="core-error">{playerConnectionError}</p>}
      </section>}
      </div>}

      {game?.outcome && game.ending && revealedGame === game.id && <CoreEndingReveal key={game.id}
        ending={game.ending} onClose={() => setRevealedGame(null)} onViewReview={viewReview} />}

      {status?.debug && showDebug && <section className="core-debug" aria-label="開發者除錯">
        <div className="core-debug-head"><h2>開發者除錯</h2>{game && <a href={'/api/core/' + gamePath(game.id) + '/export'}>匯出完整紀錄</a>}</div>
        {status.error && <p role="alert">服務設定：{status.error}</p>}
        {error && <p role="alert">請求錯誤：{error}</p>}
        {(reviewError || game?.reviewError) && <p role="alert">回顧錯誤：{reviewError || game?.reviewError}</p>}
        <dl>
          <div><dt>API Provider</dt><dd>{status.provider}</dd></div>
          <div><dt>設定模型</dt><dd>{status.model}</dd></div>
          {status.mode === 'Real' && <div><dt>實際回應模型</dt><dd>{actualModel ?? '尚無模型回應'}</dd></div>}
          <div><dt>模式</dt><dd>{status.mode}</dd></div>
        </dl>
        {game && (debugError ? <p role="alert">{debugError}</p> : !debug ? <p>讀取中…</p> : <>
          <dl>{Object.entries({
            Node: debug.state.node, Anger: debug.state.stats[0], Trust: debug.state.stats[1], Pursuit: debug.state.stats[2],
            ...(debug.state.angerLimit !== undefined && { 'Anger 上限': debug.state.angerLimit }),
            meeting_resolved: String(debug.state.meeting_resolved), report_resolved: String(debug.state.report_resolved),
            'API 呼叫': debug.usage.apiCalls, '模型任務': debug.usage.calls,
            '輸入／輸出 tokens': debug.usage.inputTokens + '／' + debug.usage.outputTokens,
            '估計／未結算 USD': (debug.usage.estimatedMicros / 1e6).toFixed(6) + '／' + (debug.usage.uncertainMicros / 1e6).toFixed(6),
            '模型耗時 ms': debug.usage.latencyMs,
          }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
          <details><summary>LLM 任務、原始輸出與錯誤</summary><pre>{JSON.stringify(debug.tasks, null, 2)}</pre></details>
          {[...debug.turns].reverse().map(turn => <details key={turn.id}>
            <summary>{turn.text} · {turn.replySource}{turn.dialoguePhase ? ' · ' + turn.dialoguePhase : ''}</summary>
            {turn.score.directive?.mode && <>
              <p>回覆模式 {turn.score.directive.mode} · 情緒 {turn.score.directive.angerBand}／{turn.score.directive.angerTrend}</p>
              <p>模式觸發 {turn.score.directive.triggers?.join('、') || '一般或終局'} · 未達條件 {turn.score.directive.blockers?.join('、') || '無'}</p>
              <p>心理數值 {turn.pre?.stats.join('／')} → {turn.score.next?.stats.join('／')}</p>
              {turn.score.rawAnger !== undefined && <p>Anger 原始結算 {turn.score.rawAnger}</p>}
              {turn.score.directive.transitions?.length ? <p>節點進度 {[turn.score.directive.from, ...turn.score.directive.transitions].join(' → ')}</p> : null}
              <p>挑釁／離題共用計數 {turn.score.sharedPenalty?.count} · 倍率 {turn.score.sharedPenalty?.factor}
                {' · 回合結束計數 '}{turn.score.sharedPenalty?.postCount}</p>
              {turn.replyContext && <>
                <p>{turn.replyContext.special ? '玩家最新原文' : 'Task B 最新訊息'} {turn.replyContext.currentPlayerMessage}</p>
                {turn.replyContext.special && <p>Task B 特殊提示 {turn.replyContext.special.studentCue}</p>}
                <p>Task B 前文 {turn.replyContext.historyRange.first ?? '無'} 至 {turn.replyContext.historyRange.last ?? '無'}
                  {' · 省略 '}{turn.replyContext.historyRange.omitted} 回合</p>
                {turn.replyContext.narrative && <p>提示層級 {turn.replyContext.narrative.hintLevel} · 停留 {turn.replyContext.narrative.stayTurns} 回合</p>}
              </>}
              {turn.replyErrorCode && <p>備援原因 {turn.replyErrorCode}</p>}
              {turn.replyAudit && <p>台詞則數 {turn.replyAudit.originalCount ?? '無原稿'} → {turn.replyAudit.displayedCount}</p>}
            </>}
            {turn.score.resets && <>
              <ul>{turn.score.traces.map(trace => <li key={trace.key}>
                {trace.key} · {trace.count ? '連續 ' + trace.count + ' 次' : '不計連續次數'} · 倍率 {trace.factor} ·
                基礎 {trace.base.join('／')} → 衰減後 {trace.adjusted.join('／')}
              </li>)}</ul>
              {turn.score.resets.map(reset => <p key={reset.reason}>
                {resetLabels[reset.reason]} · {reset.keys.join('、') || '計數已為零'}
              </p>)}
              <p>加權結果 {turn.score.weighted.join('／')} · 取整 {turn.score.rounded.join('／')} · 套用 {turn.score.applied.join('／')}</p>
            </>}
            <pre>{JSON.stringify({ engine: turn.score, context: turn.replyContext, professor: turn.professor,
              originalProfessor: debug.tasks.find(task => task.requestId === turn.id && task.task === 'core_b')?.raw,
              replyAudit: turn.replyAudit,
              fallbackReason: turn.replyErrorCode }, null, 2)}</pre>
          </details>)}
        </>)}
      </section>}
    </main>
  </div>
}
