import { describe, expect, it } from 'vitest'
import type { EventSeries, Flow } from '../src/data/types'
import { connectedFlows, dailyScale, dailySummary, districtConnections, eventTotals, netValues, period, periodScale, sortConnections, sumRange, tripLabel } from '../src/lib/aggregate'
import { makeArc, pointOnArc } from '../src/lib/arcs'
import { netColor, nodeRadius } from '../src/lib/color'
import { routeColor, stationName, transferStations } from '../src/lib/mrt'
import { normalizeName, searchItems, type SearchItem } from '../src/lib/search'
import { ALL_DAY, AM, PM, moveSlot, rangeLabel, slotTime } from '../src/lib/time'

const series = (entries: Record<number, number> = {}) => Array.from({ length: 48 }, (_, slot) => entries[slot] ?? 0)

describe('時間軸與時段加總', () => {
  it('涵蓋午夜到 24:00，並在兩個方向循環', () => {
    expect(slotTime(0)).toBe('00:00')
    expect(slotTime(35)).toBe('17:30')
    expect(slotTime(48)).toBe('24:00')
    expect(rangeLabel([47, 48])).toBe('23:30–24:00')
    expect(moveSlot(47, 1)).toBe(0)
    expect(moveSlot(0, -1)).toBe(47)
  })

  it('用半開區間計算尖峰與淨借還', () => {
    const data: EventSeries = { rent: series({ 14: 13, 17: 7, 18: 50, 35: 6, 38: 9, 39: 80 }),
      return: series({ 14: 10, 17: 3, 35: 20 }) }
    expect(eventTotals(data, AM)).toEqual({ rent: 20, returned: 13, net: 7 })
    expect(eventTotals(data, PM)).toEqual({ rent: 15, returned: 20, net: -5 })
    expect(sumRange(data.rent, ALL_DAY)).toBe(165)
    expect(netValues({ rent: [data.rent], return: [data.return] }, PM)).toEqual([-5])
  })

  it('在換為單格視圖後保留對應日別的全天鑽取鍵', () => {
    expect(period('am', 'weekday', false, 14)).toEqual({ range: AM, preset: 'am_peak' })
    expect(period('pm', 'weekday', false, 35)).toEqual({ range: PM, preset: 'pm_peak' })
    expect(period('compare', 'weekday', false, 35)).toEqual({ range: ALL_DAY, preset: 'weekday_all' })
    expect(period('compare', 'holiday', true, 35)).toEqual({ range: [35, 36], preset: 'holiday_all' })
    expect(period('free', 'weekday', true, 47)).toEqual({ range: [47, 48], preset: 'weekday_all' })
  })

  it('依日別的已發布日均格值加總，計算尖峰占比及空資料', () => {
    const weekday = dailySummary([series({ 14: 30, 18: 10 }), series({ 35: 20, 39: 40 })])
    const holiday = dailySummary([series({ 38: 5, 39: 20 })])
    expect([weekday.total, holiday.total]).toEqual([100, 25])
    expect([weekday.peakShare, holiday.peakShare]).toEqual([.5, .2])
    expect(dailySummary([]).peakShare).toBe(0)
    expect(tripLabel(446)).toBe('44.6')
    expect(tripLabel(10, true)).toBe('+1.0')
  })

  it('固定使用全天第 95 百分位作為站點比例，並處理全零', () => {
    expect(dailyScale({ rent: [series({ 0: 50, 1: 20, 2: 15 })], return: [series()] })).toBe(15)
    expect(dailyScale({ rent: [series()], return: [series()] })).toBe(1)
  })

  it('以早尖峰各站加總淨值的絕對值取第 95 百分位', () => {
    const rent = Array.from({ length: 20 }, (_, index) => series({ 14: 3 * (index + 1), 17: index + 1, 18: 10_000 }))
    const returned = rent.map((_, index) => series({ 15: index === 19 ? 1_000 : 0 }))
    expect(periodScale(netValues({ rent, return: returned }, AM))).toBe(76)
  })
})

