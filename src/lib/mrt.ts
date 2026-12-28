import { normalizeName } from './search'

export const mrtRoutes = [
  { name: '文湖', color: '#C48C31', segments: ['木柵線', '內湖線'] },
  { name: '淡水信義', color: '#E3002C', segments: ['淡水線', '信義線', '信義線東延段'] },
  { name: '松山新店', color: '#008659', segments: ['新店線', '碧潭支線', '松山線', '小南門線'] },
  { name: '中和新蘆', color: '#F8B61C', segments: ['中和線', '新莊線', '蘆洲線'] },
  { name: '板南', color: '#0070BD', segments: ['板橋線', '南港線'] },
  { name: '環狀', color: '#FFDB00', segments: ['環狀線'] },
]

export function routeColor(name: string): string | undefined {
  return mrtRoutes.find(({ segments }) => segments.includes(name))?.color
}

const hubs = new Set(['臺北車', '民權西路', '東門', '古亭', '中正紀念堂', '西門', '忠孝新生',
  '忠孝復興', '大安', '南港展覽館', '北投', '七張', '大橋頭'])

export function stationName(name: string) {
  return normalizeName(name).replace(/站$/, '')
}

export function transferStations(names: string[]) {
  const known = new Set(hubs)
  const seen = new Set<string>()
  for (const name of names.map(stationName)) {
    if (seen.has(name)) known.add(name)
    seen.add(name)
  }
  return known
}
