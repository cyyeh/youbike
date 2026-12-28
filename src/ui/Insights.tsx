import type { Atlas, DayType, Metadata, OdExample, ReversalMetric } from '../data/types'
import { dayNames, tripLabel, type dailySummary } from '../lib/aggregate'
import { Icon } from './Icon'
import { TrendChart } from './TrendChart'

const reversalLabels = {
  district_reversed: '臺北市行政區早晚淨值反號',
  od_reverse_rate: '早尖峰前百組 O-D 晚間有反向流',
  mrt_am_gt_pm: '熱門捷運周邊站早尖峰淨值較高',
} as const

export function reversalMetrics(metadata: Metadata): { key: keyof typeof reversalLabels; label: string; value: ReversalMetric }[] {
  return (Object.keys(reversalLabels) as (keyof typeof reversalLabels)[]).flatMap((key) => {
    const value = metadata.reversal[key]
    return value ? [{ key, label: reversalLabels[key], value }] : []
  })
}

export function Recommended({ metadata, onExample }: { metadata: Metadata; onExample: (example: OdExample) => void }) {
  const examples = metadata.reversal.od_examples.slice(0, 3)
  if (!examples.length) return null
  return <section className="recommendations">
    <h3>推薦觀察</h3>
    {examples.map((example) => <button type="button" key={`${example.am_origin_si}-${example.am_dest_si}`}
      onClick={() => onExample(example)}>
      <span className="journey-copy"><strong>{example.am_origin} → {example.am_dest}</strong>
        <small>早 {tripLabel(example.am_flow)} · 晚返 {tripLabel(example.pm_reverse_flow)} 趟／日</small>
      </span>
      <Icon name="arrow" />
    </button>)}
  </section>
}

export function ReversalOverview({ atlas, onExample }: { atlas: Atlas; onExample: (example: OdExample) => void }) {
  return <div className="overview panel-body">
    <div className="insight-heading"><Icon name="mark" /><div><h2>早晚反轉</h2><p>在早、晚尖峰間切換，觀察同一組站點的往返流向。</p></div></div>
    <dl className="reversal-metrics">
      {reversalMetrics(atlas.metadata).map(({ key, label, value }) => (
        <div key={key}><dt>{label}</dt><dd>{value.count}<span>／{value.total}</span></dd></div>
      ))}
    </dl>
    <Recommended metadata={atlas.metadata} onExample={onExample} />
  </div>
}

export function ComparePanel({ summaries, days, slot }: {
  summaries: Record<DayType, ReturnType<typeof dailySummary>>; days: Record<DayType, number>; slot: number
}) {
  return <div className="overview panel-body">
    <div className="insight-heading"><Icon name="chart" /><div><h2>平假日對照</h2><p>按各日別天數平均，兩張地圖同步顯示相同時段。</p></div></div>
    <table className="compare-table">
      <caption className="sr-only">平假日全天借出量與尖峰占比</caption>
      <thead><tr><th scope="col">指標</th><th scope="col">平日<br /><small>{days.weekday} 天</small></th>
        <th scope="col">假日<br /><small>{days.holiday} 天</small></th></tr></thead>
      <tbody>
        <tr><th scope="row">日均趟次</th><td>{tripLabel(summaries.weekday.total)}</td><td>{tripLabel(summaries.holiday.total)}</td></tr>
        <tr><th scope="row">尖峰占比</th>{(['weekday', 'holiday'] as const).map((day) =>
          <td key={day}>{(summaries[day].peakShare * 100).toFixed(1)}%</td>)}</tr>
      </tbody>
    </table>
    <section className="trend-section">
      <h3>24 小時借出趨勢</h3>
      <TrendChart slot={slot} label="平日與假日 24 小時借出趨勢" series={[
        { name: dayNames.weekday, values: summaries.weekday.trend, tone: 'weekday' },
        { name: dayNames.holiday, values: summaries.holiday.trend, tone: 'holiday', dashed: true },
      ]} />
      <p className="panel-note">平日實線、假日虛線。總量加總自已捨入的半小時資料。</p>
    </section>
  </div>
}

const anomalyLabels: Record<string, string> = {
  parse_error: '無法解析時間或必要欄位',
  out_of_month: '借車日期不在發布月份',
  unmatched_station: '借還任一端無法對應站點',
  invalid_duration: '無效或非正數騎乘時間',
  ambiguous_name: '同名選站（另計）',
}

export function DataInfo({ metadata, onExample }: { metadata: Metadata; onExample: (example: OdExample) => void }) {
  const labels = {
    ...anomalyLabels,
    too_long: `騎乘超過 ${metadata.rules.max_duration_min} 分鐘`,
    same_station_short: `同站借還未滿 ${metadata.rules.same_station_short_sec} 秒`,
  } as Record<string, string>
  return <div className="info-content">
    <section>
      <h3>{metadata.month} 租借紀錄</h3>
      <dl className="info-grid">
        <div><dt>有效行程</dt><dd>{metadata.rows.valid.toLocaleString('zh-TW')}／{metadata.rows.raw.toLocaleString('zh-TW')} 筆</dd></div>
        <div><dt>站名對齊率</dt><dd>{(metadata.alignment.station_rate * 100).toFixed(3)}%</dd></div>
        <div><dt>行程兩端對齊率</dt><dd>{(metadata.alignment.trip_rate * 100).toFixed(3)}%</dd></div>
        <div><dt>日均分母</dt><dd>平日 {metadata.days.weekday} 天 · 假日 {metadata.days.holiday} 天</dd></div>
      </dl>
      <p>借出與還入依各自的時間計算，流向依借車時段歸類。跨月還車只保留借出與起訖流向。</p>
      {metadata.time_resolution_minutes === 60 && <p>官方記錄只有整點，各時計數均分成兩格，晚尖峰 17:30–19:30 的半點邊界為推估。</p>}
    </section>
    <section><h3>異常處理</h3>
      <dl className="info-grid">{Object.entries(metadata.anomalies).map(([key, value]) =>
        <div key={key}><dt>{labels[key] ?? key}</dt><dd>{value.toLocaleString('zh-TW')} 筆</dd></div>)}</dl>
    </section>
    <section><h3>反轉指標</h3>
      <dl className="info-grid">{reversalMetrics(metadata).map(({ key, label, value }) =>
        <div key={key}><dt>{label}</dt><dd>{value.count}／{value.total} · {value.rate >= value.threshold ? '達標' : '未達標'}</dd></div>)}</dl>
    </section>
    <Recommended metadata={metadata} onExample={onExample} />
    <details><summary>資料來源與授權</summary><ul className="source-list">
      {metadata.sources.map((source, index) => <li key={index}><strong>{source.name}</strong>
        <span>{source.license}</span><small>{source.url}</small></li>)}
    </ul></details>
  </div>
}
