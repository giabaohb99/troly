import { describe, expect, it } from 'vitest'
import type { Signal } from '@/modules/stock/types/stock'
import { askPath, signalQuestion, symbolQuestion } from '@/modules/stock/utils/ask'
import { estimateFee, fromLocalInput, parsePrice, parseShares, parseSymbol, priceToInput, readTradeForm, toLocalInput, type TradeFormValues } from '@/modules/stock/utils/trade-form'

const form = (extra: Partial<TradeFormValues> = {}): TradeFormValues => ({ symbol: 'FPT', side: 'buy', sharesText: '100', priceText: '46.800', feeText: '', tradedAt: '', note: '', ...extra })

describe('hộp ghi lệnh: đọc số người dùng gõ', () => {
  it('số cổ phiếu nguyên dương, nhận dấu ngăn nghìn', () => {
    expect(parseShares('100')).toBe(100)
    expect(parseShares('1.000')).toBe(1000)
    expect(parseShares(' 2,500 ')).toBe(2500)
    expect(parseShares('0')).toBeNull()
    expect(parseShares('-5')).toBeNull()
    expect(parseShares('12a')).toBeNull()
    expect(parseShares('')).toBeNull()
  })

  it('mã cổ phiếu viết hoa', () => {
    expect(parseSymbol(' fpt ')).toBe('FPT')
    expect(parseSymbol('F')).toBeNull()
    expect(parseSymbol('FPT/1')).toBeNull()
  })

  it('phí ước tính: mua 0,15%, bán 0,25%, làm tròn đồng', () => {
    expect(estimateFee('buy', 100, 46800)).toBe(7020)
    expect(estimateFee('sell', 100, 46800)).toBe(11700)
    expect(estimateFee('buy', 19, 157216)).toBe(4481)
  })

  it('bỏ trống phí thì không gửi fee_vnd để máy chủ tự tính', () => {
    expect(readTradeForm(form())).toEqual({ ok: true, input: { symbol: 'FPT', side: 'buy', shares: 100, price_vnd: 46800 } })
  })

  it('gửi đủ phí, thời điểm, ghi chú khi có nhập', () => {
    expect(readTradeForm(form({ side: 'sell', sharesText: '1.000', priceText: '46,8k', feeText: '0', tradedAt: '2026-12-04T14:30', note: ' chốt một nửa ' }))).toEqual({
      ok: true,
      input: { symbol: 'FPT', side: 'sell', shares: 1000, price_vnd: 46800, fee_vnd: 0, traded_at: '2026-12-04T14:30:00+07:00', note: 'chốt một nửa' },
    })
    expect(readTradeForm(form({ feeText: '7.020' }))).toMatchObject({ ok: true, input: { fee_vnd: 7020 } })
  })

  it('giá gõ theo nghìn đồng thì ghi đúng số đồng', () => {
    expect(readTradeForm(form({ priceText: '46.8' }))).toMatchObject({ ok: true, input: { price_vnd: 46800 } })
    expect(readTradeForm(form({ priceText: '46,85' }))).toMatchObject({ ok: true, input: { price_vnd: 46850 } })
  })

  it('báo lỗi tiếng Việt khi nhập sai', () => {
    expect(readTradeForm(form({ symbol: '' }))).toEqual({ ok: false, error: 'Mã cổ phiếu chưa đúng, ví dụ FPT.' })
    expect(readTradeForm(form({ sharesText: '1,5a' }))).toEqual({ ok: false, error: 'Số cổ phiếu phải là số nguyên lớn hơn 0.' })
    expect(readTradeForm(form({ priceText: 'abc' }))).toEqual({ ok: false, error: 'Giá khớp chưa đúng, ví dụ 46.8 hoặc 46800.' })
    expect(readTradeForm(form({ feeText: 'x' }))).toMatchObject({ ok: false })
  })

  it('ô ngày giờ theo giờ Việt Nam', () => {
    expect(toLocalInput(new Date('2026-12-04T07:30:00Z'))).toBe('2026-12-04T14:30')
    expect(fromLocalInput('2026-12-04T14:30')).toBe('2026-12-04T14:30:00+07:00')
  })
})

describe('ô giá cổ phiếu: gõ theo nghìn đồng hoặc đủ số', () => {
  it.each([
    ['20', 20_000],
    ['46.8', 46_800],
    ['46,8', 46_800],
    ['46,85', 46_850],
    ['46.85', 46_850],
    ['156.9', 156_900],
    ['20.1', 20_100],
    ['100', 100_000],
    ['9.5', 9_500],
    ['0,95', 950],
    [' 46.8 ', 46_800],
  ])('"%s" là nghìn đồng, ra %d đ', (text, price) => {
    expect(parsePrice(text)).toBe(price)
  })

  it.each([
    ['46800', 46_800],
    ['46.800', 46_800],
    ['46,800', 46_800],
    ['156.981', 156_981],
    ['1000', 1_000],
    ['9500', 9_500],
    ['236.000', 236_000],
    ['46,8k', 46_800],
    ['46.800 đ', 46_800],
    ['46.8 đ', 46_800],
    ['1.234.500', 1_234_500],
  ])('"%s" đọc như tiền thường, ra %d đ', (text, price) => {
    expect(parsePrice(text)).toBe(price)
  })

  it('không đọc được thì null', () => {
    for (const text of ['', 'abc', '0', '0.0', '-5', '46.8.5', '1.5000', '46.8500']) expect(parsePrice(text)).toBeNull()
  })

  it('giá điền sẵn đọc lại ra đúng giá, kể cả giá dưới 1.000 đ', () => {
    expect(priceToInput(46_800)).toBe('46.800')
    expect(priceToInput(157_015.17)).toBe('157.015')
    expect(priceToInput(950)).toBe('0,95')
    for (const price of [950, 1_000, 2_480, 9_500, 46_800, 100_000, 157_000, 236_000]) expect(parsePrice(priceToInput(price))).toBe(price)
  })
})

describe('câu hỏi điền sẵn cho trợ lý', () => {
  const signal = { bot_name: 'Theo đà', side: 'buy', symbol: 'FPT', price_vnd: 46800 } as Signal

  it('mở màn chat với câu hỏi trong ô nhập', () => {
    expect(askPath('Phân tích mã FPT')).toBe('/?hoi=Ph%C3%A2n%20t%C3%ADch%20m%C3%A3%20FPT')
  })

  it('câu hỏi nêu việc bot giả lập đã làm, không mang lời khuyên', () => {
    expect(symbolQuestion('FPT')).toBe('Phân tích mã FPT: cơ bản, kỹ thuật, tin tức và rủi ro.')
    expect(signalQuestion(signal)).toBe('Bot giả lập Theo đà vừa mua FPT giá 46.800 đ. Phân tích mã FPT: cơ bản, kỹ thuật, tin tức và rủi ro.')
    expect(signalQuestion({ ...signal, side: 'sell', price_vnd: null })).toBe('Bot giả lập Theo đà vừa bán FPT. Phân tích mã FPT: cơ bản, kỹ thuật, tin tức và rủi ro.')
  })
})
