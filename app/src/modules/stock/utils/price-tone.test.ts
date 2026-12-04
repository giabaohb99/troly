import { describe, expect, it } from 'vitest'
import { priceTone, signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'

const levels = { ref: 45600, ceiling: 48750, floor: 42450 }

describe('màu giá theo lệ chứng khoán Việt Nam', () => {
  it.each([
    [48750, 'ceiling'],
    [48800, 'ceiling'],
    [42450, 'floor'],
    [42000, 'floor'],
    [46800, 'up'],
    [45000, 'down'],
    [45600, 'ref'],
  ] as const)('giá %d là %s', (price, tone) => {
    expect(priceTone({ price, ...levels })).toBe(tone)
  })

  it('thiếu giá thì không tô', () => {
    expect(priceTone({ price: null, ...levels })).toBe('none')
    expect(priceTone({ price: 0, ...levels })).toBe('none')
  })

  it('thiếu trần sàn thì chỉ so với tham chiếu', () => {
    expect(priceTone({ price: 50000, ref: 45600, ceiling: null, floor: 0 })).toBe('up')
    expect(priceTone({ price: 40000, ref: 45600 })).toBe('down')
  })

  it('thiếu tham chiếu thì theo dấu phần trăm thay đổi', () => {
    expect(priceTone({ price: 46800, change_pct: 2.6 })).toBe('up')
    expect(priceTone({ price: 46800, change_pct: -1 })).toBe('down')
    expect(priceTone({ price: 46800, change_pct: 0 })).toBe('ref')
    expect(priceTone({ price: 46800 })).toBe('none')
  })

  it('mỗi loại có một màu riêng', () => {
    const colors = (['ceiling', 'floor', 'up', 'down', 'ref'] as const).map((tone) => TONE_TEXT[tone])
    expect(new Set(colors).size).toBe(5)
    expect(TONE_TEXT.ceiling).toBe('text-stock-ceiling')
    expect(TONE_TEXT.floor).toBe('text-stock-floor')
  })

  it('lời lỗ: dương xanh, âm đỏ, không thì không tô', () => {
    expect(signTone(1.5)).toBe('up')
    expect(signTone(-0.1)).toBe('down')
    expect(signTone(0)).toBe('none')
    expect(signTone(null)).toBe('none')
  })
})
