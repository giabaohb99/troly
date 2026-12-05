import { describe, expect, it } from 'vitest'
import type { LiveItem } from '@/modules/stock/types/crypto'
import {
  coinChartUrl,
  cryptoGuardLines,
  feedState,
  feedStatusText,
  filterLive,
  formatClock,
  formatHeldFor,
  formatHoldMinutes,
  formatSignedUsd,
  formatUsd,
  LIVE_ALL,
  LIVE_KEEP,
  liveBotFilter,
  liveKey,
  mergeLive,
} from '@/modules/stock/utils/crypto'

describe('định dạng USD theo lối Việt Nam', () => {
  it('hai số lẻ, dấu phẩy thập phân, dấu chấm ngăn nghìn, kèm chữ USD', () => {
    expect(formatUsd(387.36)).toBe('387,36 USD')
    expect(formatUsd(400)).toBe('400,00 USD')
    expect(formatUsd(12345.678)).toBe('12.345,68 USD')
    expect(formatUsd(0)).toBe('0,00 USD')
    expect(formatUsd(-12.64)).toBe('-12,64 USD')
  })

  it('lời lỗ có dấu cộng trừ; số rất nhỏ làm tròn về 0 thì không mang dấu', () => {
    expect(formatSignedUsd(1.2)).toBe('+1,20 USD')
    expect(formatSignedUsd(-12.64)).toBe('-12,64 USD')
    expect(formatSignedUsd(0)).toBe('0,00 USD')
    expect(formatSignedUsd(-0.004)).toBe('0,00 USD')
    expect(formatSignedUsd(0.004)).toBe('0,00 USD')
  })

  it('thiếu số thì hiện dấu trống', () => {
    expect(formatUsd(null)).toBe('--')
    expect(formatUsd(undefined)).toBe('--')
    expect(formatSignedUsd(Number.NaN)).toBe('--')
  })
})

describe('câu trạng thái đang chạy hay mất kết nối', () => {
  const now = Date.parse('2026-12-05T02:30:20Z')

  it('đang chạy trực tiếp khi bên tiền ảo chạy và dữ liệu vừa tải dưới 15 giây', () => {
    expect(feedState({ running: true, updatedAtMs: now - 4_000, nowMs: now })).toBe('live')
    expect(feedState({ running: true, updatedAtMs: now - 14_999, nowMs: now })).toBe('live')
    expect(feedStatusText('live', now)).toBe('Đang chạy trực tiếp')
  })

  it('bên tiền ảo tắt thì nói rõ là đang tắt', () => {
    expect(feedState({ running: false, updatedAtMs: now - 4_000, nowMs: now })).toBe('stopped')
    expect(feedStatusText('stopped', now)).toBe('Bên tiền ảo đang tắt')
  })

  it('quá 15 giây chưa tải lại được thì là mất kết nối, kèm giờ cập nhật cuối', () => {
    expect(feedState({ running: true, updatedAtMs: now - 15_000, nowMs: now })).toBe('stale')
    expect(feedState({ running: false, updatedAtMs: now - 60_000, nowMs: now })).toBe('stale')
    expect(feedStatusText('stale', Date.parse('2026-12-05T02:29:58Z'))).toBe('Mất kết nối, cập nhật cuối lúc 09:29:58')
  })

  it('chưa tải được lần nào', () => {
    expect(feedState({ running: true, updatedAtMs: 0, nowMs: now })).toBe('stale')
    expect(feedState({ running: true, updatedAtMs: null, nowMs: now })).toBe('stale')
    expect(feedStatusText('stale', 0)).toBe('Mất kết nối, chưa tải được số liệu')
  })

  it('giờ phút giây theo giờ Việt Nam, nhận giây epoch, mili giây và ISO', () => {
    expect(formatClock(1796367792.5)).toBe('14:03:12')
    expect(formatClock(1796367792500)).toBe('14:03:12')
    expect(formatClock('2026-12-04T17:00:05Z')).toBe('00:00:05')
    expect(formatClock(null)).toBe('--')
  })
})

function live(ts: number, message: string, extra: Partial<LiveItem> = {}): LiveItem {
  return { ts, bot: 'Sóng mới', agent: 'Phân tích', symbol: 'ABC', message, kind: 'info', ...extra }
}

describe('gộp dòng trực tiếp', () => {
  it('lần đầu: lấy hết, mới nhất trên cùng', () => {
    const merged = mergeLive([], [live(103, 'c'), live(102, 'b'), live(101, 'a')])
    expect(merged.items.map((item) => item.message)).toEqual(['c', 'b', 'a'])
    expect(merged.added).toHaveLength(3)
  })

  it('tải lại: dòng đã có không lặp, dòng mới chèn lên đầu và được báo trong added', () => {
    const first = mergeLive([], [live(102, 'b'), live(101, 'a')])
    const second = mergeLive(first.items, [live(104, 'd'), live(103, 'c'), live(102, 'b'), live(101, 'a')])
    expect(second.items.map((item) => item.message)).toEqual(['d', 'c', 'b', 'a'])
    expect(second.added).toEqual([liveKey(live(104, 'd')), liveKey(live(103, 'c'))])
  })

  it('không có gì mới thì trả lại đúng mảng cũ (không vẽ lại)', () => {
    const first = mergeLive([], [live(102, 'b'), live(101, 'a')])
    const again = mergeLive(first.items, [live(102, 'b'), live(101, 'a')])
    expect(again.items).toBe(first.items)
    expect(again.added).toEqual([])
    expect(mergeLive(first.items, null).items).toBe(first.items)
  })

  it('giữ dòng cũ đã trôi khỏi 80 dòng của máy chủ, nhưng tối đa 200 dòng', () => {
    const old = Array.from({ length: 150 }, (_, i) => live(1000 + i, `cũ ${i}`)).reverse()
    const fresh = Array.from({ length: 80 }, (_, i) => live(2000 + i, `mới ${i}`)).reverse()
    const merged = mergeLive(old, fresh)
    expect(merged.items).toHaveLength(200)
    expect(merged.items[0].message).toBe('mới 79')
    expect(merged.items.at(-1)?.message).toBe('cũ 30')
    expect(mergeLive(old, fresh, 10).items).toHaveLength(10)
  })

  it('khóa gộp gồm ts, bot, agent, symbol, message: khác một trong số đó là dòng khác', () => {
    const base = live(101, 'a')
    const merged = mergeLive([base], [live(101, 'a', { bot: 'Xu hướng' }), live(101, 'a', { agent: 'Kiểm định' }), live(101, 'a', { symbol: 'XYZ' }), live(101, 'khác'), live(101, 'a')])
    expect(merged.items).toHaveLength(5)
    expect(merged.added).toHaveLength(4)
  })

  it('cùng một giây thì giữ thứ tự máy chủ trả', () => {
    const merged = mergeLive([], [live(101, 'sau', { agent: 'Khớp lệnh giả' }), live(101, 'trước')])
    expect(merged.items.map((item) => item.message)).toEqual(['sau', 'trước'])
  })
})

