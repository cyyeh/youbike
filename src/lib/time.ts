export const SLOT_COUNT = 48
export const AM = [14, 18] as const
export const PM = [35, 39] as const
export const ALL_DAY = [0, SLOT_COUNT] as const
export type SlotRange = readonly [start: number, end: number]

export function slotTime(slot: number): string {
  return `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 === 0 ? '00' : '30'}`
}

export function rangeLabel([start, end]: SlotRange): string {
  return `${slotTime(start)}–${slotTime(end)}`
}

export function moveSlot(slot: number, step: number): number {
  return (slot + step + SLOT_COUNT) % SLOT_COUNT
}
