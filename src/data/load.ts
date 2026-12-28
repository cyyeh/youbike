import { DAY_TYPES, type Atlas, type DrillFile, type StationFile, type Tide } from './types'
import { SLOT_COUNT } from '../lib/time'

const stationFields = ['id', 'name', 'city', 'district_id', 'lon', 'lat', 'is_mrt']

export function unpackStations({ fields, rows }: StationFile): Atlas['stations'] {
  if (fields.length !== stationFields.length || stationFields.some((field, index) => fields[index] !== field)) {
    throw new Error('站點欄位不符合 v1 資料契約。')
  }
  return rows.map(([id, name, city, districtId, lon, lat, isMrt]) => ({
    id, name, city, districtId, coordinates: [lon, lat], isMrt: isMrt === 1,
  }))
}

export function validateTide(tide: Tide, expectedRows: number) {
  for (const day of DAY_TYPES) {
    for (const event of ['rent', 'return'] as const) {
      if (tide[day][event].length !== expectedRows || tide[day][event].some((series) => series.length !== SLOT_COUNT)) {
        throw new Error('潮汐資料的列數或時段數不符合資料契約。')
      }
    }
  }
}

export function dataLoader(base: string, request: typeof fetch = fetch) {
  async function read<T>(path: string): Promise<T> {
    const response = await request(new URL(`data/${path}`, base))
    if (!response.ok) throw new Error(`無法載入 ${path}（HTTP ${response.status}）。`)
    return response.json() as Promise<T>
  }

  const drillCache = new Map<string, Promise<DrillFile>>()
  return {
    async atlas(): Promise<Atlas> {
      const [metadata, stationFile, tide, flows, districts, boundaries, water, mrtLines, mrtStations] =
        await Promise.all([
          read<Atlas['metadata']>('metadata.json'),
          read<StationFile>('stations.json'),
          read<Atlas['tide']>('tide.json'),
          read<Atlas['flows']>('flows.json'),
          read<Atlas['districts']>('districts.json'),
          read<Atlas['basemap']['districts']>('basemap/districts.geojson'),
          read<Atlas['basemap']['water']>('basemap/water.geojson'),
          read<Atlas['basemap']['mrtLines']>('basemap/mrt_lines.geojson'),
          read<Atlas['basemap']['mrtStations']>('basemap/mrt_stations.geojson'),
        ])
      if (metadata.schema_version !== '1') throw new Error('此版本僅支援 v1 資料契約。')
      const stations = unpackStations(stationFile)
      validateTide(tide, stations.length)
      validateTide(districts.tide, districts.ids.length)
      return { metadata, stations, tide, flows, districts, basemap: { districts: boundaries, water, mrtLines, mrtStations } }
    },
    drill(districtId: string) {
      if (!/^\d{8}$/.test(districtId)) return Promise.reject(new Error('行政區代碼格式錯誤。'))
      const existing = drillCache.get(districtId)
      if (existing) return existing
      const pending = read<DrillFile>(`drill/${districtId}.json`).then((drill) => {
        if (drill.district_id !== districtId) throw new Error('站點鑽取分片與行政區不符。')
        return drill
      }).catch((error: unknown) => {
        drillCache.delete(districtId)
        throw error
      })
      drillCache.set(districtId, pending)
      return pending
    },
  }
}