describe('lọc dòng trực tiếp', () => {
  const items = [
    live(105, 'mua ABC 25 USD', { agent: 'Khớp lệnh giả', kind: 'keep' }),
    live(104, 'đạt bộ lọc', { kind: 'pass' }),
    live(103, 'thanh khoản thấp', { kind: 'skip', bot: 'Xu hướng' }),
    live(102, 'BTC 1 giờ +0,4%', { bot: '', agent: 'Thị trường', symbol: '' }),
    live(101, 'bán XYZ, lãi 3,10 USD', { agent: 'Canh lỗ', kind: 'keep', bot: 'Xu hướng' }),
  ]

  it('tất cả', () => {
    expect(filterLive(items, LIVE_ALL)).toHaveLength(5)
  })

  it('mua bán và việc quan trọng: chỉ dòng kind keep', () => {
    expect(filterLive(items, LIVE_KEEP).map((item) => item.ts)).toEqual([105, 101])
  })

  it('theo từng bot; việc chung (bot rỗng) không thuộc bot nào', () => {
    expect(filterLive(items, liveBotFilter('Xu hướng')).map((item) => item.ts)).toEqual([103, 101])
    expect(filterLive(items, liveBotFilter('Sóng mới')).map((item) => item.ts)).toEqual([105, 104])
    expect(filterLive(items, liveBotFilter('Không có'))).toEqual([])
  })
})

describe('hạn giữ và thời gian đã giữ', () => {
  it('đổi phút sang chữ: phút hoặc giờ', () => {
    expect(formatHoldMinutes(45)).toBe('45 phút')
    expect(formatHoldMinutes(60)).toBe('1 giờ')
    expect(formatHoldMinutes(90)).toBe('1 giờ 30 phút')
    expect(formatHoldMinutes(240)).toBe('4 giờ')
    expect(formatHoldMinutes(1440)).toBe('24 giờ')
    expect(formatHoldMinutes(0.4)).toBe('1 phút')
  })

  it('thiếu hoặc không dương thì hiện dấu trống', () => {
    expect(formatHoldMinutes(null)).toBe('--')
    expect(formatHoldMinutes(0)).toBe('--')
    expect(formatHoldMinutes(-5)).toBe('--')
  })

  it('đã giữ bao lâu tính từ lúc mua', () => {
    const now = 1796367792_000
    expect(formatHeldFor(1796367792 - 20, now)).toBe('dưới 1 phút')
    expect(formatHeldFor(1796367792 - 12 * 60, now)).toBe('12 phút')
    expect(formatHeldFor(1796367792 - 135 * 60, now)).toBe('2 giờ 15 phút')
    expect(formatHeldFor(1796367792 - 3 * 86400, now)).toBe('3 ngày')
    expect(formatHeldFor(null, now)).toBe('--')
  })

  it('các mốc bán của bot tiền ảo', () => {
    expect(cryptoGuardLines({ stop_loss_pct: -20, trail_after_pct: 30, trailing_pct: 15, take_profit_pct: 100, max_hold_minutes: 90 })).toEqual([
      'Cắt lỗ -20%',
      'Lãi từng đạt +30% thì bám đỉnh, rơi 15% từ đỉnh là bán',
      'Lãi +100% thì chốt nửa',
      'Giữ tối đa 1 giờ 30 phút',
    ])
    expect(cryptoGuardLines({ stop_loss_pct: -20, trail_after_pct: null, trailing_pct: null, take_profit_pct: null, max_hold_minutes: null })).toEqual(['Cắt lỗ -20%'])
    expect(cryptoGuardLines(null)).toEqual([])
  })
})

describe('liên kết biểu đồ ngoài của coin', () => {
  it('theo địa chỉ token Solana', () => {
    expect(coinChartUrl('So11111111111111111111111111111111111111112')).toBe('https://dexscreener.com/solana/So11111111111111111111111111111111111111112')
  })

  it('địa chỉ lạ thì không tạo liên kết', () => {
    expect(coinChartUrl('')).toBeNull()
    expect(coinChartUrl(null)).toBeNull()
    expect(coinChartUrl('abc')).toBeNull()
    expect(coinChartUrl('So111111111111111111111111111111111111111/../x')).toBeNull()
    expect(coinChartUrl('0OIl111111111111111111111111111111111111111')).toBeNull()
  })
})
