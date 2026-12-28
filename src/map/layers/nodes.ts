import type { Point } from '../../lib/arcs'
import { netColor, nodeRadius } from '../../lib/color'
import { circle } from './canvas'
import type { MapSize } from '../projection'
import type { ZoomTransform } from 'd3-zoom'

export function drawNodes(context: CanvasRenderingContext2D, points: Point[], nets: number[], scale: number,
  size: MapSize, transform: ZoomTransform, emphasis: Set<number> | null) {
  const { k, x, y } = transform
  const radius = 12
  const density = new Map<number, number>()
  const columns = Math.ceil((size.width + 2 * radius) / 18)
  const visible = points.flatMap(([px, py], index) => {
    const sx = px * k + x
    const sy = py * k + y
    if (sx < -radius || sx > size.width + radius || sy < -radius || sy > size.height + radius) return []

    const cell = Math.floor((sy + radius) / 18) * (columns + 1) + Math.floor((sx + radius) / 18)
    if (nets[index]) density.set(cell, (density.get(cell) ?? 0) + 1)
    return [{ px, py, cell, net: nets[index], active: emphasis?.has(index) ?? false }]
  })

  // Let arc directions remain visible through densely overlapping station circles.
  for (const nonzero of [false, true]) {
    for (const { px, py, cell, net, active } of visible) {
      if (Boolean(net) !== nonzero) continue
      const crowd = density.get(cell) ?? 1
      const opacity = net ? .52 / Math.pow(crowd, .85) : .25
      context.globalAlpha = active ? .73 : emphasis ? opacity * .15 : opacity
      context.fillStyle = netColor(net, scale)
      circle(context, px, py, nodeRadius(net, scale) / k)
      context.fill()
      if (net && !emphasis) {
        context.globalAlpha = .66
        circle(context, px, py, 1.4 / k)
        context.fill()
      }
    }
  }
  context.globalAlpha = 1
}
