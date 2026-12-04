import type { Alert, AlertInput, AlertKind, Guard } from '@/modules/stock/types/stock'
import { formatChangePct, formatDong, formatPrice, formatRatio } from '@/modules/stock/utils/stock-format'
import { parsePrice } from '@/modules/stock/utils/trade-form'

// Phần logic thuần của mốc canh giá (dừng lỗ, chốt lời, bám đỉnh). Trợ lý không nối tài khoản chứng khoán nên đây là
// mốc để BÁO khi giá chạm, không phải lệnh bán.

export const ALERT_NOTE = 'Trợ lý chỉ báo khi giá chạm mốc, không tự bán. Muốn tự động bán thì đặt lệnh điều kiện trên app công ty chứng khoán với cùng mức giá.'

export const ALERT_KINDS: AlertKind[] = ['stop_loss', 'take_profit', 'trailing']

export const ALERT_LABEL: Record<AlertKind, string> = { stop_loss: 'Dừng lỗ', take_profit: 'Chốt lời', trailing: 'Bám đỉnh' }

export const ALERT_HELP: Record<AlertKind, string> = {
  stop_loss: 'Báo khi giá về tới mức này hoặc thấp hơn.',
  take_profit: 'Báo khi giá lên tới mức này hoặc cao hơn.',
  trailing: 'Khi giá lên tới giá bắt đầu bám, trợ lý nhớ đỉnh cao nhất; giá rơi đủ số phần trăm từ đỉnh thì báo.',
}

export const TRAIL_PCT_MIN = 1
export const TRAIL_PCT_MAX = 50

// Mức giá cách mốc so sánh bao nhiêu phần trăm; thiếu số thì null.
export function pctFrom(level: number | null | undefined, base: number | null | undefined): number | null {
  if (!level || !base || level <= 0 || base <= 0) return null
  return ((level - base) / base) * 100
}

// Dòng so sánh hiện ngay khi gõ: "-7,0% so với giá hiện tại 46.800 đ · -5,2% so với giá vốn 45.900 đ".
export function compareText(level: number | null, currentPrice: number | null | undefined, avgPrice: number | null | undefined): string {
  const parts: string[] = []
  const withCurrent = pctFrom(level, currentPrice)
  if (withCurrent !== null) parts.push(`${formatChangePct(withCurrent, 1)} so với giá hiện tại ${formatDong(currentPrice)}`)
  const withCost = pctFrom(level, avgPrice)
  if (withCost !== null) parts.push(`${formatChangePct(withCost, 1)} so với giá vốn ${formatDong(avgPrice)}`)
  return parts.join(' · ')
}

// Mốc đang chờ, xếp theo thứ tự dừng lỗ, chốt lời, bám đỉnh. Máy chủ cũ chưa trả trường alerts thì coi là rỗng.
export function activeAlerts(alerts: Alert[] | null | undefined): Alert[] {
  return (alerts ?? []).filter((alert) => alert.status === 'active').sort((a, b) => ALERT_KINDS.indexOf(a.kind) - ALERT_KINDS.indexOf(b.kind))
}

export function findAlert(alerts: Alert[] | null | undefined, kind: AlertKind): Alert | null {
  return activeAlerts(alerts).find((alert) => alert.kind === kind) ?? null
}

// Bám đỉnh: mức sẽ báo khi đỉnh là `peak`.
export function trailingTrigger(peak: number, trailPct: number): number {
  return Math.round(peak * (1 - trailPct / 100))
}

// Một mốc thành chữ gọn. Mốc bám đỉnh đang bám thì hiện mức sẽ báo lúc này.
export function alertText(alert: Alert): string {
  if (alert.kind !== 'trailing') return `${ALERT_LABEL[alert.kind]} ${formatPrice(alert.price_vnd)}`
  if (alert.trigger_price_vnd) return `Bám đỉnh đang bám, báo khi về ${formatPrice(alert.trigger_price_vnd)}`
  return `Bám đỉnh từ ${formatPrice(alert.start_price_vnd)}, rơi ${formatRatio(alert.trail_pct, 1)}%`
}

// Các mốc đang chờ của một mã trên một dòng: "Dừng lỗ 17.820 · Chốt lời 24.750 · Bám đỉnh từ 22.176, rơi 8%".
export function alertSummary(alerts: Alert[] | null | undefined): string {
  return activeAlerts(alerts).map(alertText).join(' · ')
}

