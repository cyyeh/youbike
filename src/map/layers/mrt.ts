import { circle } from './canvas'
import type { MapGeometry } from '../projection'

export function drawMrt(context: CanvasRenderingContext2D, { tracks, mrt }: MapGeometry, zoom: number) {
  context.lineJoin = 'round'
  context.lineCap = 'round'
  context.strokeStyle = '#0b1218'
  context.lineWidth = 4.5 / zoom
  for (const { path } of tracks) context.stroke(path)

  context.lineWidth = 2.5 / zoom
  for (const { path, color } of tracks) {
    context.strokeStyle = color
    context.stroke(path)
  }

  context.fillStyle = '#f1f7fa'
  context.strokeStyle = '#f1f7fa'
  context.lineWidth = .9 / zoom
  for (const { point: [x, y], transfer } of mrt) {
    circle(context, x, y, (transfer ? 2.3 : 1.45) / zoom)
    context.fill()
    if (transfer) {
      circle(context, x, y, 4.1 / zoom)
      context.stroke()
    }
  }
}
