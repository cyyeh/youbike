export const BORROW = '#ef5b4c'
export const RETURN = '#3d9be9'
const NEUTRAL = [91, 100, 112]
const WARM = [239, 91, 76]
const COOL = [61, 155, 233]

export function netColor(net: number, scale: number): string {
  const amount = Math.min(1, Math.abs(net) / Math.max(1, scale))
  const endpoint = net > 0 ? WARM : COOL
  const rgb = NEUTRAL.map((base, index) => Math.round(base + (endpoint[index] - base) * amount))
  return `rgb(${rgb.join(', ')})`
}

export function nodeRadius(net: number, scale: number): number {
  return 2 + 10 * Math.sqrt(Math.min(1, Math.abs(net) / Math.max(1, scale)))
}
