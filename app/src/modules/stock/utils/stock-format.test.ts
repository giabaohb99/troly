import { describe, expect, it } from 'vitest'
import {
  EMPTY,
  formatBillion,
  formatChangePct,
  formatDate,
  formatDateTime,
  formatDong,
  formatPct,
  formatPrice,
  formatRatio,
  formatScore,
  formatShares,
  formatSignedDong,
  formatVolume,
  toIso,
} from '@/modules/stock/utils/stock-format'

describe('định dạng số chứng khoán theo lối Việt Nam', () => {
  it('giá và tiền: dấu chấm ngăn nghìn, tiền có chữ đ', () => {
    expect(formatPrice(46800)).toBe('46.800')
    expect(formatPrice(157015.17)).toBe('157.015')
    expect(formatDong(4687020)).toBe('4.687.020 đ')
    expect(formatDong(0)).toBe('0 đ')
  })

  it('lời lỗ có dấu cộng trừ', () => {
    expect(formatSignedDong(64521)).toBe('+64.521 đ')
    expect(formatSignedDong(-47190.45)).toBe('-47.190 đ')
    expect(formatSignedDong(0)).toBe('0 đ')
    // Số âm rất nhỏ làm tròn về 0 thì không mang dấu.
    expect(formatSignedDong(-0.2)).toBe('0 đ')
  })

  it('phần trăm thay đổi có dấu cộng trừ, dấu phẩy thập phân', () => {
    expect(formatChangePct(2.6315789)).toBe('+2,63%')
    expect(formatChangePct(-0.4719)).toBe('-0,47%')
    expect(formatChangePct(0)).toBe('0,00%')
    expect(formatChangePct(-0.001)).toBe('0,00%')
    expect(formatChangePct(1234.5, 1)).toBe('+1.234,5%')
  })

  it('tỉ lệ, hệ số, điểm', () => {
    expect(formatPct(26.02)).toBe('26,02%')
    expect(formatPct(-20.1)).toBe('-20,1%')
    expect(formatRatio(8.32)).toBe('8,32')
    expect(formatRatio(122.333)).toBe('122,33')
    expect(formatScore(0.574)).toBe('0,57')
    expect(formatScore(0.5)).toBe('0,50')
    expect(formatShares(1000)).toBe('1.000')
  })

  it('khối lượng gọn', () => {
    expect(formatVolume(17678400)).toBe('17,68 tr')
    expect(formatVolume(644800)).toBe('644,8k')
    expect(formatVolume(950)).toBe('950')
    expect(formatVolume(1_250_000_000)).toBe('1,25 tỷ')
  })

  it('số theo tỷ đồng', () => {
    expect(formatBillion(85989)).toBe('85.989 tỷ')
    expect(formatBillion(22.76087, true)).toBe('+22,8 tỷ')
    expect(formatBillion(-5.11, true)).toBe('-5,1 tỷ')
    expect(formatBillion(0, true)).toBe('0 tỷ')
  })

  it('thiếu số liệu thì hiện dấu trống, không hiện NaN', () => {
    for (const format of [formatPrice, formatDong, formatSignedDong, formatChangePct, formatPct, formatRatio, formatScore, formatShares, formatVolume, formatBillion]) {
      expect(format(null)).toBe(EMPTY)
      expect(format(undefined)).toBe(EMPTY)
      expect(format(Number.NaN)).toBe(EMPTY)
    }
  })
})

describe('thời điểm', () => {
  it('nhận giây epoch của dịch vụ bot và chuỗi ISO của trợ lý', () => {
    expect(toIso(1796367792.5)).toBe('2026-12-04T07:03:12.500Z')
    expect(toIso('1796367792')).toBe('2026-12-04T07:03:12.000Z')
    expect(toIso('2026-12-04T14:03:12+07:00')).toBe('2026-12-04T07:03:12.000Z')
    expect(toIso(null)).toBeNull()
    expect(toIso('khong phai ngay')).toBeNull()
  })

  it('hiện theo giờ Việt Nam', () => {
    expect(formatDateTime(1796367792)).toBe('14:03 04/12')
    expect(formatDateTime('2026-12-04T07:03:12Z')).toBe('14:03 04/12')
    expect(formatDate('2026-10-29')).toBe('29/10/2026')
    expect(formatDate(1796709600)).toBe('08/12/2026')
    expect(formatDate(null)).toBe(EMPTY)
  })
})
