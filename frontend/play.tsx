import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { PublicGame } from '../shared/api.ts'
import { endingLabels, exportFiles } from '../shared/play.ts'
import type { AcquiredInformation, LabEntry, Message, PublicPlay } from '../shared/play.ts'
import { api } from './api.ts'
import './play.css'

const errorText = (failure: unknown) => failure instanceof Error ? failure.message : '暫時無法完成。'
const statusText: Record<string, string> = {
  budget: '已達本機 API 用量上限。進度已保存，額度可用後可重試。',
  timeout: '回覆逾時。進度已保存，可以重試。',
  interrupted: '本機服務上次中斷。可以從同一筆請求重試。',
  invalid_output: '模型這次的回覆未通過檢查。可以重試。',
  refused: '這次的模型請求未完成。可以重試。',
  output_limit: '模型已達單次輸出上限。可調整供應商設定後再試。',
}
const reliability: Record<AcquiredInformation['reliability'], string> = {
  verified: '可核對', rumor: '未證實', conditional: '有條件', player_claim: '你的說法', professor_claim: '教授說法',
}
const readerTabs = ['實驗室官網', '匿名論壇', '私人情報'] as const

function Official({ lab }: { lab: LabEntry }) {
  const { professor } = lab
  const site = professor.laboratory
  return <div className={'lab-site ' + site.theme}>
    <header><p>港南大學研究室</p><h2>{site.name}</h2><span>{professor.name} · {professor.title}</span></header>
    <div className="lab-columns">
      <section><h3>教授介紹</h3><p>{professor.bio}</p>
        <p>{professor.education} · {professor.age} 歲 · {professor.gender}</p>
        <ul>{professor.career.map(item => <li key={item}>{item}</li>)}</ul>
        <h3>研究方向</h3><ul>{professor.research.map(item => <li key={item}>{item}</li>)}</ul>
        <h3>研究成果</h3><ul>{site.publications.map(item => <li key={item}>{item}</li>)}</ul>
      </section>
      <section>
        <h3>實驗室文化</h3><p>{site.culture}</p>
        <h3>成員介紹</h3><ul>{site.members.map(item => <li key={item}>{item}</li>)}</ul>
        <h3>招生與畢業</h3><p>{site.admissions}</p><p>{site.graduation}</p>
        <h3>指導理念</h3><p>{site.philosophy}</p>
        <h3>聯絡資訊</h3><p>{site.contact}</p>
      </section>
    </div>
  </div>
}

function Forum({ lab }: { lab: LabEntry }) {
  return <section className="lab-forum"><h2>研究生匿名板</h2><p>留言來自匿名帳號，內容可能互相矛盾。</p>
    {lab.forum.map(post => <article key={post.id}>
      <p className="post-meta">{post.label}　·　{post.author}</p>
      <h3>{post.title}</h3><p>{post.content}</p>
    </article>)}
  </section>
}

function Information({ information }: { information: AcquiredInformation[] }) {
  return <section className="lab-intel"><h2>已取得的情報與證據</h2>
    {!information.length && <p>目前沒有情報。</p>}
    {information.map(item => <article key={item.information_id}>
      <p className="post-meta">{reliability[item.reliability]}　·　{item.source}</p>
      <h3>{item.title}</h3><p>{item.content}</p>
    </article>)}
  </section>
}

