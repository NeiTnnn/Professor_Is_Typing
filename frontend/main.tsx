import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ATTRIBUTE_KEYS, ATTRIBUTES, POINTS, PROFILE_LIMITS, mainAttributesSchema, profileSchema, sumAttributes,
} from '../shared/character.ts'
import type { AttributeKey, DraftProfile } from '../shared/character.ts'
import type { GenerationError, PublicGame, SaveSummary } from '../shared/api.ts'
import type { CoreView } from '../shared/core.ts'
import { api, RequestError } from './api.ts'
import { forgetDraft, useDraft } from './use-draft.ts'
import { Chat, EndingScreen, Laboratory } from './play.tsx'
import { CoreChat, coreStatus, hasSavedCoreGame, restoreCoreGame } from './core.tsx'
import { CoreHelpButton } from './core-help.tsx'
import { CoreEntryFlow } from './core-entry.tsx'
import { backgroundSections } from './core-background.ts'
import './theme.css'
import './style.css'

const messageOf = (error: unknown) => error instanceof Error ? error.message : '暫時無法完成。'
const getSaveId = (core: boolean) => new URLSearchParams(location.search).get(core ? 'character' : 'save')
function setSaveId(id: string | null, core: boolean, chatting = false) {
  const url = new URL(location.href)
  const key = core ? 'character' : 'save'
  if (id) url.searchParams.set(key, id)
  else url.searchParams.delete(key)
  if (core) {
    if (chatting) url.searchParams.set('chat', '1')
    else url.searchParams.delete('chat')
  }
  history.replaceState(null, '', url)
}

function Mark({ large = false }: { large?: boolean }) {
  return <span aria-hidden="true" className={large ? 'mark mark-large' : 'mark'}><i /><i /><i /></span>
}

function Frame({ home, core = false, children }: { home?: () => void; core?: boolean; children: ReactNode }) {
  return <div className={'shell' + (!home ? ' is-home' : '')}>
    <header className="masthead">
      {home
        ? <button className="wordmark" aria-label="返回首頁" onClick={home}><Mark /> 教授正在輸入<span>…</span></button>
        : <div className="wordmark"><Mark /> 教授正在輸入<span>…</span></div>}
      <div className="masthead-actions"><CoreHelpButton /><span className="version">{core ? '1.7.1' : 'v0.2.1'}</span></div>
    </header>
    <main>{children}</main>
    <footer className="footer"><span>PROFESSOR IS TYPING...</span><span>本機遊戲存檔</span></footer>
  </div>
}

const stepLabels = { profile: '個人檔案', attributes: '能力分配', story: '背景檔案', lab: '實驗室選擇',
  chat: '教授訊息', ending: '評鑑' } as const
const saveName = (save: SaveSummary) => save.name || '未命名檔案'

