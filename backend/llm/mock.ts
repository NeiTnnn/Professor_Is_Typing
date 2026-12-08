import { resolveEvidence, storySentences } from './evidence.ts'
import type { StorySource } from './evidence.ts'
import type { BackgroundRole, LlmProvider, ProviderRequest } from './provider.ts'
import { BACKGROUND_LENGTH, coreFactCategories, factCategories, renderGeneratedStory } from './schemas.ts'
import type { CoreFactSelections, FactSelections, GeneratedStory } from './schemas.ts'

function coreBackground(role: BackgroundRole): GeneratedStory {
  const { player_profile: profile, main_attributes: ability } = role
  const academic = ability.academicAbility >= 7
    ? '大學專題時，你曾把分散的資料整理成可供同學核對的結果，也因此開始想把問題追得更深。'
    : '大學專題時，你曾在整理資料時卡住，靠著同學一起對照步驟，才慢慢看清問題。'
  const resource = ability.personalResources >= 7
    ? '家人能在生活費上給你一些支援；熟識的同學也願意交換資料，但你仍得自己整理問題，才有機會用上這些幫助。'
    : '家裡能幫上的不多，生活費和教材得仔細安排。缺少熟識的學術聯絡人時，你會先查圖書館的資料，再找同學核對。'
  const choice = ability.resilience >= 7
    ? '你知道徐教授說話直接、要求明確，卻願意接受這種討論方式，把它當成讓研究想法更紮實的機會。'
    : '你聽說徐教授說話直接、要求明確，雖然有些擔心自己在壓力下能否說清楚，仍希望在指導中把基礎補起來。'
  const relationship = (ability.familiarity ?? 1) >= 8
    ? '幾次討論後，徐教授已熟悉你整理資料的習慣，偶爾會肯定你把問題先想清楚再來問。你和他說話比起初自在，但也知道他對態度和承諾仍有自己的標準。'
    : (ability.familiarity ?? 1) >= 4
      ? '你和徐教授討論過幾次，他知道你願意整理問題再來請教，卻還沒有熟到可以隨意猜測他的意思。你逐漸摸清他的要求，說話時仍會保留一點距離。'
      : '你和徐教授只有幾次必要的研究討論，還摸不清他對你的印象。每次傳訊息前，你都會再看一遍措辭；這份拘謹並不代表他已經對你不滿。'
  return {
    background_resources: `你準備進入${profile.field}${profile.degree === 'doctorate' ? '博士班' : '碩士班'}，最近常在課後留下來翻以前做過的研究筆記。${academic}${resource}這些經驗讓你明白，手邊有什麼資源是一回事，能否把它用在真正想追的問題上又是另一回事。`,
    theory_practice: `你想繼續研究自己在${profile.field}接觸的問題，也好奇人工智慧和電腦科學理論能否提供另一種理解問題的方法。這個方向對你可能熟悉，也可能是需要補足基礎的跨領域嘗試。徐教授在研究討論中重視論證、專業態度和信用，對問題會直接指出不夠扎實之處。${choice}你選擇向他請教，希望有人願意認真對待你提出的想法。`,
    research_efficiency: `${relationship}平常遇到研究上的難題，你會先整理目前知道的部分，再決定要不要請教他。最近課業和研究安排擠在一起，你開始留意自己的步調，也在想碰上做不到的事時該怎麼開口。徐教授的訊息隨時可能傳來，你還不知道接下來的談話會走向哪裡。`,
  }
}

function coreExtract(sources: StorySource[]): CoreFactSelections {
  const groups = Object.fromEntries(coreFactCategories.map(category => [category, [] as number[]])) as CoreFactSelections['facts']
  const choose = (category: keyof CoreFactSelections['facts'], pattern: RegExp) => {
    const found = sources.find(source => pattern.test(source.text))
    if (found) groups[category] = [found.id]
  }
  choose('academic_experience', /大學專題/)
  choose('financial_resources', /生活費/)
  choose('student_connections', /同學/)
  choose('research_motivation', /想繼續研究/)
  choose('professor_choice', /選擇向他請教/)
  choose('professor_relationship', /你和徐教授|幾次討論後/)
  return { facts: groups }
}

function byScore(score: number, [lowest, low, middle, high]: readonly [string, string, string, string]) {
  if (score === 1) return lowest
  if (score <= 3) return low
  if (score <= 7) return middle
  return high
}

