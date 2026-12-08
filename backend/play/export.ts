import { endingLabels } from '../../shared/play.ts'
import type { ExportFile } from '../../shared/play.ts'
import type { TaskRecord } from '../llm/pipeline.ts'
import { stringifySafe } from '../llm/redact.ts'
import { publicGame } from '../state.ts'
import type { CharacterState } from '../state.ts'
import type { SaveStore } from '../store.ts'
import { publicInformation } from './catalog.ts'

function usage(records: TaskRecord[]) {
  const aggregate = (rows: TaskRecord[]) => rows.reduce((sum, row) => ({
    calls: sum.calls + 1, input: sum.input + (row.token_usage?.input ?? 0), output: sum.output + (row.token_usage?.output ?? 0),
    total: sum.total + (row.token_usage?.total ?? 0), reasoning: sum.reasoning + (row.token_usage?.reasoning ?? 0),
    without_usage: sum.without_usage + Number(!row.token_usage),
  }), { calls: 0, input: 0, output: 0, total: 0, reasoning: 0, without_usage: 0 })
  function groups(keyOf: (record: TaskRecord) => string) {
    const grouped = new Map<string, TaskRecord[]>()
    for (const record of records) {
      const key = keyOf(record)
      const rows = grouped.get(key)
      if (rows) rows.push(record)
      else grouped.set(key, [record])
    }
    return Object.fromEntries([...grouped].map(([key, rows]) => [key, aggregate(rows)]))
  }
  return { total: aggregate(records), by_provider: groups(item => item.provider), by_turn: groups(item => String(item.turn ?? 'outside-turn')),
    by_task_model_version: groups(item => [item.task_name, item.model, item.prompt_version].join('/')) }
}

export function makeExports(game: CharacterState, store: SaveStore, developer: boolean,
  secrets: string[]): Record<ExportFile, string> {
  const play = game.play!
  const publicState = publicGame(game)
  const survival = publicState.play?.survival
  const records = store.tasks(game.game_id)
  const information = publicInformation(play.professor, play.acquired)
  const titles = new Map(information.map(item => [item.information_id, item.title]))
  const json = (value: unknown) => JSON.stringify(JSON.parse(stringifySafe(value, secrets)), null, 2) + '\n'
  const text = (value: string) => JSON.parse(stringifySafe(value, secrets)) as string
  const ending = play.ending ? endingLabels[play.ending.code] : '進行中'
  const conversation = ['# ' + play.professor.profile.name + '｜聊天紀錄', ...play.messages.map(message =>
    '## ' + message.speaker + ' · ' + message.time + ' · ' + message.id + '\n\n' + message.text
    + (message.evidence_ids.length ? '\n\n引用情報｜' + message.evidence_ids.map(id => titles.get(id)).filter(Boolean).join('、') : ''),
  )].join('\n\n')
  const review = play.review
  const reviewReference = (note: NonNullable<typeof review>['best']) => note
    ? note.comment + '\n\n訊息 ' + note.message_id + '：' + (play.messages.find(item => item.id === note.message_id)?.text ?? '') : '—'
  const reviewText = ['# ' + ending, play.ending?.reason, ...(survival ? [
    '教授' + survival.mood + ' · ' + { continues: '仍可能追究', paused: '暫停追究', dropped: '停止追究' }[survival.pursuit],
    survival.dissatisfaction,
    survival.conditions ? '談定條件｜' + survival.conditions : '',
    ...(survival.promises.length ? ['## 尚待履行的承諾', ...survival.promises.map(item =>
      '- ' + item.text + '（' + (item.accepted ? '教授已接受' : '教授未接受') + '）')] : []),
  ] : []), ...(review ? [
    '## ' + review.title, review.summary, '## 談判策略', review.strategies.join('、'),
    '## 最有效的一則', reviewReference(review.best), '## 最危險的一則', reviewReference(review.riskiest),
    '## 引用的情報', review.evidence.join('、') || '—', '## 錯過的機會', review.missed.join('\n') || '—',
    '## 教授的印象', review.impression, review.joke,
  ] : ['評鑑尚未生成。'])].filter(Boolean).join('\n\n')
  return {
    'final-state.json': json(developer ? game : publicState),
    'conversation.md': text(conversation) + '\n',
    'event-history.json': json(developer ? { event: play.professor.event, initial: play.initial_psychological,
      turns: play.turns, ending: play.ending, memory: play.memory } : { event: play.event, ending: play.ending, survival,
      turns: play.turns.map(turn => ({ number: turn.number, message_id: turn.message_id, reply_ids: turn.reply_ids,
        evidence_ids: turn.evidence_ids, disclosures: turn.disclosures, mental_energy: turn.after.mental_energy })) }),
    'final-review.md': text(reviewText) + '\n',
    'llm-task-log.jsonl': records.map(record => stringifySafe(developer ? record : {
      task_name: record.task_name, prompt_version: record.prompt_version, timestamp: record.timestamp,
      provider: record.provider, model: record.model, validation: record.validation, token_usage: record.token_usage,
      turn: record.turn, depends_on: record.depends_on, duration_ms: record.duration_ms, retry_count: record.retry_count,
    }, secrets)).join('\n') + '\n',
    'usage-summary.json': json({ game: usage(records), ...(developer ? {
      project: usage(store.tasks()), paid_budget_accounting: store.paidUsage(),
    } : {}) }),
  }
}

