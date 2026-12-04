import type { Fundamentals, Technical } from '@/modules/stock/types/stock'
import { signTone, type PriceTone } from '@/modules/stock/utils/price-tone'
import { EMPTY, formatBillion, formatChangePct, formatPct, formatPrice, formatRatio, formatScore } from '@/modules/stock/utils/stock-format'

// Phần logic thuần của trang một mã: dựng các dòng chữ từ khối số liệu máy chủ chuyển tiếp.

export interface DetailLine {
  label: string
  value: string
  tone?: PriceTone
}

export interface DetailGroup {
  title: string
  lines: DetailLine[]
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// Hồ sơ đà giá và rủi ro: khóa là nhãn tiếng Việt kèm đơn vị trong ngoặc, ví dụ "1 tháng (%)",
// "3 tháng so với VN-Index (điểm %)". Lợi suất có dấu và tô màu; độ biến động thì không.
export function profileLines(profile: Record<string, number | null> | null | undefined): DetailLine[] {
  if (!profile) return []
  return Object.entries(profile).map(([key, value]) => {
    const unit = key.match(/\(([^)]*)\)\s*$/)?.[1] ?? ''
    const label = capitalize(key.replace(/\s*\([^)]*\)\s*$/, ''))
    if (typeof value !== 'number') return { label, value: EMPTY }
    if (/biến động/i.test(key)) return { label, value: formatPct(value, 1) }
    if (unit.includes('điểm')) return { label, value: `${formatChangePct(value, 1).replace('%', '')} điểm %`, tone: signTone(value) }
    return { label, value: formatChangePct(value, 1), tone: signTone(value) }
  })
}

// Tín hiệu kỹ thuật thành các dòng nhãn và số.
export function technicalLines(technical: Technical | null | undefined): DetailLine[] {
  if (!technical) return []
  const lines: DetailLine[] = [
    { label: 'RSI', value: formatRatio(technical.rsi, 1) },
    { label: 'MA20', value: formatPrice(technical.ma20) },
    { label: 'MA50', value: formatPrice(technical.ma50) },
    { label: 'Đỉnh 20 phiên', value: formatPrice(technical.high20) },
    { label: 'Cách đỉnh 20 phiên', value: formatPct(technical.below_high_pct, 1) },
    { label: 'Khối lượng so với bình quân', value: typeof technical.vol_ratio === 'number' ? `${formatRatio(technical.vol_ratio)} lần` : EMPTY },
    { label: 'Giá trị giao dịch bình quân', value: formatBillion(technical.avg_value_bn) },
    { label: 'Khối ngoại mua bán ròng', value: formatBillion(technical.foreign_net_bn, true), tone: signTone(technical.foreign_net_bn) },
    { label: 'Điểm kỹ thuật', value: formatScore(technical.score) },
  ]
  return lines
}

// Chỉ số tài chính theo nhóm. Ngân hàng hiện nợ xấu, NIM, CASA thay cho biên gộp và nợ trên vốn chủ.
export function financeGroups(f: Fundamentals): DetailGroup[] {
  const growth = (label: string, value: number | null): DetailLine => ({ label, value: formatChangePct(value, 1), tone: signTone(value) })
  const efficiency: DetailLine[] = [
    { label: 'ROE', value: formatPct(f.roe_pct) },
    { label: 'ROA', value: formatPct(f.roa_pct) },
    { label: 'Biên lợi nhuận ròng', value: formatPct(f.net_margin_pct) },
  ]
  if (f.is_bank) {
    efficiency.push({ label: 'Nợ xấu', value: formatPct(f.npl_pct) }, { label: 'NIM', value: formatPct(f.nim_pct) }, { label: 'CASA', value: formatPct(f.casa_pct) })
  } else {
    efficiency.push({ label: 'Biên lợi nhuận gộp', value: formatPct(f.gross_margin_pct) }, { label: 'Nợ trên vốn chủ', value: typeof f.debt_to_equity === 'number' ? `${formatRatio(f.debt_to_equity)} lần` : EMPTY })
  }
  return [
    {
      title: 'Định giá',
      lines: [
        { label: 'P/E', value: formatRatio(f.pe) },
        { label: 'P/E trung vị của chính mã', value: formatRatio(f.pe_own_median) },
        { label: 'P/B', value: formatRatio(f.pb) },
        { label: 'Vốn hóa', value: formatBillion(f.market_cap_bn) },
        { label: 'Lợi suất cổ tức', value: formatPct(f.dividend_yield_pct) },
      ],
    },
    { title: f.is_bank ? 'Hiệu quả và chất lượng tài sản' : 'Hiệu quả và đòn bẩy', lines: efficiency },
    {
      title: 'Tăng trưởng',
      lines: [growth('Doanh thu', f.revenue_growth_pct), growth('Lợi nhuận', f.profit_growth_pct), growth('Lợi nhuận 4 quý gần nhất', f.profit_growth_ttm_pct)],
    },
    { title: 'Sở hữu', lines: [{ label: 'Nước ngoài nắm giữ', value: formatPct(f.foreign_pct) }] },
  ]
}

const BROKER_RATINGS: Record<string, string> = {
  BUY: 'Mua',
  STRONG_BUY: 'Mua mạnh',
  OUTPERFORM: 'Khả quan',
  ADD: 'Tăng tỷ trọng',
  HOLD: 'Giữ',
  NEUTRAL: 'Trung lập',
  REDUCE: 'Giảm tỷ trọng',
  UNDERPERFORM: 'Kém khả quan',
  SELL: 'Bán',
}

// Đánh giá của công ty chứng khoán (ý kiến bên ngoài): đổi mã tiếng Anh sang chữ Việt, mã lạ thì giữ nguyên.
export function brokerRatingLabel(rating: string | null | undefined): string | null {
  const key = rating?.trim()
  if (!key) return null
  return BROKER_RATINGS[key.toUpperCase().replace(/[\s-]+/g, '_')] ?? key
}

// Giá mục tiêu cách giá hiện tại bao nhiêu phần trăm.
export function targetGapPct(target: number | null | undefined, price: number | null | undefined): number | null {
  if (!target || !price) return null
  return ((target - price) / price) * 100
}

// Nhãn tích cực, tiêu cực do nguồn tin gắn.
export function sentimentTone(sentiment: string | null | undefined): PriceTone | null {
  const text = sentiment?.trim().toLowerCase()
  if (!text) return null
  if (text === 'tích cực') return 'up'
  if (text === 'tiêu cực') return 'down'
  return 'none'
}

// Nhận định của Claude trong bot: mua hoặc bỏ qua.
export function verdictLabel(decision: string): string {
  return decision === 'buy' ? 'Chọn mua' : decision === 'skip' ? 'Bỏ qua' : decision
}