export function Laboratory({ game, sync, readStory }: {
  game: PublicGame; sync: (game: PublicGame) => void; readStory: () => void
}) {
  const [labs, setLabs] = useState<LabEntry[]>([])
  const [active, setActive] = useState('')
  const [tab, setTab] = useState<(typeof readerTabs)[number]>('實驗室官網')
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [pageRetry, setPageRetry] = useState(0)
  const selectRequest = useRef<{ professor: string; id: string } | null>(null)

  useEffect(() => {
    if (game.play) return
    let current = true
    void api.labs(game.game_id).then(entries => {
      if (!current) return
      setLabs(entries)
      setActive(previous => previous || entries[0]?.professor.professor_id || '')
    }, failure => { if (current) setError(errorText(failure)) })
    return () => { current = false }
  }, [game.game_id, Boolean(game.play), pageRetry])

  const lab = game.play?.lab ?? labs.find(item => item.professor.professor_id === active)
  const job = game.play?.job
  async function act(work: () => Promise<void>) {
    setPending(true)
    setError('')
    try { await work() } catch (failure) { setError(errorText(failure)) } finally { setPending(false) }
  }

  function openTab(next: (typeof readerTabs)[number]) {
    setTab(next)
    if (!game.play && lab && !lab.forum_read && next === '匿名論壇') void act(async () => {
      const latest = await api.forum(game.game_id, game.revision, lab.professor.professor_id)
      setLabs(entries => entries.map(item => item.professor.professor_id === lab.professor.professor_id
        ? { ...item, forum_read: true } : item))
      sync(latest)
    })
  }

  function choose() {
    if (!lab) return
    const professor = lab.professor.professor_id
    if (selectRequest.current?.professor !== professor) selectRequest.current = { professor, id: crypto.randomUUID() }
    const requestId = selectRequest.current.id
    void act(async () => {
      sync(await api.select(game.game_id, game.revision, requestId, professor))
      setConfirm(false)
    })
  }

  return <section className="lab-desk">
    {error && <p className="alert" role="alert">{error}{!lab && <button className="secondary" onClick={() => {
      setError(''); setPageRetry(value => value + 1)
    }}>重新載入實驗室</button>}</p>}
    {job && <JobStatus job={job} label="正在整理你們的過往與第一場研究事件…" retry={() => {
      void act(async () => sync(await api.retry(game.game_id, game.revision, job.request_id)))
    }} busy={pending} />}
    {!lab && !error && <p role="status">正在載入實驗室…</p>}
    {!game.play && <nav className="lab-choices" aria-label="實驗室名單">
      {labs.map(item => <button key={item.professor.professor_id} disabled={pending}
        aria-pressed={item.professor.professor_id === active}
        onClick={() => { setActive(item.professor.professor_id); setTab('實驗室官網'); setConfirm(false) }}>
        <strong>{item.professor.laboratory.name}</strong><span>{item.professor.name}</span>
      </button>)}
    </nav>}
    {lab && <>
      {lab.professor.status === 'draft' && <p className="fixture">虛構測試角色 · draft · development fixture · non-canonical</p>}
      <nav className="lab-tabs" aria-label="情報來源">
        {readerTabs.map(item => <button key={item} aria-pressed={tab === item} disabled={pending}
          onClick={() => openTab(item)}>{item}</button>)}
      </nav>
      {tab === '實驗室官網' && <Official lab={lab} />}
      {tab === '匿名論壇' && <Forum lab={lab} />}
      {tab === '私人情報' && <Information information={lab.information} />}
    </>}
    <div className="sheet-actions">
      <button className="secondary" onClick={readStory}>重讀背景故事</button>
      {!game.play && lab && !confirm && <button className="primary on-paper" disabled={pending}
        onClick={() => setConfirm(true)}>選擇{lab.professor.name}教授</button>}
    </div>
    {confirm && lab && !game.play && <section className="route-confirm" aria-label="確認指導教授">
      <p>加入{lab.professor.laboratory.name}後，這個存檔會沿著{lab.professor.name}教授的路線進行。</p>
      <button className="secondary" disabled={pending} onClick={() => setConfirm(false)}>再看看</button>
      <button className="primary on-paper" disabled={pending} onClick={choose}>確認加入</button>
    </section>}
  </section>
}

function JobStatus({ job, label, retry, busy }: {
  job: NonNullable<PublicPlay['job']>; label: string; retry: () => void; busy: boolean
}) {
  return job.status === 'running'
    ? <div className="play-wait" role="status"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>{label}</div>
    : <div className="play-failure" role="alert"><p>{statusText[job.error ?? ''] ?? '這次請求未完成。進度已保存。'}</p>
      <button className="secondary" disabled={busy} onClick={retry}>重試</button></div>
}

