import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import './core-help.css'

const topics = ['遊戲介紹', '角色建立', '心理狀態', '對話策略', '提示模式', '結局與回顧', '常見問題'] as const
const strategies = [
  ['道歉', '具體且真誠地承擔責任。', '這次沒及早告訴您，是我疏忽了，對不起。'],
  ['解釋', '說明合理、具體且前後一致的原因。', '整理資料時發現版本不一致，所以耽誤了。'],
  ['奉承', '適度表達肯定，過度討好也可能適得其反。', '您提醒的這一點，我之前確實沒注意到。'],
  ['承諾與協商', '針對原本的問題提出具體、可行的安排。', '我明天可以交給您，這個時間可以嗎？'],
  ['詢問', '釐清教授真正介意的問題。', '您最在意的是我沒有先告知，還是說話的方式？'],
  ['挑釁與辱罵', '可能加劇衝突，甚至使關係破裂。', '你根本不想聽我說吧。'],
  ['無關回覆', '持續逃避當前問題，可能消耗教授的耐心。', '先不說這個，老師晚餐吃什麼？'],
] as const
const questions = [
  ['一定要向教授道歉嗎？', '道歉是其中一種方式，也可以透過詢問、解釋及協商處理問題。'],
  ['為什麼教授已經消氣，遊戲卻還沒結束？', '情緒平復不代表所有事件都已解決。'],
  ['可以在同一段文字中道歉、解釋及承諾嗎？', '可以，AI 會嘗試辨識多種溝通意圖。'],
  ['為什麼重複相同回答的效果不同？', '教授目前的情緒、對話上下文及歷史溝通紀錄都會影響結果。'],
  ['AI 可能誤解我的意思嗎？', '可能。自然語言模型偶爾會出現分類及上下文理解偏差，可以嘗試更加具體地表達。'],
  ['遇到 API 或網路錯誤怎麼辦？', '依照畫面提示操作，避免連續重複提交相同請求。'],
  ['遊戲需要付費嗎？', '遊戲程式本身不另外收費，但 OpenAI API 呼叫可能產生費用，由使用者提供的 API Key 所屬帳戶負擔。'],
] as const

