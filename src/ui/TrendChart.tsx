import { useId, useState, type PointerEvent } from 'react'
import { tripLabel } from '../lib/aggregate'
import { AM, PM, SLOT_COUNT, rangeLabel } from '../lib/time'

type Series = { name: string; values: number[]; tone: 'borrow' | 'return' | 'weekday' | 'holiday'; dashed?: boolean }

const left = 56
const right = 296
const top = 10
const bottom = 99
const width = 312
const height = 122
const span = (right - left) / SLOT_COUNT
const axisX = (slot: number) => left + slot * span
const compactTick = new Intl.NumberFormat('zh-TW', { notation: 'compact', maximumFractionDigits: 1 })

function tickLabel(value: number) {
  if (value >= 10_000) return compactTick.format(value / 10)
  return tripLabel(value).replace(/\.0$/, '')
}

export function TrendChart({ series, slot, label }: { series: Series[]; slot: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const description = useId()
  const active = hover ?? slot
  const peak = Math.max(1, ...series.flatMap(({ values }) => values))
  const y = (value: number) => bottom - (bottom - top) * value / peak
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    setHover(Math.max(0, Math.min(SLOT_COUNT - 1, Math.floor((point.x - left) / span))))
  }
  return <figure className="trend">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} aria-describedby={description}
      onPointerDown={inspect} onPointerMove={inspect}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHover(null) }}
      onPointerCancel={() => setHover(null)}>
      {[AM, PM].map(([start, end]) => <rect key={start} className="trend-peak" x={axisX(start)} y={top}
        width={(end - start) * span} height={bottom - top} />)}
      {[0, .5, 1].map((tick) => <g key={tick} className="trend-grid">
        <path d={`M${left} ${y(peak * tick)}H${right}`} />
        <text x={left - 5} y={y(peak * tick) + 4} textAnchor="end">{tickLabel(peak * tick)}</text>
      </g>)}
      {[0, 12, 24, 36, 48].map((tick) => <text className="trend-tick" key={tick} x={axisX(tick)} y="117" textAnchor="middle">{tick / 2}時</text>)}
      {series.map(({ name, values, tone, dashed }) => <polyline key={name} className={`trend-line trend-line--${tone}`}
        strokeDasharray={dashed ? '4 4' : undefined} points={values.map((value, index) => `${axisX(index + .5)},${y(value)}`).join(' ')} />)}
      <line className="trend-cursor" x1={axisX(slot + .5)} x2={axisX(slot + .5)} y1={top} y2={bottom} />
      {series.map(({ name, values, tone }) => <circle key={name} className={`trend-point trend-point--${tone}`}
        cx={axisX(active + .5)} cy={y(values[active])} r="3" />)}
    </svg>
    <figcaption id={description}>
      <span>{rangeLabel([active, active + 1])}</span>
      {series.map(({ name, values, tone }) => <span key={name} className={`trend-value trend-value--${tone}`}>{name} {tripLabel(values[active])}</span>)}
      <small>趟／日</small>
    </figcaption>
  </figure>
}