const referenceTabs = ['背景故事', '師生過往', '事件背景', ...readerTabs, '聊天紀錄'] as const

function References({ game, close, initialTab }: { game: PublicGame; close: () => void; initialTab: (typeof referenceTabs)[number] }) {
  const [tab, setTab] = useState<(typeof referenceTabs)[number]>(initialTab)
  const dialog = useRef<HTMLDialogElement>(null)
  const play = game.play!
  const event = play.event!
  const relationship = play.relationship!
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="play-references" ref={dialog} onCancel={event => { event.preventDefault(); close() }}
    aria-labelledby="reference-title">
    <header><h2 id="reference-title">研究資料</h2><button className="secondary" onClick={close}>關閉</button></header>
    <nav className="lab-tabs" aria-label="研究資料分類">
      {referenceTabs.map(item => <button key={item} aria-pressed={tab === item}
        onClick={() => setTab(item)}>{item}</button>)}
    </nav>
    <div className="reference-content">
      {tab === '背景故事' && <article className="reference-prose">{game.background_story}</article>}
      {tab === '師生過往' && <section>
        <p className="reference-prose">{relationship.story}</p>
        <h3>教授對你的印象</h3><p>{relationship.impression}</p>
        <h3>先前談過的承諾</h3><ul>{relationship.promises.map(item => <li key={item}>{item}</li>)}</ul>
        <h3>教授知道的背景</h3><ul>{relationship.professor_knows.map(item => <li key={item}>{item}</li>)}</ul>
        <h3>當時知道的線索</h3><ul>{relationship.player_knows.map(item => <li key={item}>{item}</li>)}</ul>
      </section>}
      {tab === '事件背景' && <article><h3>{event.title}</h3><p>{event.background}</p><p>{event.happened}</p>
        <dl className="briefing-facts">
          {Object.entries({ '你完成的工作': event.completed, '你漏掉的事': event.mistake, '教授的認知': event.professor_position,
            '先前的承諾': event.prior_commitment, '教授在意的事': event.focus }).map(([label, content]) =>
            <div key={label}><dt>{label}</dt><dd>{content}</dd></div>)}
        </dl>
      </article>}
      {tab === '實驗室官網' && <Official lab={play.lab} />}
      {tab === '匿名論壇' && (play.lab.forum_read ? <Forum lab={play.lab} /> : <p>加入前沒有閱讀這個匿名板。</p>)}
      {tab === '私人情報' && <Information information={play.lab.information} />}
      {tab === '聊天紀錄' && <ol className="transcript">{play.messages.map(item => <li key={item.id}>
        <strong>{item.speaker === 'player' ? '你' : play.lab.professor.name}</strong>
        <p>{item.text}</p>
      </li>)}</ol>}
    </div>
  </dialog>
}

const timeOf = (stamp: string) => new Date(stamp).toLocaleTimeString('zh-TW', {
  hour: '2-digit', minute: '2-digit', hour12: false,
})

function Bubble({ item, play }: { item: Message; play: PublicPlay }) {
  return <li className={'bubble-row ' + item.speaker}>
    {item.speaker === 'professor' && <span className="chat-avatar mini" aria-hidden="true">{play.lab.professor.avatar}</span>}
    <div className="bubble"><p>{item.text}</p>
      {item.speaker === 'player' && item.evidence_ids.map(id =>
        <small key={id}>引用｜{play.lab.information.find(item => item.information_id === id)?.title}</small>)}
    </div>
    <div className="bubble-meta">{item.speaker === 'player' && <span>已讀</span>}
      {item.id === 'prior-professor' ? <span>過往</span> : <time dateTime={item.time}>{timeOf(item.time)}</time>}</div>
  </li>
}

