import { describe, expect, it } from 'vitest'
import type { Bot, BotPosition, BotTotals } from '@/modules/stock/types/stock'
import {
  BENCHMARK_ID,
  botHoldingsValue,
  buildChartLines,
  computeTotals,
  hasChartData,
  isAwaitingSettlement,
  isPortfolioEmpty,
  mergePositions,
  resolveTotals,
  seriesToPoints,
  sortBotsByPnl,
} from '@/modules/stock/utils/overview'

function position(symbol: string, shares: number, avg: number, price: number | null): BotPosition {
  const cost = shares * avg
  const value = price === null ? null : shares * price
  return { symbol, shares, avg_price: avg, price, cost_usd: cost, value_usd: value, pnl_usd: value === null ? null : value - cost, pnl_pct: value === null ? null : ((value - cost) / cost) * 100, opened_at: 1796367725, sellable_at: 1796709600 }
}

function bot(id: string, extra: Partial<Bot> = {}): Bot {
  return {
    id,
    name: id,
    description: '',
    paused: false,
    uses_claude: false,
    start: 10_000_000,
    cash: 10_000_000,
    equity: 10_000_000,
    pnl: 0,
    pnl_pct: 0,
    closed: 0,
    wins: 0,
    losses: 0,
    started_at: 1796353639,
    guard: null,
    positions: [],
    ...extra,
  }
}

const theoDa = bot('theo-da', { name: 'Theo đà', cash: 6_000_000, equity: 10_100_000, pnl: 100_000, pnl_pct: 1, closed: 3, wins: 2, losses: 1, positions: [position('FRT', 25, 160_000, 164_000)] })
const batDay = bot('bat-day', { name: 'Bắt đáy', cash: 4_000_000, equity: 9_900_000, pnl: -100_000, pnl_pct: -1, positions: [position('BID', 100, 30_000, 29_500), position('FRT', 20, 150_000, 147_500)] })
const moi = bot('moi', { name: 'Bot mới', paused: true })

describe('tổng của mọi bot giả lập (dự phòng khi máy chủ cũ chưa trả totals)', () => {
  it('cộng từ danh sách bot, phần trăm lời lỗ tính trên tổng vốn ban đầu', () => {
    expect(computeTotals([theoDa, batDay, moi])).toEqual<BotTotals>({
      bots: 3,
      running: 2,
      start: 30_000_000,
      equity: 30_000_000,
      cash: 20_000_000,
      holdings_value: 4_100_000 + 2_950_000 + 2_950_000,
      pnl: 0,
      pnl_pct: 0,
      positions: 3,
      closed: 3,
      wins: 2,
      losses: 1,
    })
    expect(computeTotals([theoDa]).pnl_pct).toBeCloseTo(1)
    expect(computeTotals([theoDa]).pnl).toBe(100_000)
  })

  it('không có bot nào thì toàn số 0, không chia cho 0', () => {
    expect(computeTotals([])).toMatchObject({ bots: 0, running: 0, start: 0, equity: 0, pnl: 0, pnl_pct: 0, positions: 0 })
  })

  it('giá trị cổ phiếu của bot: ưu tiên số máy chủ trả, rồi cộng từ lệnh, rồi tài sản trừ tiền mặt', () => {
    expect(botHoldingsValue({ ...theoDa, holdings_value: 4_123_456 })).toBe(4_123_456)
    expect(botHoldingsValue(theoDa)).toBe(4_100_000)
    expect(botHoldingsValue({ ...theoDa, positions: [position('FRT', 25, 160_000, null)] })).toBe(4_100_000)
  })

  it('máy chủ có trả totals thì dùng luôn, thiếu thì tự tính', () => {
    const totals = { ...computeTotals([theoDa]), equity: 99 }
    expect(resolveTotals({ bots: [theoDa], totals })).toBe(totals)
    expect(resolveTotals({ bots: [theoDa], totals: null }).equity).toBe(10_100_000)
    expect(resolveTotals({ bots: [theoDa] }).bots).toBe(1)
  })
})

