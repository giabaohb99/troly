import { describe, expect, it } from 'vitest'
import type { Fundamentals } from '@/modules/stock/types/stock'
import { brokerRatingLabel, financeGroups, profileLines, sentimentTone, targetGapPct, technicalLines, verdictLabel } from '@/modules/stock/utils/detail'

const base: Fundamentals = {
  is_bank: false,
  period: 'Q3/2026',
  published: '2026-10-29',
  market_cap_bn: 85989,
  pe: 8.32,
  pb: 2.01,
  pe_own_median: 19.28,
  roe_pct: 26.02,
  roa_pct: 13.46,
  net_margin_pct: 17.88,
  gross_margin_pct: 32.92,
  debt_to_equity: 0.71,
  dividend_yield_pct: 2.19,
  revenue_growth_pct: -20.1,
  profit_growth_pct: 11.8,
  profit_growth_ttm_pct: 14.8,
  npl_pct: null,
  nim_pct: null,
  casa_pct: null,
  broker_rating: 'BUY',
  broker_target: 64400,
  foreign_pct: 24.82,
  fetched_at: 1796370636,
}

const labels = (f: Fundamentals) => financeGroups(f).flatMap((group) => group.lines.map((line) => line.label))
const find = (f: Fundamentals, label: string) => financeGroups(f).flatMap((group) => group.lines).find((line) => line.label === label)

describe('thẻ Tài chính', () => {
  it('doanh nghiệp thường: biên gộp và nợ trên vốn chủ, không có chỉ số ngân hàng', () => {
    expect(labels(base)).toContain('Biên lợi nhuận gộp')
    expect(labels(base)).toContain('Nợ trên vốn chủ')
    expect(labels(base)).not.toContain('Nợ xấu')
    expect(find(base, 'Biên lợi nhuận gộp')?.value).toBe('32,92%')
    expect(find(base, 'Nợ trên vốn chủ')?.value).toBe('0,71 lần')
  })

  it('ngân hàng: nợ xấu, NIM, CASA thay cho biên gộp và nợ trên vốn chủ', () => {
    const bank = { ...base, is_bank: true, gross_margin_pct: null, debt_to_equity: null, npl_pct: 0.71, nim_pct: 2.9, casa_pct: 33.07 }
    expect(labels(bank)).not.toContain('Biên lợi nhuận gộp')
    expect(labels(bank)).not.toContain('Nợ trên vốn chủ')
    expect(find(bank, 'Nợ xấu')?.value).toBe('0,71%')
    expect(find(bank, 'NIM')?.value).toBe('2,9%')
    expect(find(bank, 'CASA')?.value).toBe('33,07%')
  })

  it('tăng trưởng có dấu và màu, định giá theo lối Việt Nam', () => {
    expect(find(base, 'Doanh thu')).toEqual({ label: 'Doanh thu', value: '-20,1%', tone: 'down' })
    expect(find(base, 'Lợi nhuận')).toEqual({ label: 'Lợi nhuận', value: '+11,8%', tone: 'up' })
    expect(find(base, 'P/E')?.value).toBe('8,32')
    expect(find(base, 'Vốn hóa')?.value).toBe('85.989 tỷ')
  })

  it('đánh giá của công ty chứng khoán đổi sang chữ Việt, mã lạ giữ nguyên', () => {
    expect(brokerRatingLabel('BUY')).toBe('Mua')
    expect(brokerRatingLabel('hold')).toBe('Giữ')
    expect(brokerRatingLabel('Strong Buy')).toBe('Mua mạnh')
    expect(brokerRatingLabel('ACCUMULATE')).toBe('ACCUMULATE')
    expect(brokerRatingLabel('')).toBeNull()
    expect(brokerRatingLabel(null)).toBeNull()
  })

  it('giá mục tiêu so với giá hiện tại', () => {
    expect(targetGapPct(64400, 46800)).toBeCloseTo(37.61, 2)
    expect(targetGapPct(null, 46800)).toBeNull()
    expect(targetGapPct(64400, 0)).toBeNull()
  })
})

describe('thẻ Tổng quan', () => {
  it('hồ sơ đà giá và rủi ro: bỏ đơn vị khỏi nhãn, lợi suất có dấu, độ biến động không dấu', () => {
    expect(
      profileLines({ '1 tháng (%)': -11.2, '6 tháng (%)': 4, 'độ biến động năm hóa (%)': 32.2, 'sụt sâu nhất 6 tháng (%)': -34.7, '3 tháng so với VN-Index (điểm %)': -16.3, 'thiếu (%)': null }),
    ).toEqual([
      { label: '1 tháng', value: '-11,2%', tone: 'down' },
      { label: '6 tháng', value: '+4,0%', tone: 'up' },
      { label: 'Độ biến động năm hóa', value: '32,2%' },
      { label: 'Sụt sâu nhất 6 tháng', value: '-34,7%', tone: 'down' },
      { label: '3 tháng so với VN-Index', value: '-16,3 điểm %', tone: 'down' },
      { label: 'Thiếu', value: '--' },
    ])
    expect(profileLines(null)).toEqual([])
  })

  it('tín hiệu kỹ thuật', () => {
    const lines = technicalLines({ vol_ratio: 2.44, rsi: 63.9, ma20: 151200, ma50: 148000, high20: 151800, below_high_pct: 0, avg_value_bn: 85.4, foreign_net_bn: 10.1, score: 0.73 })
    expect(lines.find((line) => line.label === 'RSI')?.value).toBe('63,9')
    expect(lines.find((line) => line.label === 'Khối lượng so với bình quân')?.value).toBe('2,44 lần')
    expect(lines.find((line) => line.label === 'Khối ngoại mua bán ròng')).toEqual({ label: 'Khối ngoại mua bán ròng', value: '+10,1 tỷ', tone: 'up' })
    expect(technicalLines(null)).toEqual([])
  })
})

describe('tin tức và nhận định', () => {
  it('nhãn của nguồn tin', () => {
    expect(sentimentTone('tích cực')).toBe('up')
    expect(sentimentTone('Tiêu cực')).toBe('down')
    expect(sentimentTone('trung tính')).toBe('none')
    expect(sentimentTone('')).toBeNull()
  })

  it('nhận định của Claude', () => {
    expect(verdictLabel('buy')).toBe('Chọn mua')
    expect(verdictLabel('skip')).toBe('Bỏ qua')
  })
})
