import type { CryptoGuard, LiveItem } from '@/modules/stock/types/crypto'
import type { TimeValue } from '@/modules/stock/types/stock'
import { EMPTY, formatChangePct, toIso } from '@/modules/stock/utils/stock-format'

// Phần logic thuần của màn Tiền ảo: định dạng USD, câu trạng thái đang chạy hay mất kết nối, gộp và lọc dòng trực tiếp,
// đổi hạn giữ sang chữ, liên kết biểu đồ ngoài.

type Num = number | null | undefined
const isNum = (value: Num): value is number => typeof value === 'number' && Number.isFinite(value)

// Tiền USD: hai số lẻ, dấu chấm ngăn nghìn, dấu phẩy thập phân, kèm chữ USD. 387.36 thành "387,36 USD".
export function formatUsd(value: Num, signed = false): string {
  if (!isNum(value)) return EMPTY
  const rounded = Number(value.toFixed(2))
  const sign = rounded < 0 ? '-' : rounded > 0 && signed ? '+' : ''
  return `${sign}${Math.abs(rounded).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
}

export const formatSignedUsd = (value: Num) => formatUsd(value, true)

// Giờ phút giây theo giờ Việt Nam: "14:03:12".
export function formatClock(value: TimeValue | null | undefined): string {
  const iso = toIso(value)
  if (!iso) return EMPTY
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(iso)).replace(/^24/, '00')
}

// Dữ liệu tải về quá lâu thì coi là mất kết nối.
export const STALE_AFTER_MS = 15_000

export type FeedState = 'live' | 'stopped' | 'stale'

// Trạng thái của dải đầu màn: đang chạy trực tiếp khi bên tiền ảo đang chạy VÀ dữ liệu vừa tải dưới 15 giây.
// Quá 15 giây chưa tải lại được thì là mất kết nối (khi đó không còn biết bên kia chạy hay tắt).
export function feedState(input: { running: boolean; updatedAtMs: number | null | undefined; nowMs: number }): FeedState {
  if (!input.updatedAtMs || input.nowMs - input.updatedAtMs >= STALE_AFTER_MS) return 'stale'
  return input.running ? 'live' : 'stopped'
}

export function feedStatusText(state: FeedState, updatedAtMs: number | null | undefined): string {
  if (state === 'live') return 'Đang chạy trực tiếp'
  if (state === 'stopped') return 'Bên tiền ảo đang tắt'
  return updatedAtMs ? `Mất kết nối, cập nhật cuối lúc ${formatClock(updatedAtMs)}` : 'Mất kết nối, chưa tải được số liệu'
}

// Khóa nhận ra một dòng trực tiếp: máy chủ không cấp mã, nên gộp theo (ts, bot, agent, symbol, message).
export function liveKey(item: LiveItem): string {
  return [item.ts, item.bot, item.agent, item.symbol, item.message].join('|')
}

export const LIVE_MAX = 200

const liveSeconds = (item: LiveItem): number => {
  const iso = toIso(item.ts)
  return iso ? Date.parse(iso) / 1000 : 0
}

// Gộp lượt tải mới vào danh sách đang giữ: không lặp dòng đã có, mới nhất trên cùng, giữ tối đa 200 dòng.
// `added` là khóa của các dòng vừa xuất hiện (để làm sáng trong chốc lát).
export function mergeLive(existing: LiveItem[], incoming: LiveItem[] | null | undefined, max = LIVE_MAX): { items: LiveItem[]; added: string[] } {
  const seen = new Set(existing.map(liveKey))
  const added: string[] = []
  const fresh: LiveItem[] = []
  for (const item of incoming ?? []) {
    const key = liveKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    added.push(key)
    fresh.push(item)
  }
  if (!fresh.length) return { items: existing, added }
  // Sắp ổn định theo thời gian giảm dần; trùng giờ thì giữ thứ tự máy chủ trả (dòng mới đứng trước dòng cũ).
  const items = [...fresh, ...existing]
    .map((item, index) => ({ item, index, at: liveSeconds(item) }))
    .sort((a, b) => b.at - a.at || a.index - b.index)
    .slice(0, max)
    .map((entry) => entry.item)
  return { items, added }
}

// Bộ lọc nhanh của danh sách trực tiếp: tất cả, mua bán và việc quan trọng (kind keep), hoặc theo một bot.
export const LIVE_ALL = 'all'
export const LIVE_KEEP = 'keep'
export const liveBotFilter = (name: string) => `bot:${name}`

export function filterLive(items: LiveItem[], filter: string): LiveItem[] {
  if (filter === LIVE_KEEP) return items.filter((item) => item.kind === 'keep')
  if (filter.startsWith('bot:')) return items.filter((item) => item.bot === filter.slice(4))
  return items
}

const plural = (value: number, unit: string) => `${value.toLocaleString('vi-VN')} ${unit}`

// Hạn giữ của bot tính bằng phút đổi sang chữ: 45 thành "45 phút", 120 thành "2 giờ", 90 thành "1 giờ 30 phút".
export function formatHoldMinutes(minutes: Num): string {
  if (!isNum(minutes) || minutes <= 0) return EMPTY
  const total = Math.round(minutes)
  if (total < 60) return plural(Math.max(1, total), 'phút')
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return rest ? `${plural(hours, 'giờ')} ${plural(rest, 'phút')}` : plural(hours, 'giờ')
}

// Đã giữ bao lâu, tính từ lúc mua tới bây giờ.
export function formatHeldFor(openedAt: TimeValue | null | undefined, nowMs: number): string {
  const iso = toIso(openedAt)
  if (!iso) return EMPTY
  const minutes = (nowMs - Date.parse(iso)) / 60_000
  if (minutes < 1) return 'dưới 1 phút'
  if (minutes >= 48 * 60) return plural(Math.floor(minutes / (24 * 60)), 'ngày')
  return formatHoldMinutes(Math.floor(minutes))
}

// Các mốc bán của một bot tiền ảo thành các dòng chữ ngắn.
export function cryptoGuardLines(guard: CryptoGuard | null | undefined): string[] {
  if (!guard) return []
  const lines: string[] = []
  if (isNum(guard.stop_loss_pct)) lines.push(`Cắt lỗ ${formatChangePct(guard.stop_loss_pct, 0)}`)
  if (isNum(guard.trail_after_pct)) lines.push(`Lãi từng đạt ${formatChangePct(guard.trail_after_pct, 0)} thì bám đỉnh${isNum(guard.trailing_pct) ? `, rơi ${guard.trailing_pct}% từ đỉnh là bán` : ''}`)
  if (isNum(guard.take_profit_pct)) lines.push(`Lãi ${formatChangePct(guard.take_profit_pct, 0)} thì chốt nửa`)
  if (isNum(guard.max_hold_minutes) && guard.max_hold_minutes > 0) lines.push(`Giữ tối đa ${formatHoldMinutes(guard.max_hold_minutes)}`)
  return lines
}

// Trang biểu đồ ngoài của một coin theo địa chỉ token Solana. Địa chỉ lạ (không phải base58 dài 32 tới 44) thì không tạo liên kết.
export function coinChartUrl(mint: string | null | undefined): string | null {
  const address = mint?.trim()
  if (!address || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return null
  return `https://dexscreener.com/solana/${address}`
}
