import type { CoreEnding } from '../../shared/core.ts'
import type { State } from './engine.ts'
import { secretStory } from './special.ts'
import { xu } from './story.ts'

const normalStory = xu.hiddenTruth + ' 你可以對表達方式負責，同時保留合理的學術質疑。教授的情緒也不能使所有責備都變得合理。'

export function endingFor(state: State): CoreEnding | undefined {
  if (!state.outcome) return
  if (state.endingId === 'E02' && state.node === 'NS2' && state.progress?.special.status === 'succeeded') {
    return { id: 'E02', title: '攻守易位', description: '這一次，輪到教授感到不安了。', story: secretStory }
  }
  if (state.endingId === 'E03' && state.endingReason === 'voluntary_exit') {
    return { id: 'E03', title: '自願退出實驗室', description: '你選擇結束與徐教授的指導關係。',
      story: '這場對話以你的離開決定告終。已發生的爭執與尚未處理的事情，仍以實際遊玩紀錄為準。' }
  }
  return state.outcome === 'win'
    ? { id: 'E01', title: '和平落幕', description: '徐教授放下了這次的爭執。', story: normalStory }
    : { id: 'E00', title: '關係破裂', description: '徐教授終止了談話。', story: normalStory }
}