export function Chat({ game, sync }: { game: PublicGame; sync: (game: PublicGame) => void }) {
  const play = game.play!
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [attachments, setAttachments] = useState(false)
  const [references, setReferences] = useState<(typeof referenceTabs)[number] | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<{ id: string; text: string; evidence: string[] } | null>(null)
  const stream = useRef<HTMLOListElement>(null)
  const job = play.job
  const waiting = job?.status === 'running' || pending

  useEffect(() => {
    const list = stream.current
    if (list) list.scrollTop = list.scrollHeight
  }, [play.messages.length, waiting, job?.status])

  async function send(event: FormEvent) {
    event.preventDefault()
    const message = text.trim()
    if (!message || waiting || job) return
    const prior = request.current
    if (!prior || prior.text !== message || prior.evidence.join(',') !== selected.join(',')) {
      request.current = { id: crypto.randomUUID(), text: message, evidence: selected }
    }
    setPending(true)
    setError('')
    try {
      sync(await api.turn(game.game_id, game.revision, request.current!.id, message, selected))
      request.current = null
      setText('')
      setSelected([])
      setAttachments(false)
    } catch (failure) {
      setError(errorText(failure))
      try { sync(await api.get(game.game_id)) } catch { /* The same request ID remains available. */ }
    } finally { setPending(false) }
  }

  async function retry() {
    if (!job) return
    setPending(true)
    setError('')
    try { sync(await api.retry(game.game_id, game.revision, job.request_id)) }
    catch (failure) { setError(errorText(failure)) } finally { setPending(false) }
  }

  return <section className={'chat-paper ' + play.lab.professor.laboratory.theme}>
    <header className="chat-header">
      <span className="chat-avatar" aria-hidden="true">{play.lab.professor.avatar}</span>
      <div><h1>{play.lab.professor.name} 教授</h1><p>{play.event?.title}</p></div>
      <button type="button" className="secondary" onClick={() => setReferences('事件背景')}>研究資料</button>
    </header>
    <div className="energy-strip"><label htmlFor="mental">精神值 <strong>{play.mental_energy}</strong></label>
      <progress id="mental" value={play.mental_energy ?? 0} max={100} />
      <span>{play.effective_turns} / {play.max_turns} 回合</span>
    </div>
    <ol className="chat-stream" ref={stream} aria-label="對話訊息" aria-live="polite">
      {play.messages.map(item => <Bubble key={item.id} item={item} play={play} />)}
      {job?.player_message && <li className="bubble-row player"><div className="bubble"><p>{job.player_message}</p></div>
        <span className="bubble-meta">{job.status === 'running' ? '傳送中' : '待處理'}</span></li>}
    </ol>
    {job && <JobStatus job={job} label="教授正在輸入…" retry={() => { void retry() }} busy={pending} />}
    {error && <p className="alert" role="alert">{error}</p>}
    <form className="chat-compose" onSubmit={event => { void send(event) }}>
      {attachments && <fieldset className="chat-attachments">
        <legend>引用已取得的情報（選填）</legend>
        {play.lab.information.map(item => <label key={item.information_id}><input type="checkbox"
          checked={selected.includes(item.information_id)}
          disabled={waiting || (selected.length >= 6 && !selected.includes(item.information_id))}
          onChange={event => setSelected(ids => event.target.checked ? [...ids, item.information_id]
            : ids.filter(id => id !== item.information_id))} />{item.title}</label>)}
      </fieldset>}
      <div className="compose-row">
        <button type="button" className="secondary attach-button" aria-expanded={attachments} disabled={!!job || waiting}
          onClick={() => setAttachments(open => !open)}>{selected.length ? '引用情報 ' + selected.length : '引用情報'}</button>
        <textarea aria-label="輸入訊息" rows={2} maxLength={700} value={text} disabled={!!job || waiting}
          placeholder="傳送訊息給教授" onChange={event => setText(event.target.value)} />
        <button className="primary on-paper" disabled={!!job || waiting || !text.trim()}>傳送</button>
      </div>
    </form>
    {references && <References game={game} initialTab={references} close={() => setReferences(null)} />}
  </section>
}