function HelpContent({ index }: { index: number }) {
  switch (index) {
    case 0: return <>
      <p>你是一位即將進入研究所的學生，原本期待在指導教授的帶領下展開研究。然而，一份未能如期繳交的報告，讓你不得不面對一位正在生氣的教授。</p>
      <p className="core-help-callout">但事情真的只有報告遲交這麼簡單嗎？</p>
      <p>你的目標是透過自由對話了解教授的不滿、處理雙方的衝突，並嘗試建立一個雙方能夠接受的解決方案。</p>
      <p>遊戲沒有固定對話選項，你可以道歉、解釋、詢問、協商，甚至反駁教授。你的每一次回覆都可能影響故事發展。</p>
      <h4>從角色走進故事</h4>
      <p>建立角色與分配能力 → 生成並確認背景故事 → 選擇實驗室 → 閱讀對應劇情序章 → 開啟正式聊天室。</p>
    </>
    case 1: return <>
      <h4>從你想扮演的學生開始</h4>
      <p>自訂姓名、暱稱、年齡、性別與學系，建立自己的角色。暱稱可作為對話中的稱呼；年齡、性別及暱稱為選填。</p>
      <p>能力分配使用有限點數，依你想扮演的角色調整四項能力，也可以保留未使用的點數繼續。</p>
      <dl className="core-help-cards">
        <div><dt>學術能力</dt><dd>影響教授對你研究能力的初始評價及信心。</dd></div>
        <div><dt>個人資源（配點欄位：背景資源）</dt><dd>代表經濟、學習、人際及研究資源，有助於減輕教授對你處理問題能力的疑慮。</dd></div>
        <div><dt>抗壓能力</dt><dd>提高衝突中的容錯空間，使關係不容易因情緒升高而立即破裂。</dd></div>
        <div><dt>教授熟悉度</dt><dd>代表與教授過去的互動及關係基礎，影響初始信任程度。</dd></div>
      </dl>
      <h4>你的專屬背景</h4>
      <p>AI 會依角色資料與能力生成專屬背景。背景確認頁先呈現個人經歷與資源；選擇教授的原因及你與教授的關係，會保留到該實驗室的序章再閱讀。</p>
      <p>確認背景後，前往獨立的實驗室選擇畫面，了解教授的研究方向與指導風格。舊版背景格式若無法區分，會完整保留在背景確認頁。</p>
      <p>選擇實驗室後，會先呈現該實驗室的劇情序章，點擊「開啟聊天室」才進入正式對局。返回查看背景或實驗室資料不會重新生成背景。</p>
      <p>目前只有徐教授的實驗室可選。「更多可能性」是未來規劃，本版沒有能力成長或可解鎖的其他實驗室。</p>
      <p className="core-help-callout">能力會影響初始條件與容錯空間，但不能保證勝利。</p>
    </>
    case 2: return <>
      <p>教授的反應背後，有三項不同的心理狀態。它們會隨著溝通過程改變。</p>
      <dl className="core-help-cards">
        <div><dt>怒氣 Anger</dt><dd>教授當前的憤怒及不滿程度。持續挑釁及辱罵可能造成關係破裂。</dd></div>
        <div><dt>信任 Trust</dt><dd>教授對你可靠程度及承諾的信心，會影響他是否願意接受解釋及解決方案。</dd></div>
        <div><dt>追究 Pursuit</dt><dd>代表教授仍想追究的問題，以及尚未解決的不滿。</dd></div>
      </dl>
      <p className="core-help-callout"><strong>教授不生氣，不代表你已經成功。</strong>即使情緒平復，仍須處理尚未解決的事件。</p>
      <p>可以留意教授願不願意相信你的交代，以及他是否仍在追問同一件事。這裡只介紹概念，不顯示目前對局的真實數值。</p>
    </>
    case 3: return <>
      <p>以下是各種表達方式的獨立示例，並非依序使用的通關腳本，也不保證教授會接受。</p>
      <div className="core-help-strategies">{strategies.map(([title, description, example]) =>
        <section key={title}><h4>{title}</h4><p>{description}</p><blockquote>「{example}」</blockquote></section>)}</div>
      <h4>同一句話，也要看情境</h4>
      <ul>
        <li>一次回覆可以包含多種意圖，例如同時道歉、解釋與承諾。</li>
        <li>AI 會根據目前話題及歷史對話理解回答；相同句子在不同情境中可能有不同效果。</li>
        <li>反覆使用相同策略，效果可能逐漸降低。</li>
        <li>連續敷衍及挑釁，可能造成更嚴重的後果。</li>
      </ul>
      <p className="core-help-callout">你可以維持自己的學術立場。合理的學術質疑不等於人身攻擊。</p>
      <p>對話並不只有一種解決方式。試著理解對方真正的想法，有時候，掌握資訊比一味道歉更為重要。</p>
      <p className="core-help-exploration">也許，透過一些私下的觀察，你曾發現教授不為人知的秘密……</p>
    </>
    case 4: return <>
      <p>聊天室右上方的心理回饋模式，可以隨時依自己的偏好切換。</p>
      <p>新對局預設為沉浸模式；手動選擇的模式只保留於該局。進行一段時間仍未結束時，可能出現開啟輔助模式的小字提醒，你也可以選擇「不再提示」。</p>
      <dl className="core-help-cards">
        <div><dt>沉浸模式</dt><dd>只呈現對話，依靠教授的說法判斷情緒及劇情，不額外顯示心理或事件提示。</dd></div>
        <div><dt>感知模式</dt><dd>在對話旁補充心理狀態變化的文字提示，教授頭像外框及聊天室頂部細線也會隨情緒低調變色。不是即時數字儀表，也不一定每回合都有文字提示。</dd></div>
        <div><dt>輔助模式</dt><dd>沿用感知模式的情緒色彩與心理變化文字，並補充已化解的衝突、已確認期限等劇情事件進度提示。</dd></div>
      </dl>
      <p className="core-help-callout">切換模式只是本機顯示偏好，不消耗回合、不呼叫 API，也不改變計分與勝敗。</p>
    </>
    case 5: return <>
      <p>你可能成功處理衝突、修復師生關係，也可能因衝突惡化而失敗。其他隱藏結局，留給你自行探索。</p>
      <p className="core-help-callout">若明確決定退出實驗室或終止指導關係，本局會直接結束。</p>
      <h4>結束之後，可以回看什麼？</h4>
      <ul className="core-help-features">
        <li>AI 個人化稱號與整體溝通策略分析。</li>
        <li>初始與最終心理數值、整場心理數值變化圖表。</li>
        <li>關鍵回合、做得好的地方與改善建議。</li>
        <li>本次結局允許揭露的故事真相。</li>
        <li>完整遊玩紀錄匯出。</li>
        <li>使用相同角色重新挑戰。</li>
      </ul>
      <p>AI 個人化回顧可能需要一些時間。若暫時無法生成，畫面會保留正式結局、實際數值與遊玩紀錄。</p>
    </>
    default: return <dl className="core-help-faq">{questions.map(([question, answer]) =>
      <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}</dl>
  }
}

export function CoreHelpButton() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const prefix = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    else if (!open && element.open) element.close()
    if (!open) return
    const root = document.documentElement
    const previousRoot = root.style.overflow
    const previousBody = document.body.style.overflow
    root.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    return () => {
      root.style.overflow = previousRoot
      document.body.style.overflow = previousBody
    }
  }, [open])

  function close() {
    if (dialog.current?.open) dialog.current.close()
    setOpen(false)
    trigger.current?.focus()
  }

  function select(index: number) {
    setActive(index)
    if (body.current) body.current.scrollTop = 0
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? topics.length - 1
      : event.key === 'ArrowRight' ? (index + 1) % topics.length
        : event.key === 'ArrowLeft' ? (index + topics.length - 1) % topics.length : null
    if (next === null) return
    event.preventDefault()
    select(next)
    tabs.current[next]?.focus()
  }

  return <>
    <button ref={trigger} type="button" className="core-help-trigger" onClick={() => setOpen(true)}
      aria-haspopup="dialog" aria-expanded={open}>
      <span className="core-help-icon" aria-hidden="true">?</span>遊戲說明
    </button>
    <dialog ref={dialog} className="core-help-dialog" aria-labelledby={prefix + '-title'}
      onClose={close} onCancel={event => { event.preventDefault(); close() }}>
      <div className="core-help-head">
        <div><p className="core-help-eyebrow">PROFESSOR IS TYPING</p><h2 id={prefix + '-title'}>遊戲說明</h2></div>
        <button type="button" className="core-help-close" onClick={close} aria-label="關閉遊戲說明" autoFocus>×</button>
      </div>
      <div className="core-help-layout">
        <div className="core-help-nav" role="tablist" aria-label="說明主題">
          {topics.map((topic, index) => <button key={topic} ref={element => { tabs.current[index] = element }}
            type="button" role="tab" id={prefix + '-tab-' + index} aria-controls={prefix + '-panel-' + index}
            aria-selected={active === index} tabIndex={active === index ? 0 : -1}
            onClick={() => select(index)} onKeyDown={event => navigate(event, index)}>
            <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>{topic}
          </button>)}
        </div>
        <div className="core-help-body" ref={body}>
          {topics.map((topic, index) => <section key={topic} role="tabpanel" className="core-help-panel"
            id={prefix + '-panel-' + index} aria-labelledby={prefix + '-tab-' + index} hidden={active !== index} tabIndex={0}>
            <h3>{topic}</h3><HelpContent index={index} />
          </section>)}
        </div>
      </div>
      <div className="core-help-foot"><button type="button" onClick={close}>了解，繼續遊戲</button></div>
    </dialog>
  </>
}
