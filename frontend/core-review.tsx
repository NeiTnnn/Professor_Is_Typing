import type { CoreRecap, CoreView } from '../shared/core.ts'
import './core-review.css'

type Props = { game: CoreView; onRetry?: () => void; onReplay?: () => void; onEntry?: () => void;
  exportHref?: string; error?: string }

const labels = ['Anger', 'Trust', 'Pursuit'] as const
const colors = ['var(--game-anger)', 'var(--game-trust)', 'var(--game-pursuit)'] as const
const lineStyles = ['實線', '長虛線', '短虛線'] as const
const dashPatterns = [undefined, '7 4', '2 4'] as const
const signed = (value: number) => value > 0 ? '+' + value : String(value)
const category = (id: string) => ({ B01: '道歉', B02: '解釋', B03: '肯定', B04: '承諾', B05: '挑釁',
  B06: '離題', B07: '詢問' } as Record<string, string>)[id] ?? id

function StatChart({ recap }: { recap: CoreRecap }) {
  const points = recap.points.length ? recap.points : [{ turn: 0, stats: recap.initial }]
  const high = Math.max(100, recap.angerLimit, ...points.flatMap(point => point.stats))
  const width = 580
  const height = 165
  const x = (index: number) => 34 + index * (width - 50) / Math.max(1, points.length - 1)
  const y = (value: number) => height - 22 - value / high * (height - 42)
  return <div className="core-review-chart-wrap" role="img" aria-label="各回合心理數值變化折線圖">
    <svg className="core-review-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {[0, .5, 1].map(factor => <g key={factor}>
        <line x1="34" y1={y(high * factor)} x2={width - 16} y2={y(high * factor)} stroke="var(--game-border)" />
        <text x="1" y={y(high * factor) + 4} fontSize="10" fill="var(--game-text-secondary)">{Math.round(high * factor)}</text>
      </g>)}
      {labels.map((label, axis) => <polyline key={label} fill="none" stroke={colors[axis]}
        strokeDasharray={dashPatterns[axis]}
        strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
        points={points.map((point, index) => `${x(index)},${y(point.stats[axis])}`).join(' ')} />)}
      {points.map((point, index) => <text key={index} x={x(index)} y={height - 4} textAnchor="middle"
        fontSize="10" fill="var(--game-text-secondary)">{point.turn}</text>)}
    </svg>
    <div className="core-review-legend">{labels.map((label, axis) => <span key={label}>
      <i style={{ borderTop: `2px ${axis === 0 ? 'solid' : 'dashed'} ${colors[axis]}` }} />{label}（{lineStyles[axis]}）</span>)}</div>
  </div>
}

function Stats({ recap }: { recap: CoreRecap }) {
  return <section className="core-review-card" aria-labelledby="core-review-stats-heading">
    <h3 id="core-review-stats-heading">心理數值歷程</h3>
    <div className="core-review-statgrid">{labels.map((label, axis) => <div key={label}>
      <strong>{label}</strong><span>{recap.initial[axis]} → {recap.final[axis]}</span>
      <small>{signed(recap.final[axis] - recap.initial[axis])}</small>
    </div>)}</div>
    <StatChart recap={recap} />
    {recap.turns.some(turn => turn.rawAnger !== undefined && turn.rawAnger !== turn.after[0]) &&
      <p className="core-review-note">最後失敗判定使用原始怒氣；圖表顯示正式保存值。怒氣上限為 {recap.angerLimit}。</p>}
  </section>
}

function TurnTimeline({ recap, game }: { recap: CoreRecap; game: CoreView }) {
  const highlights = new Map(game.review?.narrative?.turnHighlights.map(item => [item.turnId, item]) ?? [])
  const keyTurns = recap.turns.filter(turn => highlights.has(turn.id) || turn.transitions.length || turn.to === 'NF'
    || turn.to === 'NS2' || game.ending?.id === 'E03' && turn.turn === recap.turns.length)
  return <section className="core-review-card" aria-labelledby="core-review-timeline-heading">
    <h3 id="core-review-timeline-heading">關鍵回合</h3>
    {!keyTurns.length && <p>這一局沒有額外的節點轉折。</p>}
    <ol className="core-review-timeline">{keyTurns.map(turn => <li key={turn.id}>
      <strong>第 {turn.turn} 回合 · {highlights.get(turn.id)?.title ?? `${turn.from} → ${turn.to}`}</strong>
      <p>你：{turn.player}</p>
      {turn.professor[0] && <p>徐教授：{turn.professor[0]}</p>}
      <p className="core-review-meta">{turn.actions.map(action => category(action.id)).join('、') || '獨立語意事件'}
        {' · '}A {signed(turn.delta[0])}／T {signed(turn.delta[1])}／P {signed(turn.delta[2])}</p>
      {highlights.get(turn.id) && <p>{highlights.get(turn.id)?.analysis}</p>}
      <details><summary>查看完整回合</summary>
        {turn.professor.map((line, index) => <p key={index}>徐教授：{line}</p>)}
        <p>{turn.from}{turn.transitions.length ? ' → ' + turn.transitions.join(' → ') : ''}{turn.to !== turn.transitions.at(-1) ? ' → ' + turn.to : ''}</p>
        {turn.rawAnger !== undefined && <p>原始 Anger：{turn.rawAnger}</p>}
      </details>
    </li>)}</ol>
  </section>
}

