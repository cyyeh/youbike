export type Point = [x: number, y: number]
export type Arc = { from: Point; control: Point; to: Point }

export function makeArc(from: Point, to: Point): Arc {
  const [x, y] = from
  const [endX, endY] = to
  return { from, to, control: [(x + endX) / 2 - (endY - y) * .18, (y + endY) / 2 + (endX - x) * .18] }
}

export function pointOnArc({ from, control, to }: Arc, progress: number): Point {
  const inverse = 1 - progress
  return [
    inverse ** 2 * from[0] + 2 * inverse * progress * control[0] + progress ** 2 * to[0],
    inverse ** 2 * from[1] + 2 * inverse * progress * control[1] + progress ** 2 * to[1],
  ]
}
