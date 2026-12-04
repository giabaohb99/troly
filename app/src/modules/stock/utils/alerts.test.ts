import { describe, expect, it } from 'vitest'
import type { Alert } from '@/modules/stock/types/stock'
import {
  activeAlerts,
  ALERT_NOTE,
  alertSummary,
  alertText,
  botAlertLevels,
  botAlertLines,
  compareText,
  findAlert,
  immediateNote,
  parsePct,
  pctFrom,
  readAlertForm,
  trailingTrigger,
  triggeredText,
} from '@/modules/stock/utils/alerts'

function alert(extra: Partial<Alert>): Alert {
  return {
    id: 1,
    symbol: 'HPG',
    kind: 'stop_loss',
    price_vnd: null,
    start_price_vnd: null,
    trail_pct: null,
    peak_price_vnd: null,
    trigger_price_vnd: null,
    status: 'active',
    triggered_at: null,
    triggered_price_vnd: null,
    signal_id: null,
    note: null,
    created_at: '2026-12-04T02:00:00Z',
    ...extra,
  }
}

const stop = alert({ id: 1, kind: 'stop_loss', price_vnd: 17820, trigger_price_vnd: 17820 })
const take = alert({ id: 2, kind: 'take_profit', price_vnd: 24750, trigger_price_vnd: 24750 })
const trail = alert({ id: 3, kind: 'trailing', start_price_vnd: 22176, trail_pct: 8 })

describe('mốc canh giá: phần trăm so với giá hiện tại và giá vốn', () => {
  it('tính phần trăm chênh so với mốc so sánh', () => {
    expect(pctFrom(17820, 19800)).toBeCloseTo(-10)
    expect(pctFrom(24750, 19800)).toBeCloseTo(25)
    expect(pctFrom(19800, 19800)).toBe(0)
  })

  it('thiếu số thì null, không chia cho 0', () => {
    expect(pctFrom(null, 19800)).toBeNull()
    expect(pctFrom(17820, null)).toBeNull()
    expect(pctFrom(17820, 0)).toBeNull()
    expect(pctFrom(0, 19800)).toBeNull()
  })

  it('dòng so sánh: giá hiện tại, thêm giá vốn nếu đang giữ', () => {
    expect(compareText(17820, 19800, 19000)).toBe('-10,0% so với giá hiện tại 19.800 đ · -6,2% so với giá vốn 19.000 đ')
    expect(compareText(24750, 19800, null)).toBe('+25,0% so với giá hiện tại 19.800 đ')
    expect(compareText(24750, null, 19000)).toBe('+30,3% so với giá vốn 19.000 đ')
    expect(compareText(null, 19800, 19000)).toBe('')
    expect(compareText(24750, null, null)).toBe('')
  })
})

describe('mốc canh giá: mô tả gọn', () => {
  it('từng loại mốc', () => {
    expect(alertText(stop)).toBe('Dừng lỗ 17.820')
    expect(alertText(take)).toBe('Chốt lời 24.750')
    expect(alertText(trail)).toBe('Bám đỉnh từ 22.176, rơi 8%')
    expect(alertText({ ...trail, trail_pct: 7.5 })).toBe('Bám đỉnh từ 22.176, rơi 7,5%')
  })

  it('mốc bám đỉnh đang bám thì hiện mức sẽ báo', () => {
    expect(alertText({ ...trail, peak_price_vnd: 23400, trigger_price_vnd: 21528 })).toBe('Bám đỉnh đang bám, báo khi về 21.528')
    expect(trailingTrigger(23400, 8)).toBe(21528)
  })

  it('gộp các mốc đang chờ của một mã theo thứ tự dừng lỗ, chốt lời, bám đỉnh', () => {
    expect(alertSummary([trail, take, stop])).toBe('Dừng lỗ 17.820 · Chốt lời 24.750 · Bám đỉnh từ 22.176, rơi 8%')
    expect(alertSummary([take])).toBe('Chốt lời 24.750')
  })

  it('bỏ mốc đã chạm, đã hủy; máy chủ cũ không trả alerts thì coi là rỗng', () => {
    expect(alertSummary([stop, { ...take, status: 'triggered' }, { ...trail, status: 'cancelled' }])).toBe('Dừng lỗ 17.820')
    expect(alertSummary(undefined)).toBe('')
    expect(alertSummary(null)).toBe('')
    expect(activeAlerts(undefined)).toEqual([])
    expect(findAlert([stop, take], 'take_profit')?.id).toBe(2)
    expect(findAlert([{ ...take, status: 'triggered' }], 'take_profit')).toBeNull()
    expect(findAlert(null, 'trailing')).toBeNull()
  })

  it('mốc đã chạm', () => {
    expect(triggeredText({ ...stop, status: 'triggered', triggered_price_vnd: 17800 })).toBe('Chạm mốc dừng lỗ 17.820 đ, giá lúc đó 17.800 đ')
    expect(triggeredText({ ...take, status: 'triggered', triggered_price_vnd: null })).toBe('Chạm mốc chốt lời 24.750 đ')
    expect(triggeredText({ ...trail, status: 'triggered', peak_price_vnd: 23400, triggered_price_vnd: 21500 })).toBe('Chạm mốc bám đỉnh 21.528 đ, giá lúc đó 21.500 đ')
  })

  it('câu nhắc không có chữ mang tính lời khuyên', () => {
    expect(ALERT_NOTE).toContain('Trợ lý chỉ báo khi giá chạm mốc, không tự bán.')
    expect(ALERT_NOTE).not.toMatch(/nên bán|nên mua|khuyến nghị/i)
  })
})