describe('bảng Các bot', () => {
  it('xếp theo phần trăm lời lỗ giảm dần, bằng nhau thì theo tên, không đổi mảng gốc', () => {
    const list = [batDay, moi, theoDa, bot('a-bot', { name: 'A bot' })]
    expect(sortBotsByPnl(list).map((b) => b.id)).toEqual(['theo-da', 'a-bot', 'moi', 'bat-day'])
    expect(list.map((b) => b.id)).toEqual(['bat-day', 'moi', 'theo-da', 'a-bot'])
  })

  it('bot thiếu số liệu xuống cuối', () => {
    const broken = bot('hong', { pnl_pct: Number.NaN })
    expect(sortBotsByPnl([broken, batDay, theoDa]).map((b) => b.id)).toEqual(['theo-da', 'bat-day', 'hong'])
  })
})

describe('bảng Mọi mã các bot đang giữ', () => {
  it('gộp lệnh của mọi bot theo mã, ghi bot nào giữ, xếp theo giá trị giảm dần', () => {
    const merged = mergePositions([theoDa, batDay, moi])
    expect(merged.rows.map((row) => row.symbol)).toEqual(['FRT', 'BID'])
    expect(merged.rows[0]).toMatchObject({
      symbol: 'FRT',
      shares: 45,
      cost: 25 * 160_000 + 20 * 150_000,
      value: 25 * 164_000 + 20 * 147_500,
      pnl: 50_000,
      holders: [
        { bot_id: 'theo-da', name: 'Theo đà', shares: 25 },
        { bot_id: 'bat-day', name: 'Bắt đáy', shares: 20 },
      ],
    })
    expect(merged.rows[0].pnl_pct).toBeCloseTo((50_000 / 7_000_000) * 100)
    expect(merged.rows[1]).toMatchObject({ symbol: 'BID', shares: 100, cost: 3_000_000, value: 2_950_000, pnl: -50_000 })
  })

  it('dòng tổng vốn và tổng giá trị', () => {
    const merged = mergePositions([theoDa, batDay])
    expect(merged.cost).toBe(10_000_000)
    expect(merged.value).toBe(10_000_000)
    expect(merged.pnl).toBe(0)
    expect(merged.pnl_pct).toBe(0)
  })

  it('lệnh chưa có giá thì giá trị và lời lỗ của mã đó, và của dòng tổng, là null', () => {
    const merged = mergePositions([{ ...theoDa, positions: [position('FRT', 25, 160_000, null)] }, batDay])
    const frt = merged.rows.find((row) => row.symbol === 'FRT')
    expect(frt).toMatchObject({ value: null, pnl: null, pnl_pct: null, cost: 7_000_000 })
    expect(merged.value).toBeNull()
    expect(merged.cost).toBe(10_000_000)
  })

  it('không bot nào giữ gì thì rỗng', () => {
    expect(mergePositions([moi])).toEqual({ rows: [], cost: 0, value: 0, pnl: 0, pnl_pct: null })
  })
})