function DeleteDialog({ save, cancel, remove }: { save: SaveSummary; cancel: () => void; remove: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function confirmRemoval() {
    setPending(true)
    setError('')
    try {
      await remove()
      cancel()
    } catch (failure) {
      setError(messageOf(failure))
      setPending(false)
    }
  }

  return <dialog ref={dialog} className="confirm-delete" aria-labelledby="delete-title" aria-describedby="delete-message"
    onCancel={event => { event.preventDefault(); if (!pending) cancel() }}>
    <h2 id="delete-title">刪除存檔</h2>
    <p id="delete-message">確定要刪除「{saveName(save)}」？刪除後無法復原。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="delete-actions">
      <button type="button" className="secondary" autoFocus disabled={pending} onClick={cancel}>取消</button>
      <button type="button" className="primary on-paper" disabled={pending} onClick={() => { void confirmRemoval() }}>
        {pending ? '正在刪除…' : '確認刪除'}
      </button>
    </div>
  </dialog>
}

function Home({ saves, open, start, resume, busy, error, remove, core }: {
  saves: SaveSummary[]; open: (id: string) => void; start: () => void; busy: boolean; error: string
  remove: (id: string) => Promise<void>; core: boolean; resume?: () => void
}) {
  const [showSaves, setShowSaves] = useState(false)
  const [selected, setSelected] = useState<SaveSummary | null>(null)
  return <Frame core={core}>
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">劇情角色扮演 <span /> 研究所序章</p>
        <h1>教授<span className="hero-break">正在輸入<span className="hero-ellipsis">…</span></span></h1>
        <p className="tagline">你的研究生涯，可能取決於下一則訊息。</p>
        <p className="hero-detail">{core ? '建立專屬於你的研究生角色，選擇指導教授，在每一次對話中決定自己的研究生涯。'
          : '報到在即。把你的經歷、專長與退路寫進一份個人檔案。接下來，輪到你選擇要走進哪間實驗室。'}</p>
        {core && <p className="hero-detail">目前開放徐教授的故事。</p>}
        <div className="actions">
          <button className="primary" onClick={start} disabled={busy}>開始新遊戲</button>
          <button className="quiet" onClick={() => setShowSaves(!showSaves)} aria-expanded={showSaves}>讀取存檔{saves.length > 0 && <span className="save-count">{saves.length}</span>}</button>
        </div>
        {error && <p role="alert" className="home-error">{error}</p>}
      </div>
      <div className="hero-visual" aria-hidden="true">
        <div className="hero-chat-bubble hero-chat-blue"><span>教授</span><strong>你的報告呢？</strong></div>
        <div className="hero-chat-bubble hero-chat-green"><Mark large /><span>下一則訊息，由你決定。</span></div>
        <span className="visual-label">PROFESSOR IS TYPING...</span>
      </div>
    </section>
    {showSaves && <section className="saves" aria-label="本機存檔">
      <h2>本機存檔</h2>
      {resume && <button type="button" className="quiet" disabled={busy} onClick={resume}>繼續上次對局</button>}
      {saves.length === 0 && !resume && <p>目前沒有存檔。</p>}
      {saves.map(save => <div key={save.game_id} className="save-row">
        <button type="button" className="save-open" disabled={busy} onClick={() => open(save.game_id)}
          aria-label={'開啟存檔：' + saveName(save)}>
          <strong>{saveName(save)}</strong><span>{stepLabels[save.step]}</span>
          <time dateTime={save.updated_at}>{new Date(save.updated_at).toLocaleDateString('zh-TW')}</time>
        </button>
        <button type="button" className="save-delete" disabled={busy} onClick={() => setSelected(save)}
          aria-label={'刪除存檔：' + saveName(save)}>刪除</button>
      </div>)}
    </section>}
    {selected && <DeleteDialog save={selected} cancel={() => setSelected(null)} remove={() => remove(selected.game_id)} />}
  </Frame>
}

function Progress({ current, core }: { current: PublicGame['step']; core: boolean }) {
  const steps = Object.entries(stepLabels).slice(0, core ? 3 : 4)
  const active = steps.findIndex(([key]) => key === current)
  return <ol className={core ? 'progress core-entry-progress' : 'progress'} aria-label="序章進度">
    {steps.map(([key, label], index) =>
      <li key={key} className={index <= active ? 'reached' : ''} aria-current={index === active ? 'step' : undefined}>
        <span>{index + 1}</span>{label}
      </li>)}
  </ol>
}

function Profile({ profile, change, submit, busy, core }: {
  profile: DraftProfile; change: (profile: DraftProfile) => void; submit: (event: FormEvent) => void; busy: boolean; core: boolean
}) {
  const field = (name: keyof DraftProfile, value: string | number | null) => change({ ...profile, [name]: value })
  return <form className="profile-form" onSubmit={submit}>
    <div className="form-grid">
      <label>{core ? '姓名' : '姓名或暱稱'} <em>必填</em><input required value={profile.name} maxLength={PROFILE_LIMITS.name} placeholder="例如 林小宇" onChange={event => field('name', event.target.value)} /></label>
      {core && <label>暱稱 <em>選填</em><input value={profile.nickname ?? ''} maxLength={PROFILE_LIMITS.name} onChange={event => field('nickname', event.target.value)} /></label>}
      <label>{core ? '學系' : '大學就讀領域'} <em>必填</em><input required value={profile.field} maxLength={PROFILE_LIMITS.field} placeholder="例如 社會學" onChange={event => field('field', event.target.value)} /></label>
      {!core && <fieldset className="degree"><legend>攻讀學位 <em>必填</em></legend>
        <label><input type="radio" name="degree" value="master" required checked={profile.degree === 'master'} onChange={event => field('degree', event.target.value)} />碩士</label>
        <label><input type="radio" name="degree" value="doctorate" checked={profile.degree === 'doctorate'} onChange={event => field('degree', event.target.value)} />博士</label>
      </fieldset>}
      <label>性別 <em>選填</em><input value={profile.gender} maxLength={PROFILE_LIMITS.gender} onChange={event => field('gender', event.target.value)} /></label>
      <label>年齡 <em>選填</em><input type="number" min={PROFILE_LIMITS.ageMin} max={PROFILE_LIMITS.ageMax} value={profile.age ?? ''} onChange={event => field('age', event.target.value === '' ? null : event.target.valueAsNumber)} /></label>
      {!core && <>
        <label className="wide">攻讀研究所的動機 <em>選填</em><textarea value={profile.motivation} maxLength={PROFILE_LIMITS.motivation} rows={2} onChange={event => field('motivation', event.target.value)} /></label>
        <label className="wide">個人描述 <em>選填</em><textarea value={profile.description} maxLength={PROFILE_LIMITS.description} rows={2} onChange={event => field('description', event.target.value)} /></label>
      </>}
    </div>
    <div className="sheet-actions"><button className="primary on-paper" disabled={busy}>前往能力分配</button></div>
  </form>
}

const generationMessages: Record<GenerationError, string> = {
  timeout: '背景生成逾時。你的檔案已保存，可以重新生成。',
  invalid_output: '生成內容格式不符。你的檔案已保存，可以重新生成。',
  invalid_evidence: '背景事實無法對應到故事原文。你的檔案已保存，可以重新生成。',
  invalid_review: '審查沒有提供可核對的理由。你的檔案已保存，可以重新生成。',
  output_limit: '背景生成達到模型的輸出上限。你的檔案已保存。',
  refused: '模型無法完成這份背景。你的檔案已保存，可以調整個人檔案後再試。',
  review_failed: '背景未通過一致性審查。你的檔案已保存，可以重新生成。',
  unavailable: '背景服務暫時無法完成。你的檔案已保存，可以稍後重試。',
  interrupted: '上次生成因本機服務中斷而停止。你可以重新生成。',
  budget: '已達本機 API 用量上限。角色資料已保存。',
}
const stageLabels = { generate: '撰寫背景故事', extract: '整理背景事實', review: '審查角色設定' } as const

function Story({ game, action, busy, button, core }: {
  game: PublicGame; action: () => void; busy: boolean; button: string; core: boolean
}) {
  const background = backgroundSections(game.background_story)
  return <>
    <div className="story-meta"><span>{game.player_profile.field}
      {!core && (game.player_profile.degree === 'master' ? ' · 碩士班' : ' · 博士班')}</span>
      {game.background_provider === 'mock' && <span className="mock-label">{core ? '本機模擬背景' : 'Mock 測試資料'}</span>}
    </div>
    <article className="story-text">
      {core ? <p>{background.personal}</p> : game.background_story?.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </article>
    {core && background.legacy && <p className="save-status">此背景使用較早的格式，以下流程保留完整原文供你查看。</p>}
    <div className="sheet-actions"><button className="primary on-paper" disabled={busy} onClick={action}>{button}</button></div>
  </>
}

function Character({ initial, home, enter }: { initial: PublicGame; home: () => void; enter?: (id: string) => void }) {
  const { game, draft, change, flush, saveStatus, sync } = useDraft(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [pollVersion, setPollVersion] = useState(0)
  const core = initial.entry === 'core'
  const running = game.generation_status === 'generating'
  const working = running || game.play?.job?.status === 'running'
  const step = running || reading ? 'story' : game.step
  const heading = useRef<HTMLHeadingElement>(null)
  const pendingGeneration = useRef<{ id: string; revision: number } | null>(null)
  const remaining = POINTS.total - sumAttributes(draft.main_attributes)
  const validAllocation = mainAttributesSchema.safeParse(draft.main_attributes).success

  useEffect(() => { heading.current?.focus() }, [step, running])
  useEffect(() => {
    if (!working) return
    let disposed = false
    let timer: number
    const poll = async () => {
      try {
        const latest = await api.get(game.game_id)
        if (disposed) return
        setError('')
        sync(latest)
        if (latest.generation_status === 'generating' || latest.play?.job?.status === 'running') timer = window.setTimeout(poll, 450)
      } catch (failure) {
        if (disposed) return
        setError(messageOf(failure))
        timer = window.setTimeout(poll, 2000)
      }
    }
    timer = window.setTimeout(poll, 500)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [game.game_id, working, pollVersion])

  async function act(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() } catch (failure) { setError(messageOf(failure)) } finally { setBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const valid = profileSchema.safeParse(draft.player_profile)
    if (!valid.success) {
      setError(valid.error.issues[0].message)
      return
    }
    void act(async () => { await flush('attributes') })
  }

  function adjust(key: AttributeKey, by: number) {
    const amount = draft.main_attributes[key] + by
    if (amount < POINTS.min || amount > POINTS.max || (by > 0 && by > remaining)) return
    change({ ...draft, main_attributes: { ...draft.main_attributes, [key]: amount } })
  }

  function generate() {
    if (!validAllocation) return
    void act(async () => {
      const saved = await flush()
      const previous = pendingGeneration.current
      const request = previous?.revision === saved.revision ? previous : { id: crypto.randomUUID(), revision: saved.revision }
      pendingGeneration.current = request
      sync(await api.generate(saved.game_id, request.revision, request.id))
      pendingGeneration.current = null
    })
  }

  const goHome = () => { void act(async () => { await flush(); home() }) }
  const approved = game.generation_status === 'approved'
  const title = running ? '正在生成背景檔案' : stepLabels[step]
  if (core && approved && enter) return <Frame home={goHome} core>
    <CoreEntryFlow characterId={game.game_id} backgroundStory={game.background_story} onEnter={() => enter(game.game_id)} renderBackground={confirm =>
      <section className="workbench">
        <Progress current="story" core />
        <div className="sheet">
          <div className="sheet-heading"><p className="eyebrow">研究生背景檔案</p><h1>背景檔案</h1></div>
          <Story game={game} busy={busy} core button="確認背景，選擇實驗室" action={confirm} />
        </div>
      </section>} />
  </Frame>
  if ((step === 'chat' || step === 'ending') && game.play) return <Frame home={goHome}>
    <div className="conversation-frame">
      {error && <p className="alert" role="alert">{error}</p>}
      {step === 'chat' ? <Chat game={game} sync={sync} /> : <EndingScreen game={game} sync={sync} />}
    </div>
  </Frame>
  return <Frame home={goHome} core={core}>
    <section className={step === 'lab' ? 'workbench route-workbench' : 'workbench'}>
      <Progress current={step} core={core} />
      <div className="sheet">
        <div className="sheet-heading">
          <p className="eyebrow">{step === 'story' ? '研究生背景檔案' : step === 'lab' ? '港南大學' : '研究所入學資料'}</p>
          <h1 tabIndex={-1} ref={heading}>{title}</h1>
          {step === 'profile' && <p>為一名虛構研究生建檔。請使用虛構資料。</p>}
          {step === 'attributes' && <p>最多可分配 {POINTS.total} 點。每項可配置 {POINTS.min} 至 {POINTS.max} 點，也可以保留未用點數。</p>}
          {step === 'lab' && <p>查閱實驗室資料與學生留言，再選擇你的指導教授。</p>}
        </div>
        {error && <div role="alert" className="alert">{error}</div>}
        {step === 'profile' && <Profile profile={draft.player_profile} busy={busy} submit={submit} core={core}
          change={player_profile => change({ ...draft, player_profile })} />}
        {step === 'attributes' && <>
          {game.generation_error && <p role="status" className="alert">{generationMessages[game.generation_error]}</p>}
          <div className="budget"><div><span>剩餘點數</span><output aria-live="polite" aria-label="剩餘點數">{remaining}</output></div>
            <progress aria-label="已分配點數" value={POINTS.total - remaining} max={POINTS.total} />
          </div>
          <div className="attribute-list">
            {ATTRIBUTE_KEYS.map(key => {
              const { name, description } = ATTRIBUTES[key]
              const value = draft.main_attributes[key]
              return <section className="attribute" key={key}>
                <div><h2>{name}</h2><p>{description}</p>
                  <input className="attribute-slider" type="range" aria-label={name + '滑桿'} min={POINTS.min}
                    max={Math.min(POINTS.max, value + remaining)} step={1} value={value} disabled={busy}
                    onChange={event => adjust(key, Number(event.target.value) - value)} />
                </div>
                <div className="counter">
                  <button aria-label={'減少' + name} disabled={busy || value <= POINTS.min} onClick={() => adjust(key, -1)}>−</button>
                  <span aria-label={name + '點數'}>{value}</span>
                  <button aria-label={'增加' + name} disabled={busy || remaining === 0 || value >= POINTS.max} onClick={() => adjust(key, 1)}>+</button>
                </div>
              </section>
            })}
          </div>
          <div className="sheet-actions">
            <button className="secondary" disabled={busy} onClick={() => { void act(async () => { await flush('profile') }) }}>返回個人檔案</button>
            <button className="primary on-paper" disabled={busy || !validAllocation} onClick={generate}>{game.generation_error ? '重新生成' : '生成背景故事'}</button>
          </div>
        </>}
        {running && <div className="waiting">
          <Mark large />
          <ol aria-live="polite">{Object.entries(stageLabels).map(([key, text]) =>
            <li key={key} aria-current={game.generation_stage === key ? 'step' : undefined}>{text}</li>)}</ol>
          <p>你可以離開此頁，稍後從本機存檔查看結果。</p>
          {error && <button className="secondary" onClick={() => setPollVersion(pollVersion + 1)}>重新連線</button>}
        </div>}
        {step === 'story' && approved && <Story game={game} busy={busy} core={core}
          button={reading ? '返回實驗室選擇' : '保存角色並前往實驗室選擇'}
          action={() => {
            if (enter) enter(game.game_id)
            else if (reading) setReading(false)
            else void act(async () => sync(await api.lab(game.game_id, game.revision)))
          }} />}
        {step === 'lab' && <Laboratory game={game} sync={sync} readStory={() => setReading(true)} />}
        {!running && !approved && <p className="save-status" role="status">
          {saveStatus === 'saved' ? '已儲存至本機' : saveStatus === 'pending' ? '有尚未同步的變更' : '暫時無法同步存檔'}
          {saveStatus === 'error' && <button className="secondary" onClick={() => { void act(async () => { await flush() }) }}>重試儲存</button>}
        </p>}
      </div>
    </section>
  </Frame>
}

function App({ core, direct }: { core: boolean; direct: boolean }) {
  const [initial, setInitial] = useState<PublicGame | null>(null)
  const [chat, setChat] = useState<{ characterId?: string; restored?: CoreView; direct?: boolean }>()
  const [saves, setSaves] = useState<SaveSummary[]>([])
  const [busy, setBusy] = useState(core || Boolean(getSaveId(core)))
  const [error, setError] = useState('')
  const createId = useRef<string | null>(null)
  const listRequest = useRef(0)

  async function loadSaves() {
    const request = ++listRequest.current
    try {
      const entries = await api.list()
      if (request === listRequest.current) setSaves(entries.filter(save => (save.entry === 'core') === core))
    } catch (failure) {
      if (request === listRequest.current) setError(messageOf(failure))
    }
  }

  async function remove(id: string) {
    await api.remove(id)
    listRequest.current++
    forgetDraft(id)
    setSaves(entries => entries.filter(save => save.game_id !== id))
  }

  async function open(id: string, create = false) {
    setBusy(true)
    setError('')
    try {
      const game = create ? await api.create(id, core ? 'core' : undefined) : await api.get(id)
      if ((game.entry === 'core') !== core) throw new Error('找不到這個入口的存檔。')
      const chatting = core && !create && getSaveId(true) === id && game.generation_status === 'approved'
        && new URLSearchParams(location.search).get('chat') === '1'
      setSaveId(id, core, chatting)
      setInitial(game)
      if (chatting) setChat({ characterId: id })
      createId.current = null
    } catch (failure) {
      if (create && failure instanceof RequestError && failure.status === 410) createId.current = null
      setError(messageOf(failure))
      setSaveId(null, core)
      void loadSaves()
    } finally { setBusy(false) }
  }

  useEffect(() => {
    async function start() {
      try {
        if (core && direct && (await coreStatus()).debug) { setChat({ direct: true }); return }
        const id = getSaveId(core)
        if (id) { await open(id); return }
        await loadSaves()
      } catch (failure) {
        setError(messageOf(failure))
        await loadSaves()
      } finally { setBusy(false) }
    }
    void start()
  }, [])

  function enter(id: string) {
    setSaveId(id, true, true)
    setChat({ characterId: id })
  }

  async function resume() {
    setBusy(true)
    setError('')
    try {
      const restored = await restoreCoreGame()
      if (!restored) throw new Error('找不到目前模式的上一局。可從角色存檔開啟或開始新遊戲。')
      if (restored.character) setSaveId(restored.character.id, true, true)
      setChat({ restored })
    } catch (failure) {
      setError(messageOf(failure))
    } finally { setBusy(false) }
  }

  function characterEntry(id?: string) {
    setChat(undefined)
    setSaveId(id ?? null, true)
    if (id && initial?.game_id === id) return
    setInitial(null)
    if (id) void open(id)
    else void loadSaves()
  }

  if (chat) return <CoreChat {...chat} onEntry={chat.direct ? undefined : characterEntry} />
  if (initial) return <Character key={initial.game_id} initial={initial} home={() => {
    setSaveId(null, core)
    setInitial(null)
    void loadSaves()
  }} enter={core ? enter : undefined} />
  return <Home core={core} busy={busy} error={error} saves={saves} remove={remove} open={id => { void open(id) }}
    resume={core && hasSavedCoreGame() ? () => { void resume() } : undefined}
    start={() => { createId.current ??= crypto.randomUUID(); void open(createId.current, true) }} />
}

const query = new URLSearchParams(location.search)
const legacy = query.get('legacy') === '1' || Boolean(getSaveId(false))
createRoot(document.getElementById('root')!).render(<App core={!legacy} direct={query.get('core-test') === '1'} />)
