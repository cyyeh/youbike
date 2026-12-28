import type { FeatureCollection, MultiLineString, MultiPolygon, Point, Polygon } from 'geojson'

export const DAY_TYPES = ['weekday', 'holiday'] as const
export const PRESETS = ['am_peak', 'pm_peak', 'weekday_all', 'holiday_all'] as const
export type DayType = typeof DAY_TYPES[number]
export type Preset = typeof PRESETS[number]
export type Mode = 'am' | 'pm' | 'compare' | 'free'
export type City = 'TPE' | 'NTPC'
export type Selection = { kind: 'station' | 'district'; index: number }
export type DistrictProperties = { district_id: string; name: string; city: City }
export type AreaGeometry = Polygon | MultiPolygon
export type NamedProperties = { name: string }
export type StationRow = [id: string, name: string, city: City, districtId: string, lon: number, lat: number, isMrt: 0 | 1]
export type Station = { id: string; name: string; city: City; districtId: string; coordinates: [number, number]; isMrt: boolean }
export type StationFile = { fields: string[]; rows: StationRow[] }
export type EventSeries = { rent: number[]; return: number[] }
export type Tide = Record<DayType, { rent: number[][]; return: number[][] }>
export type Flow = [origin: number, destination: number, value: number]
export type Connection = [index: number, value: number]
export type RankedConnections = { out: Connection[]; in: Connection[] }
export type FlowFile = {
  by_slot: Record<DayType, Flow[][]>
  presets: Record<Preset, Flow[]>
  top_n: { slot: number; preset: number }
}
export type DistrictFile = { ids: string[]; names: string[]; tide: Tide; od: Record<Preset, Flow[]> }
export type DrillFile = { district_id: string; stations: Record<number, Record<Preset, RankedConnections>> }
export type ReversalMetric = { count: number; total: number; rate: number; threshold: number }
export type OdExample = {
  am_origin_si: number; am_dest_si: number; am_origin: string; am_dest: string
  am_flow: number; pm_reverse_flow: number
}
export type Metadata = {
  schema_version: string
  month: string
  time_resolution_minutes: 30 | 60
  slot_minutes: 30
  days: Record<DayType, number>
  rows: { raw: number; valid: number }
  anomalies: Record<string, number>
  alignment: { station_rate: number; trip_rate: number }
  rules: { same_station_short_sec: number; max_duration_min: number }
  reversal: {
    district_reversed?: ReversalMetric
    od_reverse_rate?: ReversalMetric
    mrt_am_gt_pm?: ReversalMetric
    od_examples: OdExample[]
  }
  sources: { name: string; url: string; license: string }[]
  files: Record<string, number>
}
export type Atlas = {
  metadata: Metadata
  stations: Station[]
  tide: Tide
  flows: FlowFile
  districts: DistrictFile
  basemap: {
    districts: FeatureCollection<AreaGeometry, DistrictProperties>
    water: FeatureCollection<AreaGeometry, NamedProperties>
    mrtLines: FeatureCollection<MultiLineString, NamedProperties>
    mrtStations: FeatureCollection<Point, NamedProperties>
  }
}
