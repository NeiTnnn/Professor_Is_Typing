import { join } from 'node:path'
import { Budget, capMicros, initializeLedger, ledgerFile } from './budget.ts'

const path = join(process.cwd(), 'runs', ledgerFile)
if (process.argv[2] === 'init') {
  initializeLedger(path)
  console.log('已建立 Core MVP 預算帳本。')
} else if (process.argv[2] === 'report') {
  const budget = new Budget(path)
  try {
    const entries = budget.entries()
    const sum = (get: (entry: typeof entries[number]) => number) => entries.reduce((total, entry) => total + get(entry), 0)
    const estimatedMicros = sum(entry => entry.estimatedMicros)
    const uncertainMicros = sum(entry => entry.uncertainMicros)
    console.log(JSON.stringify({
      calls: entries.filter(entry => entry.reservedMicros > 0).length,
      blocked: entries.filter(entry => entry.status.startsWith('blocked')).length,
      retries: entries.filter(entry => entry.reservedMicros > 0 && entry.attempt > 1).length,
      input: sum(entry => entry.usage?.input ?? 0), output: sum(entry => entry.usage?.output ?? 0),
      reasoning: sum(entry => entry.usage?.reasoning ?? 0), cached: sum(entry => entry.usage?.cached ?? 0),
      estimatedMicros, uncertainMicros, remainingMicros: capMicros - estimatedMicros - uncertainMicros, entries,
    }, null, 2))
  } finally { budget.close() }
} else {
  throw new Error('Expected init or report')
}
