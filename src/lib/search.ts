import type { Atlas, City, Selection } from '../data/types'

export type SearchItem = { selection: Selection; name: string; context: string; key: string; contextKey: string }
export const cityNames: Record<City, string> = { TPE: '臺北市', NTPC: '新北市' }

export function normalizeName(value: string) {
  return value.normalize('NFKC').replaceAll('台', '臺').replace(/\s+/g, '').toLowerCase()
}

export function buildSearch(atlas: Atlas): SearchItem[] {
  const districts = atlas.districts.ids.map((id, index) => ({
    selection: { kind: 'district' as const, index }, name: atlas.districts.names[index],
    context: `${id.startsWith('63') ? '臺北市' : '新北市'} · 行政區`,
  }))
  const stationItems = atlas.stations.map((station, index) => ({
    selection: { kind: 'station' as const, index }, name: station.name,
    context: `${cityNames[station.city]}${atlas.districts.names[atlas.districts.ids.indexOf(station.districtId)] ?? ''}`,
  }))
  return [...districts, ...stationItems].map((item) => ({ ...item, key: normalizeName(item.name), contextKey: normalizeName(item.context) }))
}

export function searchItems(items: SearchItem[], query: string) {
  const key = normalizeName(query)
  if (!key) return items.slice(0, 12)
  const prefix: SearchItem[] = []
  const contains: SearchItem[] = []
  for (const item of items) {
    if (item.key.startsWith(key)) prefix.push(item)
    else if (item.key.includes(key) || (item.contextKey + item.key).includes(key)) contains.push(item)
  }
  return [...prefix, ...contains].slice(0, 12)
}
