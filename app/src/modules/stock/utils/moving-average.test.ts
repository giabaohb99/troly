import { describe, expect, it } from 'vitest'
import { movingAverage, visibleRange } from '@/modules/stock/utils/moving-average'

describe('đường trung bình động', () => {
  it('chưa đủ số phiên thì null, đủ rồi thì là trung bình của các phiên gần nhất', () => {
    expect(movingAverage([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
  })

  it('chu kỳ 1 trả lại chính dãy số', () => {
    expect(movingAverage([10, 20, 30], 1)).toEqual([10, 20, 30])
  })

  it('dãy ngắn hơn chu kỳ thì toàn null', () => {
    expect(movingAverage([1, 2], 20)).toEqual([null, null])
    expect(movingAverage([], 20)).toEqual([])
  })

  it('chu kỳ sai thì toàn null', () => {
    expect(movingAverage([1, 2, 3], 0)).toEqual([null, null, null])
  })

  it('MA20 trên dãy tăng đều', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 1000 + i * 10)
    const ma = movingAverage(closes, 20)
    expect(ma[18]).toBeNull()
    // Trung bình của 1000..1190 là 1095.
    expect(ma[19]).toBeCloseTo(1095)
    expect(ma[59]).toBeCloseTo(1495)
    expect(ma).toHaveLength(60)
  })
})

describe('vùng nhìn của biểu đồ', () => {
  it('lấy các phiên cuối của khoảng đã chọn', () => {
    expect(visibleRange(250, '1m')).toEqual({ from: 228, to: 249 })
    expect(visibleRange(250, '6m')).toEqual({ from: 118, to: 249 })
    expect(visibleRange(250, '1y')).toEqual({ from: 0, to: 249 })
  })

  it('ít dữ liệu hơn khoảng thì lấy hết', () => {
    expect(visibleRange(40, '3m')).toEqual({ from: 0, to: 39 })
    expect(visibleRange(0, '1m')).toEqual({ from: 0, to: 0 })
  })
})
