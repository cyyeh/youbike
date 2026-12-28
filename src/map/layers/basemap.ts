import type { Selection } from '../../data/types'
import { netColor } from '../../lib/color'
import type { MapGeometry } from '../projection'

export function drawBasemap(context: CanvasRenderingContext2D, geometry: MapGeometry, nets: number[], scale: number,
  selection: Selection | null, zoom: number) {
  context.lineWidth = 1 / zoom
  const netScale = Math.max(scale, ...nets.map(Math.abs))
  for (const district of geometry.districts) {
    context.fillStyle = '#18252e'
    context.fill(district.path)
    context.globalAlpha = selection ? .12 : .18
    context.fillStyle = netColor(nets[district.index], netScale)
    context.fill(district.path)
    context.globalAlpha = 1
    context.strokeStyle = '#41545f'
    context.stroke(district.path)
  }

  context.fillStyle = '#21435a'
  for (const path of geometry.water) context.fill(path)

  const selected = selection?.kind === 'district' ? geometry.districts.find(({ index }) => index === selection.index) : undefined
  if (selected) {
    context.strokeStyle = '#75e4d1'
    context.lineWidth = 2.2 / zoom
    context.stroke(selected.path)
  }
}
