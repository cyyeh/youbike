import { readFileSync } from 'node:fs'
import { geoContains } from 'd3-geo'
import { describe, expect, it, vi } from 'vitest'
import { dataLoader, unpackStations, validateTide } from '../src/data/load'
import { DAY_TYPES, PRESETS, type Atlas, type DrillFile, type StationFile } from '../src/data/types'
import { routeColor } from '../src/lib/mrt'
import { buildSearch, searchItems } from '../src/lib/search'
import { sphericalGeometry } from '../src/map/projection'

function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(`../public/data/${path}`, import.meta.url), 'utf8')) as T
}

function fixtureLoader(mutate?: (path: string, data: unknown) => unknown) {
  const request = vi.fn<typeof fetch>(async (url) => {
    const target = new URL(String(url))
    if (target.origin !== 'https://preview.test' || !target.pathname.startsWith('/preview/sub/data/')) return new Response(null, { status: 404 })
    const path = target.pathname.slice('/preview/sub/data/'.length)
    const data = read(path)
    return Response.json(mutate ? mutate(path, data) : data)
  })
  return { request, loader: dataLoader('https://preview.test/preview/sub/', request) }
}

describe('同源 v1 載入', () => {
  it('依相對路徑載入實際發布檔，並轉換站點欄位', async () => {
    const { request, loader } = fixtureLoader()
    const atlas = await loader.atlas()
    expect(request).toHaveBeenCalledTimes(9)
    const [id, name, city, districtId, lon, lat, flag] = read<StationFile>('stations.json').rows[0]
    expect(atlas.stations[0]).toEqual({ id, name, city, districtId, coordinates: [lon, lat], isMrt: flag === 1 })
    expect(atlas.metadata.schema_version).toBe('1')
    const items = buildSearch(atlas)
    expect(items).toHaveLength(atlas.stations.length + atlas.districts.ids.length)
    expect(searchItems(items, atlas.districts.names[0])[0].selection.kind).toBe('district')
  })

  it('拒絕不相容版本、錯誤列數與欄位順序', async () => {
    const wrongVersion = fixtureLoader((path, data) => path === 'metadata.json' ? { schema_version: '2' } : data)
    await expect(wrongVersion.loader.atlas()).rejects.toThrow('v1')
    expect(() => validateTide(read<Atlas['tide']>('tide.json'), 0)).toThrow('列數')
    expect(() => unpackStations({ fields: ['name', 'id'], rows: [] })).toThrow('欄位')
  })

  it('懶載入、共用同一請求並可在失敗後重試', async () => {
    const { request, loader } = fixtureLoader()
    const file = read<Atlas['metadata']>('metadata.json')
    const path = Object.keys(file.files).find((name) => name.startsWith('drill/'))!
    const districtId = path.slice(6, -5)
    request.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(loader.drill(districtId)).rejects.toThrow('503')
    const pending = loader.drill(districtId)
    expect(loader.drill(districtId)).toBe(pending)
    expect((await pending).district_id).toBe(districtId)
    expect(request).toHaveBeenCalledTimes(2)
    await expect(loader.drill('../metadata')).rejects.toThrow('代碼')
  })
})

describe('發布檔跨檔案契約', () => {
  it('單格、預設時段與行政區 O-D 的索引皆合法', () => {
    const stations = read<StationFile>('stations.json')
    const flows = read<Atlas['flows']>('flows.json')
    const districts = read<Atlas['districts']>('districts.json')
    const stationGroups = Object.values(flows.presets)
    for (const day of DAY_TYPES) {
      expect(flows.by_slot[day]).toHaveLength(48)
      stationGroups.push(...flows.by_slot[day])
    }
    expect(stationGroups.flat().every(([o, d, v]) =>
      [o, d].every((index) => Number.isInteger(index) && index >= 0 && index < stations.rows.length) &&
      o !== d && Number.isInteger(v) && v > 0)).toBe(true)
    expect(Object.values(districts.od).flat().every(([o, d]) =>
      [o, d].every((index) => Number.isInteger(index) && index >= 0 && index < districts.ids.length))).toBe(true)
  })

  it('所有站點鑽取鍵、分片分區、四種 preset 與對端索引皆合法', () => {
    const { rows } = read<StationFile>('stations.json')
    const { files } = read<Atlas['metadata']>('metadata.json')
    const covered = new Set<number>()
    for (const path of Object.keys(files).filter((file) => file.startsWith('drill/'))) {
      const drill = read<DrillFile>(path)
      expect(path).toBe(`drill/${drill.district_id}.json`)
      for (const [key, links] of Object.entries(drill.stations)) {
        expect(String(Number(key))).toBe(key)
        expect(rows[Number(key)][3]).toBe(drill.district_id)
        covered.add(Number(key))
        expect(Object.keys(links).sort()).toEqual([...PRESETS].sort())
        for (const { out, in: incoming } of Object.values(links)) {
          expect([...out, ...incoming].every(([index, value]) => Boolean(rows[index]) && value > 0)).toBe(true)
        }
      }
    }
    expect(covered.size).toBe(rows.length)
  })

  it('全部捷運路段對到色彩，RFC 7946 區界可正確命中', () => {
    const tracks = read<Atlas['basemap']['mrtLines']>('basemap/mrt_lines.geojson')
    expect(tracks.features.length).toBeGreaterThan(0)
    expect(tracks.features.every(({ properties }) => Boolean(routeColor(properties.name)))).toBe(true)
    const districts = read<Atlas['basemap']['districts']>('basemap/districts.geojson')
    const [first] = read<StationFile>('stations.json').rows
    const hits = districts.features.filter(({ geometry }) => geoContains(sphericalGeometry(geometry), [first[4], first[5]]))
    expect(hits.map(({ properties }) => properties.district_id)).toContain(first[3])
    expect(hits).toHaveLength(1)
  })
})
