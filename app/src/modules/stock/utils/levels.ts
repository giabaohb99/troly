import type { Guard, Signal } from '@/modules/stock/types/stock'
import { formatChangePct, formatDateTime, formatDong } from '@/modules/stock/utils/stock-format'

// Các mốc bán của một bot (phần trăm so với giá mua) thành các dòng chữ ngắn.
export function guardLines(guard: Guard): string[] {
  return [
    `Cắt lỗ ${formatChangePct(guard.stop_loss_pct, 0)}`,
    `Lãi từng đạt ${formatChangePct(guard.trail_after_pct, 0)} thì bám đỉnh, rơi ${guard.trailing_pct}% từ đỉnh là bán`,
    `Lãi ${formatChangePct(guard.take_profit_pct, 0)} thì chốt nửa`,
    `Giữ tối đa ${guard.max_hold_days} ngày`,
  ]
}

// Các mốc bán của bot cho một lệnh mua: giá cắt lỗ, mức bắt đầu bám đỉnh, mức chốt nửa, giờ hàng về.
export function signalLevelLines(signal: Signal): { label: string; value: string }[] {
  const { guard, levels } = signal
  const lines: { label: string; value: string }[] = []
  // Có giá thì hiện giá kèm phần trăm; lệnh cũ thiếu giá thì chỉ còn phần trăm so với giá mua.
  const withPct = (price: number | null | undefined, pct: number | null | undefined) => {
    const pctText = typeof pct === 'number' ? formatChangePct(pct, 0) : null
    if (price) return pctText ? `${formatDong(price)} (${pctText})` : formatDong(price)
    return pctText ? `${pctText} so với giá mua` : ''
  }
  const stop = withPct(levels?.stop_price_vnd, guard?.stop_loss_pct)
  if (stop) lines.push({ label: 'Cắt lỗ', value: stop })
  const trail = withPct(levels?.trail_start_price_vnd, guard?.trail_after_pct)
  if (trail) lines.push({ label: 'Bắt đầu bám đỉnh', value: guard?.trailing_pct ? `${trail}, rơi ${guard.trailing_pct}% từ đỉnh thì bán` : trail })
  const take = withPct(levels?.take_profit_price_vnd, guard?.take_profit_pct)
  if (take) lines.push({ label: 'Chốt nửa', value: take })
  if (levels?.sellable_at) lines.push({ label: 'Hàng về', value: formatDateTime(levels.sellable_at) })
  if (guard?.max_hold_days) lines.push({ label: 'Giữ tối đa', value: `${guard.max_hold_days} ngày` })
  return lines
}