// Mốc đã chạm: "Chạm mốc dừng lỗ 17.820 đ, giá lúc đó 17.800 đ".
export function triggeredText(alert: Alert): string {
  const level = alert.kind === 'trailing' ? (alert.trigger_price_vnd ?? (alert.peak_price_vnd && alert.trail_pct ? trailingTrigger(alert.peak_price_vnd, alert.trail_pct) : null)) : alert.price_vnd
  const head = `Chạm mốc ${ALERT_LABEL[alert.kind].toLowerCase()}${level ? ` ${formatDong(level)}` : ''}`
  return alert.triggered_price_vnd ? `${head}, giá lúc đó ${formatDong(alert.triggered_price_vnd)}` : head
}

// Phần trăm người dùng gõ: "8", "7,5", "8%".
export function parsePct(text: string): number | null {
  const clean = text.trim().replace(/\s+/g, '').replace(/%$/, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(clean)) return null
  const value = Number(clean)
  return Number.isFinite(value) ? value : null
}

export interface AlertFormValues {
  priceText: string
  // Chỉ dùng cho bám đỉnh: phần trăm rơi từ đỉnh.
  pctText: string
}

export type AlertFormResult = { ok: true; input: AlertInput } | { ok: false; error: string }

// Kiểm đầu vào của một phần trong hộp Mốc canh giá. Với bám đỉnh, priceText là giá bắt đầu bám.
export function readAlertForm(symbol: string, kind: AlertKind, values: AlertFormValues): AlertFormResult {
  const price = parsePrice(values.priceText)
  if (kind !== 'trailing') {
    if (!price) return { ok: false, error: `Giá ${ALERT_LABEL[kind].toLowerCase()} chưa đúng, ví dụ 46.8 hoặc 46800.` }
    return { ok: true, input: { symbol, kind, price_vnd: price } }
  }
  if (!price) return { ok: false, error: 'Giá bắt đầu bám chưa đúng, ví dụ 46.8 hoặc 46800.' }
  const pct = parsePct(values.pctText)
  if (pct === null || pct < TRAIL_PCT_MIN || pct > TRAIL_PCT_MAX) return { ok: false, error: `Phần trăm rơi từ đỉnh phải từ ${TRAIL_PCT_MIN} đến ${TRAIL_PCT_MAX}.` }
  return { ok: true, input: { symbol, kind, start_price_vnd: price, trail_pct: pct } }
}

// Mốc nằm sai phía so với giá hiện tại thì sẽ báo (hoặc bám) ngay: nói trước cho người dùng biết, không chặn.
export function immediateNote(kind: AlertKind, level: number | null, currentPrice: number | null | undefined): string | null {
  if (!level || !currentPrice) return null
  if (kind === 'stop_loss' && level >= currentPrice) return 'Mốc này không thấp hơn giá hiện tại nên trợ lý sẽ báo ngay ở lần kiểm kế tiếp.'
  if (kind === 'take_profit' && level <= currentPrice) return 'Mốc này không cao hơn giá hiện tại nên trợ lý sẽ báo ngay ở lần kiểm kế tiếp.'
  if (kind === 'trailing' && level <= currentPrice) return 'Giá hiện tại đã tới giá bắt đầu bám nên mốc bám đỉnh ngay từ lần kiểm kế tiếp.'
  return null
}

export interface BotAlertLevels {
  stop_price_vnd: number
  take_profit_price_vnd: number
  trail_start_price_vnd: number
  trail_pct: number
}

// Ba mốc máy chủ sẽ đặt khi làm theo tín hiệu mua: tính từ mốc bán của bot trên GIÁ KHỚP THẬT của người dùng, làm tròn đồng.
export function botAlertLevels(priceVnd: number, guard: Guard): BotAlertLevels {
  return {
    stop_price_vnd: Math.round(priceVnd * (1 + guard.stop_loss_pct / 100)),
    take_profit_price_vnd: Math.round(priceVnd * (1 + guard.take_profit_pct / 100)),
    trail_start_price_vnd: Math.round(priceVnd * (1 + guard.trail_after_pct / 100)),
    trail_pct: guard.trailing_pct,
  }
}

// Ba mốc trên thành ba dòng chữ cho hộp Đã làm theo.
export function botAlertLines(priceVnd: number, guard: Guard): { label: string; value: string }[] {
  const levels = botAlertLevels(priceVnd, guard)
  return [
    { label: ALERT_LABEL.stop_loss, value: `${formatDong(levels.stop_price_vnd)} (${formatChangePct(guard.stop_loss_pct, 0)})` },
    { label: ALERT_LABEL.take_profit, value: `${formatDong(levels.take_profit_price_vnd)} (${formatChangePct(guard.take_profit_pct, 0)})` },
    { label: ALERT_LABEL.trailing, value: `từ ${formatDong(levels.trail_start_price_vnd)} (${formatChangePct(guard.trail_after_pct, 0)}), rơi ${formatRatio(levels.trail_pct, 1)}% từ đỉnh thì báo` },
  ]
}