describe('mốc canh giá: kiểm đầu vào của hộp', () => {
  it('dừng lỗ, chốt lời: giá gõ theo nghìn đồng hoặc đủ số', () => {
    expect(readAlertForm('HPG', 'stop_loss', { priceText: '17.8', pctText: '' })).toEqual({ ok: true, input: { symbol: 'HPG', kind: 'stop_loss', price_vnd: 17800 } })
    expect(readAlertForm('HPG', 'take_profit', { priceText: '24750', pctText: '' })).toEqual({ ok: true, input: { symbol: 'HPG', kind: 'take_profit', price_vnd: 24750 } })
    expect(readAlertForm('HPG', 'take_profit', { priceText: '24.750', pctText: '' })).toMatchObject({ ok: true, input: { price_vnd: 24750 } })
  })

  it('giá sai thì báo lỗi tiếng Việt', () => {
    expect(readAlertForm('HPG', 'stop_loss', { priceText: '', pctText: '' })).toEqual({ ok: false, error: 'Giá dừng lỗ chưa đúng, ví dụ 46.8 hoặc 46800.' })
    expect(readAlertForm('HPG', 'take_profit', { priceText: 'abc', pctText: '' })).toEqual({ ok: false, error: 'Giá chốt lời chưa đúng, ví dụ 46.8 hoặc 46800.' })
    expect(readAlertForm('HPG', 'stop_loss', { priceText: '0', pctText: '' })).toMatchObject({ ok: false })
  })

  it('bám đỉnh: cần giá bắt đầu bám và phần trăm rơi từ 1 đến 50', () => {
    expect(readAlertForm('HPG', 'trailing', { priceText: '22.2', pctText: '8' })).toEqual({ ok: true, input: { symbol: 'HPG', kind: 'trailing', start_price_vnd: 22200, trail_pct: 8 } })
    expect(readAlertForm('HPG', 'trailing', { priceText: '22176', pctText: '7,5%' })).toMatchObject({ ok: true, input: { start_price_vnd: 22176, trail_pct: 7.5 } })
    expect(readAlertForm('HPG', 'trailing', { priceText: '', pctText: '8' })).toEqual({ ok: false, error: 'Giá bắt đầu bám chưa đúng, ví dụ 46.8 hoặc 46800.' })
    for (const pctText of ['', '0', '0,5', '51', 'x', '-8']) {
      expect(readAlertForm('HPG', 'trailing', { priceText: '22.2', pctText })).toEqual({ ok: false, error: 'Phần trăm rơi từ đỉnh phải từ 1 đến 50.' })
    }
    expect(readAlertForm('HPG', 'trailing', { priceText: '22.2', pctText: '1' })).toMatchObject({ ok: true })
    expect(readAlertForm('HPG', 'trailing', { priceText: '22.2', pctText: '50' })).toMatchObject({ ok: true })
  })

  it('đọc phần trăm người dùng gõ', () => {
    expect(parsePct('8')).toBe(8)
    expect(parsePct(' 7,5 % ')).toBe(7.5)
    expect(parsePct('7.5')).toBe(7.5)
    expect(parsePct('')).toBeNull()
    expect(parsePct('tám')).toBeNull()
  })

  it('mốc nằm sai phía so với giá hiện tại thì nói trước là sẽ báo ngay', () => {
    expect(immediateNote('stop_loss', 20000, 19800)).toMatch(/báo ngay/)
    expect(immediateNote('stop_loss', 17820, 19800)).toBeNull()
    expect(immediateNote('take_profit', 19000, 19800)).toMatch(/báo ngay/)
    expect(immediateNote('take_profit', 24750, 19800)).toBeNull()
    expect(immediateNote('trailing', 19000, 19800)).toMatch(/bám đỉnh ngay/)
    expect(immediateNote('trailing', 22176, 19800)).toBeNull()
    expect(immediateNote('stop_loss', null, 19800)).toBeNull()
    expect(immediateNote('stop_loss', 17820, null)).toBeNull()
  })
})

describe('mốc đặt kèm khi làm theo tín hiệu mua', () => {
  const guard = { stop_loss_pct: -10, trail_after_pct: 12, trailing_pct: 8, take_profit_pct: 25, max_hold_days: 90 }

  it('tính trên giá khớp thật của người dùng, làm tròn đồng', () => {
    expect(botAlertLevels(19800, guard)).toEqual({ stop_price_vnd: 17820, take_profit_price_vnd: 24750, trail_start_price_vnd: 22176, trail_pct: 8 })
    expect(botAlertLevels(46850, { ...guard, stop_loss_pct: -7 }).stop_price_vnd).toBe(43571)
  })

  it('ba dòng hiện trong hộp Đã làm theo', () => {
    expect(botAlertLines(19800, guard)).toEqual([
      { label: 'Dừng lỗ', value: '17.820 đ (-10%)' },
      { label: 'Chốt lời', value: '24.750 đ (+25%)' },
      { label: 'Bám đỉnh', value: 'từ 22.176 đ (+12%), rơi 8% từ đỉnh thì báo' },
    ])
  })
})
