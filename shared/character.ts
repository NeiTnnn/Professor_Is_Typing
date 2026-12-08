import { z } from 'zod'

// 暫定數值配置。前端與後端使用同一份定義。
export const POINTS = { min: 1, max: 10, total: 22, hiddenMin: 1, hiddenMax: 10 } as const
export const CHARACTER_SCHEMA_VERSION = 1
export const ATTRIBUTES = {
  academicAbility: {
    name: '學術能力', description: '你的專業知識、研究經驗，以及獨立解決問題的能力。',
    hidden: ['理論基礎', '實作能力', '研究經驗', '工作效率', '學術紀錄'],
  },
  personalResources: {
    name: '背景資源', description: '你所擁有的人脈、經濟條件，以及來自外界的支持。',
    hidden: ['經濟獨立', '學術人脈', '學生人脈', '外部機會', '家庭背景'],
  },
  resilience: {
    name: '抗壓能力', description: '面對挫折、衝突與高壓環境時，維持冷靜的能力。',
    hidden: ['情緒穩定', '衝突耐受', '自我肯定', '壓力恢復'],
  },
  familiarity: {
    name: '師生交情', description: '你與教授過往的相處經驗，以及彼此建立的信任。',
    hidden: ['認識時間', '合作經驗', '私人交情', '過往信用', '教授認可'],
  },
} as const
export type AttributeKey = keyof typeof ATTRIBUTES
export const ATTRIBUTE_KEYS = Object.keys(ATTRIBUTES) as AttributeKey[]

const score = z.number().int().min(POINTS.min).max(POINTS.max)
const attributesShape = z.strictObject({
  academicAbility: score, personalResources: score, resilience: score, familiarity: score,
})
export type MainAttributes = z.infer<typeof attributesShape>
export const sumAttributes = (values: MainAttributes) =>
  ATTRIBUTE_KEYS.reduce((total, key) => total + values[key], 0)
export const mainAttributesSchema = attributesShape.refine(
  values => sumAttributes(values) <= POINTS.total, { message: '配置超過可用點數。' },
)
export const initialAttributes: MainAttributes = {
  academicAbility: POINTS.min, personalResources: POINTS.min,
  resilience: POINTS.min, familiarity: POINTS.min,
}

export const PROFILE_LIMITS = { name: 32, field: 60, gender: 24, ageMin: 16, ageMax: 100, motivation: 240, description: 360 } as const
const text = (maximum: number) => z.string().trim().max(maximum)
export const draftProfileSchema = z.strictObject({
  name: text(PROFILE_LIMITS.name),
  nickname: text(PROFILE_LIMITS.name).optional(),
  field: text(PROFILE_LIMITS.field),
  degree: z.enum(['', 'master', 'doctorate']),
  gender: text(PROFILE_LIMITS.gender),
  age: z.number().int().min(PROFILE_LIMITS.ageMin).max(PROFILE_LIMITS.ageMax).nullable(),
  motivation: text(PROFILE_LIMITS.motivation),
  description: text(PROFILE_LIMITS.description),
})
export const profileSchema = draftProfileSchema.extend({
  name: text(PROFILE_LIMITS.name).min(1, '請輸入姓名或暱稱。'),
  field: text(PROFILE_LIMITS.field).min(1, '請輸入大學就讀領域。'),
  degree: z.enum(['master', 'doctorate'], { error: '請選擇攻讀學位。' }),
})
export const coreProfileDefaults = { degree: 'master', motivation: '', description: '' } as const
export type DraftProfile = z.infer<typeof draftProfileSchema>
export type PlayerProfile = z.infer<typeof profileSchema>
export const emptyProfile: DraftProfile = {
  name: '', field: '', degree: '', gender: '', age: null, motivation: '', description: '',
}
