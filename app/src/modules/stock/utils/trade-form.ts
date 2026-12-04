import type { Side, TradeInput } from '@/modules/stock/types/stock'
import { parseMoney } from '@/shared/utils/format'

// Phần logic thuần của hộp ghi lệnh (ghi tay và Đã làm theo): đọc số người dùng gõ, ước phí, kiểm lỗi.

// Phí mặc định của máy chủ khi bỏ trống: mua 0,15% giá trị lệnh; bán 0,25% (phí 0,15% và thuế 0,1%).
const FEE_RATE: Record<Side, number> = { buy: 0.0015, sell: 0.0025 }

export const FEE_HINT: Record<Side, string> = {
  buy: 'Bỏ trống thì tính 0,15% giá trị lệnh.',
  sell: 'Bỏ trống thì tính 0,25% giá trị lệnh (phí 0,15% và thuế 0,1%).',
}

export function estimateFee(side: Side, shares: number, priceVnd: number): number {
  return Math.round(shares * priceVnd * FEE_RATE[side])
}

// Số cổ phiếu: "100", "1.000", "1,000" đều được; phải nguyên dương.
export function parseShares(text: string): number | null {
  const clean = text.trim().replace(/[.,\s]/g, '')
  if (!/^\d+$/.test(clean)) return null
  const value = Number(clean)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

// Giá cổ phiếu người dùng gõ. Người chơi chứng khoán Việt quen gõ theo nghìn đồng: 1 tới 3 chữ số, có thể kèm
// dấu chấm hoặc phẩy và 1 tới 2 số lẻ ("20", "46.8", "46,85", "156.9") là nghìn đồng. Còn lại ("46800", "46.800",
// "156.981", "46,8k") đọc như tiền thường.
export function parsePrice(text: string): number | null {
  const clean = text.trim().replace(/\s+/g, '')
  const body = clean.replace(/(đ|vnd)$/i, '')
  const thousands = body.match(/^(\d{1,3})(?:[.,](\d{1,2}))?$/)
  if (thousands) {
    const value = Math.round(Number(`${thousands[1]}.${thousands[2] ?? '0'}`) * 1000)
    return value > 0 ? value : null
  }
  // Tiền thường: chỉ nhận số liền, số ngăn nghìn đúng nhóm ba, hoặc có đơn vị (46,8k); "46.8.5" là gõ nhầm.
  const plain = /^\d+$/.test(body) || /^\d{1,3}([.,]\d{3})+$/.test(body) || /[a-zà-ỹ]/i.test(body)
  return plain ? parseMoney(clean) : null
}

// Giá điền sẵn vào ô nhập sao cho parsePrice đọc lại đúng: từ 1.000 đ viết đủ số ("46.800"), dưới 1.000 đ viết theo
// nghìn đồng ("0,95").
export function priceToInput(priceVnd: number): string {
  const price = Math.round(priceVnd)
  if (price >= 1000) return price.toLocaleString('vi-VN')
  return (Math.round(price / 10) / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

export const PRICE_HINT = 'Giá gõ theo nghìn đồng (46.8) hoặc đủ số (46800) đều được.'

// Mã cổ phiếu: chữ in hoa và số.
export function parseSymbol(text: string): string | null {
  const symbol = text.trim().toUpperCase()
  return /^[A-Z0-9]{2,10}$/.test(symbol) ? symbol : null
}

export interface TradeFormValues {
  symbol: string
  side: Side
  sharesText: string
  priceText: string
  feeText: string
  tradedAt: string
  note: string
}

export type TradeFormResult = { ok: true; input: TradeInput } | { ok: false; error: string }

export function readTradeForm(values: TradeFormValues): TradeFormResult {
  const symbol = parseSymbol(values.symbol)
  if (!symbol) return { ok: false, error: 'Mã cổ phiếu chưa đúng, ví dụ FPT.' }
  const shares = parseShares(values.sharesText)
  if (!shares) return { ok: false, error: 'Số cổ phiếu phải là số nguyên lớn hơn 0.' }
  const price = parsePrice(values.priceText)
  if (!price) return { ok: false, error: 'Giá khớp chưa đúng, ví dụ 46.8 hoặc 46800.' }
  const input: TradeInput = { symbol, side: values.side, shares, price_vnd: price }
  const feeText = values.feeText.trim()
  if (feeText) {
    const fee = /^0+$/.test(feeText) ? 0 : parseMoney(feeText)
    if (fee === null) return { ok: false, error: 'Phí chưa đúng. Bỏ trống để máy chủ tự tính.' }
    input.fee_vnd = fee
  }
  if (values.tradedAt) input.traded_at = fromLocalInput(values.tradedAt)
  const note = values.note.trim()
  if (note) input.note = note
  return { ok: true, input }
}

// Giá trị cho ô datetime-local theo giờ Việt Nam ("2026-12-04T14:30") và chiều ngược lại.
export function toLocalInput(date: Date): string {
  return new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 16)
}

export function fromLocalInput(value: string): string {
  return `${value}:00+07:00`
}