function background({ player_profile: profile, hidden_attributes: hidden }: BackgroundRole): GeneratedStory {
  const clean = (value: string) => value.replace(/[\r\n\t]+/g, ' ')
  const brief = (value: string, limit: number) => {
    const text = clean(value)
    return text.length > limit ? text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…' : text
  }
  const field = clean(profile.field)
  const degree = profile.degree === 'master' ? '碩士班' : '博士班'
  const { academicAbility: work, personalResources: network, resilience: stress } = hidden
  const theory = byScore(work['理論基礎'], [
    '你能照講義重做例題，但換一組資料就不知該從哪個假設查起，得請組員逐步示範。',
    '你能照已完成的範例重做推導，碰到課堂沒教的條件時，得請組員指出缺少的假設。',
    '你能把課堂方法用在熟悉資料，等到資料的分布變了，仍得請組員一起檢查假設。',
    '你擅長從推導找出結果偏差的根源，指出被忽略的假設，替組員省下反覆試錯的時間。',
  ])
  const practice = byScore(work['實作能力'], [
    '第一次搭測試時，你卡在基本設定，得請同學帶著跑完流程，當天才重現原本的結果。',
    '你照教學能把熟悉的測試跑起來，但遇到套件版本不同，就得跟同學逐項對照設定。',
    '你能自己搭起小型測試，換到陌生工具時，排查錯誤卻比預期多耗了一個下午。',
    '你把不穩定的案例整理成可重現的測試，精準找出設定差異，讓組員一次就能接手。',
  ])
  const practiceLimit = byScore(work['實作能力'], [
    '下次換資料，你得先請同學指出從哪份紀錄查錯，避免整個測試停在同一步。',
    '資料格式一變，你得先比對組員已驗證的設定，才能繼續整理新的輸出。',
    '把測試擴大到整批資料時，你還得預留時間讓同學複查部分結果。',
    '接到來源不同的資料，你仍會先做小規模驗證，確認結果能沿用到新情境。',
  ])
  const experience = byScore(work['研究經驗'], [
    '大學做小組專題時，你從整理試做紀錄入手，連怎麼把主題縮成可以查證的問題都得請組員帶著做。',
    '大學做小組專題時，你能照分工整理試做紀錄，但還需要組員幫忙把主題改成可以查證的問題。',
    '大學做小組專題時，你能接手範圍清楚的比較工作，遇到新的結果卻還需要組員幫忙收斂問題。',
    '大學做小組專題時，你熟練地把大題目拆成可驗證的小問題，找出真正值得追查的變因供全組參考。',
  ])
  const efficiency = byScore(work['工作效率'], [
    '任務一多，你會漏掉早該完成的步驟，必須和組員每天確認進度才能把結果交上去。',
    '你照清單能交出單一任務，但幾件事撞在一起時，得請組員一起重排順序。',
    '有清楚期限時，你能準時交第一版，臨時加做比較時卻容易低估重跑的時間。',
    '你很擅長分清先後，期限吃緊時也能提前交出可驗證的版本，讓組員有時間複查。',
  ])
  const outcome = byScore(work['學術紀錄'], [
    '你留下的一次測試結果能用，其他過程散在筆記裡，結報前要和組員重新核對設定。',
    '你留下一次可用的比較結果，測試條件還需要組員一起補進報告才能重做。',
    '你整理出可重做的結果對照表，不過幾次中途修訂還得回頭翻舊筆記。',
    '你把每次修訂和測試條件整理得清楚，組員照著交付的紀錄就能重做結果。',
  ])
  const resources = [
    byScore(network['經濟獨立'], [
      '你得先湊齊房租和生活費，臨時需要買教材時，只能先借二手書。',
      '你的收入勉強付得起房租，碰上額外支出就得挪動生活預算。',
      '手上的存款能支付房租，教材或交通費突然增加時仍得縮減預算。',
      '你已備妥房租和應急金，能有餘裕處理開學時突發的生活支出。',
    ]),
    byScore(network['學術人脈'], [
      '沒有熟識的學術聯絡人，連找方法資料也得從系上公開公告查起。',
      '你能從講座打聽入門資料，遇到研究上的疑問仍少有熟人可問。',
      '讀書會成員能推薦入門文獻，跨領域的問題仍得靠你另外找人。',
      '熟識的讀書會成員會幫你找對領域的文獻，只要先整理研究問題。',
    ]),
    byScore(network['學生人脈'], [
      '你與舊同學少有往來，沒人能幫忙核對課程資訊，只好自己查。',
      '同學偶爾會轉發選課消息，但你還找不到能一起預習的夥伴。',
      '有同學會幫你核對課表，要找人一起做練習時卻未必約得到。',
      '你和同學保持密切聯繫，約好時段便能互查課程資訊和練習。',
    ]),
    byScore(network['外部機會'], [
      '你還沒有校外面談可赴，只能自己找公開職缺並從頭準備資料。',
      '你只找到零星的校外徵才訊息，時段合得上才有機會遞申請。',
      '校外有一個合適的兼職可投，隔週衝堂還是可能讓你去不了。',
      '校外已邀你談一份與研究相關的兼職，你正確認開學後的時段。',
    ]),
    byScore(network['家庭背景'], [
      '家裡暫時抽不出人手或預算，找房和搬家的幾筆費用都得自理。',
      '家人可以幫你打聽租屋，搬家費和後續生活開銷仍要自己負擔。',
      '家人答應分擔首次搬家費，日後的租金和生活支出得自己安排。',
      '家裡能支援搬家和首月生活費，你已和家人談妥範圍及時間。',
    ]),
  ]
  const reaction = byScore(stress['情緒穩定'], [
    '當眾被點出錯誤，你會慌到漏聽後半段，得請人再說一次。',
    '收到尖銳回饋時，你得停一下，才聽得進接下來的細節。',
    '平常能聽完建議，但趕稿時突然被要求重做，你還是會亂了節奏。',
    '就算突然被要求重做，你也能穩住情緒記下每一項建議。',
  ])
  const disagreement = byScore(stress['衝突耐受'], [
    '面對分工爭執，你常說不出立場，最後要請同學代為轉達。',
    '分工有爭議時，你多半得私下把顧慮告訴同學才能說清楚。',
    '能和熟人談清楚分工，碰到意見強硬的人還是容易退讓。',
    '分工出現爭執時，你能梳理彼此的顧慮並協調出可行做法。',
  ])
  const confidence = byScore(stress['自我肯定'], [
    '即使手上有可用的結果，你也容易全盤懷疑，得先找同學核對。',
    '你敢拿出做熟的部分，遇到質疑時還需要同學提醒你已有依據。',
    '你能說出自己的判斷依據，但剛試的方法被質疑時容易收回提議。',
    '你能清楚說明已驗證的成果，也大方承認手上還缺哪些證據。',
  ])
  const recovery = byScore(stress['壓力恢復'], [
    '一次試做失敗就可能拖掉整晚，得等隔天有人陪你重跑才重新動手。',
    '試做失敗後，你通常得先完成熟悉的小任務，隔天才敢回頭排查。',
    '平時散步後能回去修稿，連著幾次受挫時卻得重新安排隔天的工作。',
    '你很會從挫折中找回節奏，短暫停一下就能排出可執行的下一步。',
  ])
  const opening = `你收到${degree}的報到通知。你大學念${field}，還在準備入學資料。`
  const resourceText = resources.join('')
  const personal = [
    profile.motivation ? `你在入學資料寫下動機：「${brief(profile.motivation, 45)}」。` : '',
    profile.age ? `你今年 ${profile.age} 歲。` : '',
    profile.description ? `你的自我介紹寫著：「${brief(profile.description, 32)}」。` : '',
    profile.gender ? `你用「${clean(profile.gender)}」描述自己的性別。` : '',
  ].reduce((result, detail) =>
    opening.length + result.length + detail.length + resourceText.length <= BACKGROUND_LENGTH.paragraphs.background_resources
      ? result + detail : result, '')
  return {
    background_resources: opening + personal + resourceText,
    theory_practice: theory + practice + practiceLimit,
    research_efficiency: experience + efficiency + outcome + reaction + disagreement + confidence + recovery,
  }
}

