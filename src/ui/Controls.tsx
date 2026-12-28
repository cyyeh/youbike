import { useId } from 'react'
import type { DayType, Mode } from '../data/types'
import { dayNames, tripLabel } from '../lib/aggregate'
import { nodeRadius } from '../lib/color'
import { mrtRoutes } from '../lib/mrt'
import { AM, PM, rangeLabel, SLOT_COUNT, type SlotRange } from '../lib/time'
import { Icon } from './Icon'

const modes = [
  { value: 'am', name: '早尖峰', hours: '07:00–09:00' },
  { value: 'pm', name: '晚尖峰', hours: '17:30–19:30' },
  { value: 'compare', name: '平假日對照', hours: '平日 ↔ 假日' },
] as const

export function ModeSwitch({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return <div className="mode-switch" role="group" aria-label="地圖模式">
    {modes.map(({ value, name, hours }) => (
      <button type="button" key={value} aria-pressed={mode === value} onClick={() => onMode(value)}>
        <strong>{name}</strong><span>{hours}</span>
      </button>
    ))}
  </div>
}

export function DaySwitch({ day, onDay, label = '日別' }: { day: DayType; onDay: (day: DayType) => void; label?: string }) {
  return <div className="segments" role="group" aria-label={label}>
    <button type="button" aria-pressed={day === 'weekday'} onClick={() => onDay('weekday')}>平日</button>
    <button type="button" aria-pressed={day === 'holiday'} onClick={() => onDay('holiday')}>假日</button>
  </div>
}

export function LayerToggles({ mrt, motion, reduced, onMrt, onMotion }: {
  mrt: boolean; motion: boolean; reduced: boolean; onMrt: (enabled: boolean) => void; onMotion: (enabled: boolean) => void
}) {
  return <section className="layer-options">
    <h2>地圖圖層</h2>
    <label className="switch-row"><span><Icon name="train" /> 捷運路線與站點</span>
      <input type="checkbox" role="switch" checked={mrt} onChange={(event) => onMrt(event.target.checked)} />
    </label>
    <label className="switch-row"><span><Icon name="mark" /> 流向粒子</span>
      <input type="checkbox" role="switch" checked={motion && !reduced} disabled={reduced}
        onChange={(event) => onMotion(event.target.checked)} />
    </label>
    {reduced && <small>依裝置的減少動態效果設定，流向以箭頭顯示。</small>}
  </section>
}

export function Legend({ mrt, compareDay, scale, useSlot }: {
  mrt: boolean; compareDay?: DayType; scale: number; useSlot: boolean
}) {
  const samples = [...new Set([Math.round(scale / 4), Math.round(scale / 2), scale])]
  const unit = useSlot ? '趟／30 分鐘（日均）' : '趟／日'
  return <section className="legend">
    <h2>圖例</h2>
    <div className="legend-scale" aria-hidden="true" />
    <div className="legend-labels"><span>淨借出 ＋</span><span>平衡</span><span>淨還入 −</span></div>
    <div className="legend-size">
      <span>淨差額大小{compareDay && `（${dayNames[compareDay]}）`}</span>
      <div className="size-samples">
        {samples.map((value) => <span key={value}>
          <svg width="26" height="26" aria-hidden="true" className="size-key">
            <circle cx="13" cy="13" r={nodeRadius(value, scale)} />
          </svg>
          {value / 10}
        </span>)}
        <span>{unit}</span>
      </div>
      <small>節點於 {tripLabel(scale)} {unit}達最大尺寸。</small>
    </div>
    <div className="legend-row"><i className="legend-arrow" aria-hidden="true" /><span>借出 → 還入・往返分兩側</span></div>
    {compareDay && <small>平日與假日各用該日別的尺度。</small>}
    {mrt && <div className="mrt-key">
      {mrtRoutes.map(({ color, name }) => <span key={name}>
        <svg width="12" height="6" aria-hidden="true"><path d="M1 3h10" stroke={color} strokeWidth="3" strokeLinecap="round" /></svg>{name}
      </span>)}
      <span><i className="transfer-key" aria-hidden="true" />轉乘站</span>
    </div>}
  </section>
}

export function Timeline({ slot, range, playing, speed, estimated, onSlot, onPlay, onSpeed }: {
  slot: number; range: SlotRange; playing: boolean; speed: number; estimated: boolean
  onSlot: (slot: number) => void; onPlay: () => void; onSpeed: (speed: number) => void
}) {
  const peakLegend = useId()
  const allDay = range[0] === 0 && range[1] === SLOT_COUNT
  return <section className="timeline" aria-label="時間軸">
    <div className="timeline-toolbar">
      <div className="timeline-time">
        <span>時間軸</span>
        <strong>{rangeLabel(range)}</strong>
      </div>
      <div className="timeline-actions">
        <button type="button" className="play-button" aria-label={playing ? '暫停時間軸' : '播放時間軸'} onClick={onPlay}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <label className="speed-label"><span className="sr-only">播放速度</span>
          <select value={speed} onChange={(event) => onSpeed(Number(event.target.value))}>
            {[.5, 1, 2, 4].map((value) => <option key={value} value={value}>{value}×</option>)}
          </select>
        </label>
      </div>
    </div>
    <div className={`time-slider${allDay ? ' time-slider--all-day' : ''}`}>
      <div className="time-track" aria-hidden="true" />
      <input type="range" min={0} max={SLOT_COUNT - 1} step={1} value={slot} aria-label="時間軸時段"
        aria-describedby={peakLegend} aria-valuetext={allDay ? `全天 ${rangeLabel(range)}` : rangeLabel([slot, slot + 1])}
        onChange={(event) => onSlot(Number(event.target.value))}
        onPointerUp={(event) => { if (allDay) onSlot(Number(event.currentTarget.value)) }}
        onKeyDown={(event) => { if (allDay && event.key === 'Home') onSlot(0) }} />
    </div>
    <div className="timeline-ticks" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
    <div className="timeline-notes">
      <p className="time-peaks" id={peakLegend}>
        <span className="time-peak--am">早尖峰<span className="sr-only"> {rangeLabel(AM)}</span></span>
        <span className="time-peak--pm">晚尖峰<span className="sr-only"> {rangeLabel(PM)}</span></span>
      </p>
      {estimated && <p className="time-note">整點資料均分至半小時，晚尖峰半點為推估。</p>}
    </div>
  </section>
}
