import type { Connection, DayType, EventSeries, Flow, Mode, Preset, RankedConnections, Tide } from '../data/types'
import { ALL_DAY, AM, PM, SLOT_COUNT, type SlotRange } from './time'

export const dayNames: Record<DayType, string> = { weekday: '平日', holiday: '假日' }

export function sumRange(series: readonly number[], [start, end]: SlotRange): number {
  let total = 0
  for (let slot = start; slot < end; slot++) total += series[slot] ?? 0
  return total
}

export function period(mode: Mode, day: DayType, useSlot: boolean, slot: number) {
  if (mode === 'am') return { range: AM, preset: 'am_peak' } as const
  if (mode === 'pm') return { range: PM, preset: 'pm_peak' } as const
  const preset: Preset = day === 'weekday' ? 'weekday_all' : 'holiday_all'
  const range: SlotRange = useSlot ? [slot, slot + 1] : ALL_DAY
  return { range, preset }
}

export function stationEvents(tide: Tide, day: DayType, index: number): EventSeries {
  return { rent: tide[day].rent[index], return: tide[day].return[index] }
}

export function eventTotals(series: EventSeries, range: SlotRange) {
  const rent = sumRange(series.rent, range)
  const returned = sumRange(series.return, range)
  return { rent, returned, net: rent - returned }
}

export function netValues(tide: Tide[DayType], range: SlotRange) {
  return tide.rent.map((rent, index) => sumRange(rent, range) - sumRange(tide.return[index], range))
}

function percentile95(magnitudes: number[]): number {
  magnitudes.sort((a, b) => a - b)
  return Math.max(1, magnitudes[Math.ceil(magnitudes.length * .95) - 1] ?? 0)
}

export function periodScale(nets: readonly number[]): number {
  return percentile95(nets.map(Math.abs))
}

export function dailyScale({ rent, return: returned }: Tide[DayType]): number {
  const values: number[] = []
  for (let index = 0; index < rent.length; index++) {
    for (let slot = 0; slot < SLOT_COUNT; slot++) values.push(Math.abs(rent[index][slot] - returned[index][slot]))
  }
  return percentile95(values)
}

export function sortConnections(connections: Connection[], limit: number) {
  return connections.filter(([, value]) => value > 0)
    .sort(([a, av], [b, bv]) => bv - av || a - b).slice(0, limit)
}

export function districtConnections(flows: Flow[], selected: number, limit = 5) {
  const out: Connection[] = []
  const incoming: Connection[] = []
  let internal = 0
  for (const [origin, destination, value] of flows) {
    if (origin === selected && destination === selected) internal += value
    else if (origin === selected) out.push([destination, value])
    else if (destination === selected) incoming.push([origin, value])
  }
  return { out: sortConnections(out, limit), in: sortConnections(incoming, limit), internal }
}

export function connectedFlows(links: RankedConnections, selected: number, limit: number): Flow[] {
  const outgoing: Flow[] = sortConnections(links.out, limit).filter(([other]) => other !== selected)
    .map(([other, value]) => [selected, other, value])
  const incoming: Flow[] = sortConnections(links.in, limit).filter(([other]) => other !== selected)
    .map(([other, value]) => [other, selected, value])
  return [...outgoing, ...incoming].sort(([ao, ad, av], [bo, bd, bv]) => bv - av || ao - bo || ad - bd)
}

export function dailySummary(rent: number[][]) {
  const trend = Array<number>(SLOT_COUNT).fill(0)
  for (const row of rent) {
    row.forEach((value, slot) => { trend[slot] += value })
  }
  const total = sumRange(trend, ALL_DAY)
  const peak = sumRange(trend, AM) + sumRange(trend, PM)
  return { trend, total, peakShare: total ? peak / total : 0 }
}

export function tripLabel(value: number, signed = false) {
  const sign = signed && value > 0 ? '+' : ''
  return sign + (value / 10).toLocaleString('zh-TW', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}