function extract(story: string, sources: StorySource[]): FactSelections {
  const [background, academic, research] = story.split('\n\n')
  const sentences = (section: string) => section?.match(/[^。]+。/gu) ?? []
  const [strength, , weakness] = sentences(academic)
  const researchSentences = sentences(research)
  const lines = [
    researchSentences[0], strength, weakness, ...sentences(background).slice(-5), researchSentences.at(-1),
  ]
  const facts = Object.fromEntries(factCategories.map((category, index) => {
    const fact = lines[index] ?? ''
    return [category, [sources.find(source => source.text === fact)?.id
      ?? sources.find(source => fact && source.text.includes(fact))?.id ?? 0]]
  })) as FactSelections['facts']
  return { facts }
}

export class MockProvider implements LlmProvider {
  readonly kind = 'mock'
  readonly model = 'mock-narrative-v4'

  async run({ input, signal }: ProviderRequest) {
    signal.throwIfAborted()
    if (input.task === 'generate') return { output: input.role.professor ? coreBackground(input.role) : background(input.role) }
    if (input.task === 'extract') return { output: input.core ? coreExtract(input.sources) : extract(input.story, input.sources) }
    const sentences = storySentences(input.story)
    const core = Boolean(input.role.professor)
    const expected = resolveEvidence(core ? coreExtract(sentences) : extract(input.story, sentences), sentences, core).data?.facts
    const passed = input.story === renderGeneratedStory(core ? coreBackground(input.role) : background(input.role))
      && expected !== undefined && input.facts.facts.length === expected.length
      && input.facts.facts.every((fact, index) =>
        fact.category === expected[index].category
        && fact.fact === expected[index].fact
        && fact.evidence === expected[index].evidence)
    if (passed) return { output: { decision: { verdict: 'accept' } } }
    return { output: { decision: {
      verdict: 'repair_story', code: 'attribute_conflict', detail: '故事或事實與測試角色資料不一致。',
      source_id: 1, quote: input.sources[0]?.text.slice(0, 80) ?? '',
      profile_field: null, comparison_quote: null,
      revision_instruction: '依照原始角色資料重建完整故事與事實。',
    } } }
  }
}