describe('chuyển series sang dữ liệu biểu đồ', () => {
  it('thời gian thành giây nguyên, tăng dần; điểm thiếu số thì bỏ', () => {
    expect(
      seriesToPoints([
        { ts: 1796353714.4, pct: 0.5 },
        { ts: 1796353639.6, pct: 0 },
        { ts: 1796353800.1, pct: null },
        { ts: 'khong phai gio', pct: 1 },
      ]),
    ).toEqual([
      { time: 1796353639, value: 0 },
      { time: 1796353714, value: 0.5 },
    ])
  })

  it('hai điểm trùng giây thì giữ điểm sau (thư viện biểu đồ không nhận thời gian trùng)', () => {
    expect(seriesToPoints([{ ts: 100.1, pct: 1 }, { ts: 100.9, pct: 2 }, { ts: 101, pct: 3 }])).toEqual([
      { time: 100, value: 2 },
      { time: 101, value: 3 },
    ])
  })

  it('nhận cả chuỗi ISO và mili giây; dời sang giờ Việt Nam khi cần', () => {
    expect(seriesToPoints([{ ts: '2026-12-04T07:03:12Z', pct: 1 }])).toEqual([{ time: 1796367792, value: 1 }])
    expect(seriesToPoints([{ ts: 1796367792000, pct: 1 }])).toEqual([{ time: 1796367792, value: 1 }])
    expect(seriesToPoints([{ ts: 1796367792, pct: 1 }], 7 * 3600)).toEqual([{ time: 1796367792 + 25200, value: 1 }])
    expect(seriesToPoints(null)).toEqual([])
    expect(seriesToPoints(undefined)).toEqual([])
  })

  const series = (points: [number, number][]) => points.map(([ts, pct]) => ({ ts, equity: 10_000_000, pct }))

  it('mỗi bot một đường, thêm VN-Index ở cuối; chú giải lấy phần trăm hiện tại của bot', () => {
    const lines = buildChartLines(
      [
        { ...theoDa, series: series([[100, 0], [200, 0.4], [300, 1]]) },
        { ...batDay, series: series([[100, 0], [300, -1]]) },
      ],
      { name: 'VN-Index', series: [{ ts: 100, pct: 0 }, { ts: 300, pct: 0.2 }] },
    )
    expect(lines.map((line) => [line.id, line.name, line.pct, line.points.length, line.benchmark])).toEqual([
      ['theo-da', 'Theo đà', 1, 3, false],
      ['bat-day', 'Bắt đáy', -1, 2, false],
      [BENCHMARK_ID, 'VN-Index', 0.2, 2, true],
    ])
    expect(hasChartData(lines)).toBe(true)
  })

  it('bot chỉ có một điểm: vẫn có trong chú giải nhưng không có đường', () => {
    const lines = buildChartLines([{ ...moi, series: series([[100, 0]]) }, { ...theoDa, series: series([[100, 0], [200, 1]]) }], null)
    expect(lines[0]).toMatchObject({ id: 'moi', pct: 0, points: [] })
    expect(lines[1].points).toHaveLength(2)
    expect(lines).toHaveLength(2)
  })

  it('máy chủ cũ không trả series hay benchmark: không có đường nào, hiện câu giải thích thay biểu đồ', () => {
    const lines = buildChartLines([theoDa, batDay], undefined)
    expect(lines.map((line) => line.points.length)).toEqual([0, 0])
    expect(hasChartData(lines)).toBe(false)
    // Chỉ có VN-Index mà không bot nào đủ điểm thì cũng chưa vẽ.
    expect(hasChartData(buildChartLines([moi], { name: 'VN-Index', series: [{ ts: 1, pct: 0 }, { ts: 2, pct: 1 }] }))).toBe(false)
  })

  it('benchmark chưa đủ hai điểm thì bỏ đường VN-Index', () => {
    expect(buildChartLines([theoDa], { name: 'VN-Index', series: [{ ts: 1, pct: 0 }] }).some((line) => line.benchmark)).toBe(false)
  })
})

describe('các dòng phụ của thẻ Tổng quan', () => {
  it('lệnh chưa về tài khoản khi còn trước giờ hàng về', () => {
    expect(isAwaitingSettlement(1796709600, 1796700000 * 1000)).toBe(true)
    expect(isAwaitingSettlement(1796709600, 1796709601 * 1000)).toBe(false)
    expect(isAwaitingSettlement('2026-12-08T06:00:00Z', Date.parse('2026-12-07T00:00:00Z'))).toBe(true)
    expect(isAwaitingSettlement(null, 0)).toBe(false)
  })

  it('sổ thật chưa ghi gì', () => {
    const empty = { deposited_vnd: 0, cash_vnd: 0, holdings: [], holdings_value_vnd: 0, total_value_vnd: 0, pnl_vnd: 0, pnl_pct: null, realized_pnl_vnd: 0, prices_ok: true }
    expect(isPortfolioEmpty(empty)).toBe(true)
    expect(isPortfolioEmpty(null)).toBe(true)
    expect(isPortfolioEmpty({ ...empty, deposited_vnd: 50_000_000, cash_vnd: 50_000_000 })).toBe(false)
  })
})
