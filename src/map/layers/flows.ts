import type { ZoomTransform } from 'd3-zoom'
import { pointOnArc } from '../../lib/arcs'
import { BORROW, RETURN } from '../../lib/color'
import type { FlowArc, MapSize } from '../projection'
import { circle, clearCanvas, worldTransform } from './canvas'

function drawTracks(context: CanvasRenderingContext2D, arcs: FlowArc[], zoom: number, weight: number, arrows: boolean) {
  const overview = zoom <= 1.6
  for (let index = arcs.length - 1; index >= 0; index--) {
    const { arc, value, distance } = arcs[index]
    const [x, y] = arc.from
    const [endX, endY] = arc.to
    const leading = overview && index < 12
    const fade = context.createLinearGradient(x, y, endX, endY)
    fade.addColorStop(0, leading ? '#ffb4a1' : BORROW)
    fade.addColorStop(1, leading ? '#a0d7ff' : RETURN)
    const relative = Math.sqrt(value / weight)
    const width = leading ? 2 + 3 * relative : .6 + 3.4 * relative
    context.beginPath()
    context.moveTo(x, y)
    context.quadraticCurveTo(...arc.control, endX, endY)
    if (leading) {
      context.globalAlpha = .8
      context.strokeStyle = '#101a24'
      context.lineWidth = (width + 2) / zoom
      context.stroke()
    }
    context.globalAlpha = leading ? .96 : overview ? .16 + .48 * relative : .25 + .6 * relative
    context.strokeStyle = fade
    context.lineWidth = width / zoom
    context.stroke()

    if (arrows || (leading && distance * zoom >= 12)) {
      const position = leading ? .65 : .85
      const [px, py] = pointOnArc(arc, position)
      const [prevX, prevY] = pointOnArc(arc, position - .03)
      const angle = Math.atan2(py - prevY, px - prevX)
      const arrowLength = (3 + 4 * relative) / zoom
      context.beginPath()
      context.moveTo(px, py)
      for (const offset of [-.55, .55]) {
        context.lineTo(px - Math.cos(angle + offset) * arrowLength, py - Math.sin(angle + offset) * arrowLength)
      }
      context.closePath()
      context.fillStyle = '#b0dfff'
      context.fill()
    }
  }
  context.globalAlpha = 1
}

export function paintFlows(context: CanvasRenderingContext2D, arcs: FlowArc[], size: MapSize, transform: ZoomTransform,
  reducedMotion: boolean, focused: boolean, buffer: HTMLCanvasElement) {
  clearCanvas(context)
  if (arcs.length === 0) return
  const maximum = Math.max(...arcs.map(({ value }) => value))
  if (reducedMotion) {
    worldTransform(context, size, transform)
    drawTracks(context, arcs, transform.k, maximum, true)
    return
  }

  if (buffer.width !== context.canvas.width || buffer.height !== context.canvas.height) {
    buffer.width = context.canvas.width
    buffer.height = context.canvas.height
  }
  const base = buffer.getContext('2d')
  if (!base) return
  clearCanvas(base)
  worldTransform(base, size, transform)
  drawTracks(base, arcs, transform.k, maximum, false)

  const movingArcs = !focused && transform.k <= 1.6 ? arcs.slice(0, 36) : arcs
  const particles = movingArcs.map(({ arc, value, distance }, index) => ({
    arc,
    count: Math.ceil(4 * Math.sqrt(value / maximum)),
    duration: Math.min(4000, Math.max(1400, 1350 + distance * transform.k * 12)),
    phase: (index * .618) % 1,
  }))
  let frame: number
  function draw(time: number) {
    clearCanvas(context)
    context.drawImage(buffer, 0, 0)
    worldTransform(context, size, transform)
    context.fillStyle = focused ? '#f8ffff' : '#e3f3ff'
    context.globalAlpha = focused ? .96 : .72
    for (const particle of particles) {
      for (let index = 0; index < particle.count; index++) {
        const position = (time / particle.duration + particle.phase + index / particle.count) % 1
        const [x, y] = pointOnArc(particle.arc, position)
        circle(context, x, y, (focused ? 2.25 : 1.55) / transform.k)
        context.fill()
      }
    }
    context.globalAlpha = 1
    frame = requestAnimationFrame(draw)
  }
  draw(performance.now())
  return () => cancelAnimationFrame(frame)
}