export function EndingScreen({ game, sync }: { game: PublicGame; sync: (game: PublicGame) => void }) {
  const play = game.play!
  const ending = play.ending!
  const review = play.review
  const survival = play.survival
  const [references, setReferences] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function retry() {
    if (!play.job) return
    setPending(true)
    setError('')
    try { sync(await api.retry(game.game_id, game.revision, play.job.request_id)) }
    catch (failure) { setError(errorText(failure)) } finally { setPending(false) }
  }
  return <section className="game-report">
    <header><p>{play.event?.title} · {ending.turn} 回合</p><h1>{endingLabels[ending.code]}</h1><p>{ending.reason}</p></header>
    {survival && <section className="survival-result" aria-label="談判結果">
      <p>教授{survival.mood} · {{ continues: '仍可能追究', paused: '暫停追究', dropped: '停止追究' }[survival.pursuit]}</p>
      <p>{survival.dissatisfaction}</p>
      <p>{{ believed: '採信了部分說詞', doubted: '懷疑部分說詞', mixed: '採信一些說詞，也懷疑其他說詞',
        undecided: '對說詞的可信度尚無明確判斷' }[survival.belief_summary]}</p>
      {survival.conditions && !survival.promises.some(item => item.accepted) && <p>休戰條件｜{survival.conditions}</p>}
      {survival.promises.length > 0 && <>
        <h2>尚待履行的承諾</h2>
        <ul>{survival.promises.map(promise => <li key={promise.message_id}>
          <p>{promise.text}</p>
          <small>{promise.accepted ? '教授已接受' : '教授未接受'}{promise.deadline && ' · ' + promise.deadline}
            {promise.conditions && ' · ' + promise.conditions}</small>
        </li>)}</ul>
      </>}
    </section>}
    {play.job && <JobStatus job={play.job} label="正在整理研究生生存評鑑…" retry={() => { void retry() }} busy={pending} />}
    {error && <p className="alert" role="alert">{error}</p>}
    {review && <article>
      <p className="report-subtitle">研究生生存評鑑</p><h2>{review.title}</h2><p>{review.summary}</p>
      {review.strategies.length > 0 && <p>談判策略｜{review.strategies.join('、')}</p>}
      {([['最有效的一則', review.best], ['最危險的一則', review.riskiest]] as const).map(([label, note]) =>
        note && <section key={label}><h3>{label}</h3>
          <blockquote>{play.messages.find(item => item.id === note.message_id)?.text}</blockquote><p>{note.comment}</p>
        </section>)}
      {review.evidence.length > 0 && <><h3>引用的情報</h3><p>{review.evidence.join('、')}</p></>}
      {review.missed.length > 0 && <section><h3>錯過的機會</h3><ul>{review.missed.map(item => <li key={item}>{item}</li>)}</ul></section>}
      <h3>教授的最終印象</h3><p>{review.impression}</p><p className="report-joke">{review.joke}</p>
    </article>}
    <details><summary>回合影響</summary><div className="table-wrap"><table><thead><tr>
      {['回合', '憤怒', '信任', '不滿', '追究意願', '精神值'].map(label => <th key={label} scope="col">{label}</th>)}
    </tr></thead><tbody>{play.changes.map(change => <tr key={change.turn}><th scope="row">{change.turn}</th>
      <td>{change.anger}</td><td>{change.trust}</td><td>{change.dissatisfaction}</td><td>{change.pursuit ?? '—'}</td>
      <td>{change.mental_energy}</td></tr>)}</tbody></table></div></details>
    <div className="report-files"><h3>下載遊戲紀錄</h3>
      {exportFiles.map(file => <a key={file} href={'/api/games/' + game.game_id + '/export/' + file}>{file}</a>)}
    </div>
    <button className="secondary" onClick={() => setReferences(true)}>查看聊天紀錄</button>
    {references && <References game={game} initialTab="聊天紀錄" close={() => setReferences(false)} />}
  </section>
}