function Transcript({ recap }: { recap: CoreRecap }) {
  return <details className="core-review-card core-review-transcript">
    <summary>完整遊玩紀錄 · {recap.turns.length} 回合</summary>
    {recap.turns.map(turn => <article key={turn.id}>
      <h4>第 {turn.turn} 回合 · {turn.from} → {turn.to}</h4>
      <p><b>你：</b>{turn.player}</p>
      {turn.professor.map((line, index) => <p key={index}><b>徐教授：</b>{line}</p>)}
      <p className="core-review-meta">{turn.actions.map(action => `${category(action.id)} ${Math.round(action.weight * 100)}%`).join('、') || '獨立語意事件'}
        {' · '}A/T/P {turn.before.join('/')} → {turn.after.join('/')}
        {' · '}變化 {turn.delta.map(signed).join('/')}</p>
    </article>)}
  </details>
}

export function CoreReviewPanel({ game, onRetry, onReplay, onEntry, exportHref, error }: Props) {
  if (!game.outcome) return null
  const narrative = game.review?.narrative
  const legacy = game.review
  const recap = game.recap
  return <section className="core-review core-review-17" aria-labelledby="core-review-heading">
    <header className={`core-review-hero core-review-${game.ending?.id ?? 'E00'}`}>
      {game.ending?.id === 'E02' && <span className="core-review-kicker">SECRET ENDING</span>}
      <span className="core-review-kicker">{game.ending?.id ?? (game.outcome === 'win' ? 'E01' : 'E00')}</span>
      <h2 id="core-review-heading">{game.ending?.title ?? (game.outcome === 'win' ? '和平落幕' : '關係破裂')}</h2>
      <p>{game.ending?.description}</p>
      <p>{narrative?.playerTitle ?? '本局回顧'} · {game.turnCount} 回合</p>
    </header>
    {game.ending?.story && <section className="core-review-card"><h3>{game.ending.id === 'E02' ? '隱藏記憶' : '故事真相'}</h3>
      <p>{game.ending.story}</p></section>}
    {recap && <Stats recap={recap} />}
    {game.reviewStatus === 'pending' && <p role="status">整理這場對話中…</p>}
    {narrative ? <section className="core-review-card"><h3>你的溝通方式</h3>
      <p>{narrative.overallAssessment}</p>
      {narrative.strengths.length > 0 && <><h4>做得好的地方</h4><ul>{narrative.strengths.map((item, index) =>
        <li key={index}><b>{item.title}：</b>{item.analysis}</li>)}</ul></>}
      {narrative.improvements.length > 0 && <><h4>下次可以試試</h4><ul>{narrative.improvements.map((item, index) =>
        <li key={index}><b>{item.title}：</b>{item.analysis}
          {item.alternativeReply && <blockquote>「{item.alternativeReply}」</blockquote>}</li>)}</ul></>}
      <p className="core-review-closing">{narrative.closingRemark}</p></section>
      : legacy ? <section className="core-review-card"><h3>策略回顧</h3>
        <p>{legacy.strategies.join('、') || '此局沒有可辨識的策略。'}</p>
        {legacy.improvements.length > 0 && <ul>{legacy.improvements.map((line, index) => <li key={index}>{line}</li>)}</ul>}
      </section> : null}
    {game.reviewStatus === 'fallback' && <p className="core-review-note">AI 個人化評論暫時無法完成；正式結局、數值與遊玩紀錄仍完整保留。</p>}
    {error && <p role="alert" className="core-error">{error}</p>}
    {recap && <><TurnTimeline recap={recap} game={game} /><Transcript recap={recap} /></>}
    <div className="core-review-controls">
      {exportHref && <a href={exportHref} download>匯出完整對局</a>}
      {game.reviewRetry && onRetry && <button type="button" onClick={onRetry}>重新生成回顧</button>}
      {onReplay && <button type="button" className="core-review-replay" onClick={onReplay}>使用同一角色重新挑戰</button>}
      {onEntry && <button type="button" onClick={onEntry}>返回教授入口</button>}
    </div>
  </section>
}
