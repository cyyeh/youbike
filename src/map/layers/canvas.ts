import type { ZoomTransform } from 'd3-zoom'
import type { MapSize } from '../projection'

export function clearCanvas(context: CanvasRenderingContext2D) {
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, context.canvas.width, context.canvas.height)
}

export function worldTransform(context: CanvasRenderingContext2D, { dpr }: MapSize, { x, y, k }: ZoomTransform) {
  context.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y)
}

export function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath()
  context.arc(x, y, radius, 0, 2 * Math.PI)
}