describe('起訖篩選與排序', () => {
  it('區分來源、去向與區內移動，依日均值與對端索引排序', () => {
    const flows: Flow[] = [[3, 7, 10], [7, 3, 8], [3, 3, 97], [3, 1, 10], [1, 4, 77], [9, 3, 12]]
    expect(districtConnections(flows, 3, 2)).toEqual({
      out: [[1, 10], [7, 10]], in: [[9, 12], [7, 8]], internal: 97,
    })
    expect(districtConnections(flows, 4)).toEqual({ out: [], in: [[1, 77]], internal: 0 })
  })

  it('保留鑽取清單的同站借還，地圖只畫實際有另一端的弧線', () => {
    const links = { out: [[2, 3], [1, 3], [3, 8], [4, 0]], in: [[2, 9], [1, 4]] } as Parameters<typeof connectedFlows>[0]
    expect(sortConnections(links.out, 3)).toEqual([[3, 8], [1, 3], [2, 3]])
    expect(connectedFlows(links, 3, 3)).toEqual([[2, 3, 9], [1, 3, 4], [3, 1, 3], [3, 2, 3]])
    expect(sortConnections(links.out, 10)).toHaveLength(3)
  })
})

describe('地圖視覺編碼', () => {
  it('往返曲線分居弦的兩側，並由起點走到終點', () => {
    const ab = makeArc([3, 2], [9, 10])
    const ba = makeArc([9, 10], [3, 2])
    const side = ([x, y]: [number, number]) => 6 * (y - 2) - 8 * (x - 3)
    expect(side(pointOnArc(ab, .5))).toBeGreaterThan(0)
    expect(side(pointOnArc(ba, .5))).toBeLessThan(0)
    expect(pointOnArc(ab, 0)).toEqual([3, 2])
    expect(pointOnArc(ab, 1)).toEqual([9, 10])
    expect(pointOnArc(ba, 1)).toEqual([3, 2])
  })

  it('用同一中點表示平衡，兩側在比例上限飽和', () => {
    expect(netColor(0, 20)).toBe('rgb(91, 100, 112)')
    expect(netColor(40, 20)).toBe('rgb(239, 91, 76)')
    expect(netColor(-40, 20)).toBe('rgb(61, 155, 233)')
    expect(nodeRadius(0, 20)).toBe(2)
    expect(nodeRadius(40, 20)).toBe(12)
    expect(nodeRadius(-5, 20)).toBe(7)
  })

  it('對未帶站字、使用台字與同名車站辨識轉乘', () => {
    expect(stationName(' 台北車站 ')).toBe('臺北車')
    const names = transferStations(['中正紀念堂', '臺北車站', '板橋站', '板橋'])
    expect(names.has('中正紀念堂')).toBe(true)
    expect(names.has('臺北車')).toBe(true)
    expect(names.has('板橋')).toBe(true)
    expect(routeColor('小南門線')).toBe('#008659')
    expect(routeColor('未知')).toBeUndefined()
  })
})

describe('站點搜尋', () => {
  it('台／臺、全半形、空格通用，前綴優先並限制 12 筆', () => {
    const items: SearchItem[] = ['捷運臺北車站', ...Array.from({ length: 13 }, (_, i) => `臺北車站 (＃${i})`)].map((name, index) => ({
      selection: { kind: 'station', index }, name, key: normalizeName(name), context: '臺北市', contextKey: '臺北市',
    }))
    expect(normalizeName('台北 Ａ')).toBe('臺北a')
    expect(searchItems(items, '台北車站')).toHaveLength(12)
    expect(searchItems(items, ' 台 北 車站 ')[0].selection.index).toBe(1)
    expect(searchItems(items, '臺北車站(#3)')[0].selection.index).toBe(4)
    expect(searchItems(items, '花蓮')).toEqual([])
  })
})
