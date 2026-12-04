// Màu giá theo lệ chứng khoán Việt Nam: tăng xanh lá, giảm đỏ, tham chiếu vàng, trần tím, sàn xanh lơ.

export type PriceTone = 'ceiling' | 'floor' | 'up' | 'down' | 'ref' | 'none'

interface PriceInput {
  price: number | null | undefined
  ref?: number | null
  ceiling?: number | null
  floor?: number | null
  change_pct?: number | null
}

const positive = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

// So giá với trần, sàn, tham chiếu. Thiếu tham chiếu thì theo dấu của phần trăm thay đổi.
export function priceTone({ price, ref, ceiling, floor, change_pct }: PriceInput): PriceTone {
  if (!positive(price)) return 'none'
  if (positive(ceiling) && price >= ceiling) return 'ceiling'
  if (positive(floor) && price <= floor) return 'floor'
  if (positive(ref)) return price > ref ? 'up' : price < ref ? 'down' : 'ref'
  if (typeof change_pct === 'number' && Number.isFinite(change_pct)) return change_pct > 0 ? 'up' : change_pct < 0 ? 'down' : 'ref'
  return 'none'
}

// Màu lời lỗ, lợi suất: dương xanh, âm đỏ, bằng không hoặc thiếu thì không tô.
export function signTone(value: number | null | undefined): PriceTone {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'none'
  return value > 0 ? 'up' : 'down'
}

export const TONE_TEXT: Record<PriceTone, string> = {
  ceiling: 'text-stock-ceiling',
  floor: 'text-stock-floor',
  up: 'text-stock-up',
  down: 'text-stock-down',
  ref: 'text-stock-ref',
  none: '',
}

export const TONE_LABEL: Record<PriceTone, string> = {
  ceiling: 'Trần',
  floor: 'Sàn',
  up: 'Tăng',
  down: 'Giảm',
  ref: 'Tham chiếu',
  none: '',
}
