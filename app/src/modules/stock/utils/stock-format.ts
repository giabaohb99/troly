import type { TimeValue } from '@/modules/stock/types/stock'
import { formatTime, toDateKey } from '@/shared/utils/format'

// Định dạng số của màn Chứng khoán theo lối Việt Nam: dấu chấm ngăn nghìn, dấu phẩy thập phân,
// tiền có chữ đ, phần trăm thay đổi có dấu cộng trừ. Thiếu số liệu thì hiện EMPTY.

export const EMPTY = '--'

type Num = number | null | undefined

const isNum = (value: Num): value is number => typeof value === 'number' && Number.isFinite(value)
const fixed = (value: number, digits: number) => Math.abs(value).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const trimmed = (value: number, digits: number) => Math.abs(value).toLocaleString('vi-VN', { maximumFractionDigits: digits })
// Dấu của số sau khi làm tròn: -0,001 làm tròn hai số lẻ là 0, không mang dấu trừ.
const signOf = (value: number, digits: number, plus: boolean) => {
  const rounded = Number(value.toFixed(digits))
  return rounded < 0 ? '-' : rounded > 0 && plus ? '+' : ''
}

// Giá cổ phiếu theo đồng: 46800 thành "46.800".
export function formatPrice(value: Num): string {
  return isNum(value) ? `${signOf(value, 0, false)}${fixed(value, 0)}` : EMPTY
}

// Tiền: 4687020 thành "4.687.020 đ".
export function formatDong(value: Num): string {
  return isNum(value) ? `${formatPrice(value)} đ` : EMPTY
}

// Lời lỗ: 64521 thành "+64.521 đ", -47190 thành "-47.190 đ".
export function formatSignedDong(value: Num): string {
  return isNum(value) ? `${signOf(value, 0, true)}${fixed(value, 0)} đ` : EMPTY
}

// Thay đổi: 2,63 thành "+2,63%", -0,47 thành "-0,47%".
export function formatChangePct(value: Num, digits = 2): string {
  return isNum(value) ? `${signOf(value, digits, true)}${fixed(value, digits)}%` : EMPTY
}

// Tỉ lệ không mang nghĩa tăng giảm (ROE, biên lợi nhuận): 26,02 thành "26,02%".
export function formatPct(value: Num, digits = 2): string {
  return isNum(value) ? `${signOf(value, digits, false)}${trimmed(value, digits)}%` : EMPTY
}

// Hệ số (P/E, P/B, RSI): 8,32 thành "8,32".
export function formatRatio(value: Num, digits = 2): string {
  return isNum(value) ? `${signOf(value, digits, false)}${trimmed(value, digits)}` : EMPTY
}

// Điểm 0..1: 0,574 thành "0,57".
export function formatScore(value: Num): string {
  return isNum(value) ? fixed(value, 2) : EMPTY
}

// Số cổ phiếu: 1000 thành "1.000".
export function formatShares(value: Num): string {
  return isNum(value) ? fixed(value, 0) : EMPTY
}

// Khối lượng gọn: 17678400 thành "17,68 tr", 644800 thành "644,8k".
export function formatVolume(value: Num): string {
  if (!isNum(value)) return EMPTY
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) return `${trimmed(value / 1_000_000_000, 2)} tỷ`
  if (abs >= 1_000_000) return `${trimmed(value / 1_000_000, 2)} tr`
  if (abs >= 1_000) return `${trimmed(value / 1_000, 1)}k`
  return fixed(value, 0)
}

// Số theo tỷ đồng (vốn hóa, khối ngoại mua bán ròng): 85989 thành "85.989 tỷ", 22,76 thành "22,8 tỷ".
export function formatBillion(value: Num, signed = false): string {
  if (!isNum(value)) return EMPTY
  const digits = Math.abs(value) >= 100 ? 0 : 1
  return `${signOf(value, digits, signed)}${trimmed(value, digits)} tỷ`
}

// Thời điểm từ máy chủ: chuỗi ISO, hoặc giây epoch (khối chuyển tiếp từ dịch vụ bot).
export function toIso(value: TimeValue | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  const numeric = typeof value === 'number' ? value : /^\d+(\.\d+)?$/.test(value) ? Number(value) : null
  const date = numeric === null ? new Date(value) : new Date(numeric < 100_000_000_000 ? numeric * 1000 : numeric)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

// "04/12/2026" theo giờ Việt Nam; nhận cả "YYYY-MM-DD".
export function formatDate(value: TimeValue | null | undefined): string {
  const iso = toIso(value)
  if (!iso) return EMPTY
  const [y, m, d] = toDateKey(iso).split('-')
  return `${d}/${m}/${y}`
}

// "14:32 04/12" theo giờ Việt Nam.
export function formatDateTime(value: TimeValue | null | undefined): string {
  const iso = toIso(value)
  if (!iso) return EMPTY
  const [, m, d] = toDateKey(iso).split('-')
  return `${formatTime(iso)} ${d}/${m}`
}
