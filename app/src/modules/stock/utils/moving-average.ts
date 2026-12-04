// Đường trung bình động đơn giản (SMA) trên giá đóng cửa. Chưa đủ số phiên thì null.
export function movingAverage(values: number[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period <= 0) return values.map(() => null)
  const result: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    result.push(i >= period - 1 ? sum / period : null)
  }
  return result
}

// Khoảng xem của biểu đồ nến ngày, tính theo số phiên giao dịch.
export const CHART_RANGES = [
  { key: '1m', label: '1 tháng', sessions: 22 },
  { key: '3m', label: '3 tháng', sessions: 66 },
  { key: '6m', label: '6 tháng', sessions: 132 },
  { key: '1y', label: '1 năm', sessions: 250 },
] as const

export type ChartRangeKey = (typeof CHART_RANGES)[number]['key']

// Vùng nhìn theo chỉ số nến: các phiên cuối cùng của khoảng đã chọn (ít dữ liệu hơn thì lấy hết).
export function visibleRange(total: number, key: ChartRangeKey): { from: number; to: number } {
  const sessions = CHART_RANGES.find((range) => range.key === key)?.sessions ?? total
  return { from: Math.max(0, total - sessions), to: Math.max(0, total - 1) }
}
