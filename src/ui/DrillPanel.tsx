import { useRef, useState } from 'react'
import type { Atlas, DayType, RankedConnections, Selection } from '../data/types'
import { dayNames, eventTotals, sortConnections, stationEvents, tripLabel } from '../lib/aggregate'
import { rangeLabel, type SlotRange } from '../lib/time'
import { cityNames } from '../lib/search'
import { DaySwitch } from './Controls'
import { Icon } from './Icon'
import { TrendChart } from './TrendChart'

export type DrillState = { status: 'loading' | 'error'; links?: undefined } |
  { status: 'ready'; links: RankedConnections; internal?: number }

export function SheetHeader({ title, subtitle, mrt, expanded, onToggle, onClose }: {
  title: string; subtitle?: string; mrt?: boolean; expanded: boolean
  onToggle: (expanded: boolean) => void; onClose: () => void
}) {
  const start = useRef<number | null>(null)
  const dragged = useRef(false)
  return <header className="panel-header">
    <button type="button" className="sheet-handle" aria-label={expanded ? '縮小面板' : '展開面板'}
      aria-expanded={expanded}
      onPointerDown={(event) => {
        start.current = event.clientY
        dragged.current = false
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerUp={(event) => {
        const offset = event.clientY - (start.current ?? event.clientY)
        if (Math.abs(offset) > 24) {
          dragged.current = true
          onToggle(offset < 0)
        }
        start.current = null
      }}
      onClick={() => { if (!dragged.current) onToggle(!expanded); dragged.current = false }}><i /></button>
    <div><h2>{title}</h2>
      {(subtitle || mrt) && <p>{subtitle}{mrt && <span className="mrt-badge"><Icon name="train" />捷運站名</span>}</p>}
    </div>
    <button type="button" className="icon-button" aria-label="關閉面板" onClick={onClose}><Icon name="close" /></button>
  </header>
}

export function DrillPanel({ atlas, selection, day, slot, range, odPeriod, detail, expanded, onToggle, onClose,
  onSelect, onRetry }: {
  atlas: Atlas; selection: Selection; day: DayType; slot: number; range: SlotRange; odPeriod: string; detail: DrillState
  expanded: boolean; onToggle: (expanded: boolean) => void; onClose: () => void
  onSelect: (selection: Selection) => void; onRetry: () => void
}) {
  const [more, setMore] = useState(false)
  const [trendDay, setTrendDay] = useState<DayType | null>(null)
  const { kind, index } = selection
  const station = kind === 'station' ? atlas.stations[index] : undefined
  const title = station?.name ?? atlas.districts.names[index]
  const context = station
    ? `${cityNames[station.city]} ${atlas.districts.names[atlas.districts.ids.indexOf(station.districtId)]}`
    : atlas.districts.ids[index].startsWith('63') ? '臺北市 · 行政區' : '新北市 · 行政區'
  const tide = station ? atlas.tide : atlas.districts.tide
  const trend = stationEvents(tide, trendDay ?? day, index)
  const totals = eventTotals(stationEvents(tide, day, index), range)
  const nameOf = (target: number) => station ? atlas.stations[target].name : atlas.districts.names[target]

  return <>
    <SheetHeader title={title} subtitle={context} mrt={station?.isMrt} expanded={expanded} onToggle={onToggle} onClose={onClose} />
    <div className="panel-body drill-body">
      <div className="drill-period"><span>{dayNames[day]} {rangeLabel(range)}</span><small>趟／日</small></div>
      <dl className="drill-metrics">
        <div><dt>借出</dt><dd className="warm">{tripLabel(totals.rent)}</dd></div>
        <div><dt>還入</dt><dd className="cool">{tripLabel(totals.returned)}</dd></div>
        <div><dt>{totals.net > 0 ? '淨借出' : totals.net < 0 ? '淨還入' : '淨借還'}</dt>
          <dd className={totals.net > 0 ? 'warm' : totals.net < 0 ? 'cool' : undefined}>{tripLabel(totals.net, true)}</dd></div>
      </dl>
      <section className="trend-section">
        <div className="section-toolbar"><h3>24 小時借還</h3><DaySwitch day={trendDay ?? day} onDay={setTrendDay} label="趨勢日別" /></div>
        <TrendChart slot={slot} label="24 小時借出與還入趨勢" series={[
          { name: '借出', values: trend.rent, tone: 'borrow' },
          { name: '還入', values: trend.return, tone: 'return' },
        ]} />
      </section>
      <section className="connections">
        <div className="section-toolbar"><div><h3>主要起訖</h3><small>{odPeriod} · 趟／日</small></div>
          {station && detail.links && Math.max(detail.links.out.length, detail.links.in.length) > 5 &&
            <button type="button" aria-expanded={more} className="text-button" onClick={() => setMore(!more)}>{more ? '顯示前 5' : '顯示前 10'}</button>}
        </div>
        {detail.status === 'loading' && <p role="status">載入主要起訖…</p>}
        {detail.status === 'error' && <p role="status">無法載入主要起訖。<button className="text-button" type="button" onClick={onRetry}>重試</button></p>}
        {detail.status === 'ready' && <>
          {(['out', 'in'] as const).map((direction) => {
            const items = sortConnections(detail.links[direction], more ? 10 : 5)
            return <div key={direction} className="connection-group">
              <h4>{direction === 'out' ? '去向 →' : '← 來源'}</h4>
              {items.length ? <ol>{items.map(([target, value]) => <li key={target}>
                {target === index
                  ? <div className="connection-row"><span>同站借還</span><strong>{tripLabel(value)}</strong></div>
                  : <button type="button" className="connection-row" onClick={() => onSelect({ kind, index: target })}>
                    <span>{nameOf(target)}</span><strong>{tripLabel(value)}</strong></button>}
              </li>)}</ol> : <p className="panel-note">這個期間沒有起訖資料。</p>}
            </div>
          })}
          {typeof detail.internal === 'number' && <p className="panel-note">區內移動 {tripLabel(detail.internal)} 趟／日</p>}
        </>}
      </section>
    </div>
  </>
}
