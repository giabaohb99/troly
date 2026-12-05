import type { Benchmark, Bot, BotTotals, EquityPoint, Portfolio, TimeValue } from '@/modules/stock/types/stock'

// Phần logic thuần của thẻ Tổng quan: tổng của mọi bot giả lập, sắp bot, gộp lệnh đang giữ, đường biến thiên tài sản.

const num = (value: number | null | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// Phần của một bot đủ để tính tổng; bot chứng khoán và bot tiền ảo đều có.
export type TotalsBot = Pick<Bot, 'paused' | 'start' | 'cash' | 'equity' | 'closed' | 'wins' | 'losses' | 'holdings_value'> & { positions?: { value_usd?: number | null }[] | null }

// Giá trị cổ phiếu một bot đang giữ: máy chủ mới trả sẵn; máy chủ cũ thì cộng từ các lệnh, thiếu nữa thì tài sản trừ tiền mặt.
export function botHoldingsValue(bot: TotalsBot): number {
  if (isNum(bot.holdings_value)) return bot.holdings_value
  const positions = bot.positions ?? []
  if (positions.length && positions.every((position) => isNum(position.value_usd))) return positions.reduce((sum, position) => sum + num(position.value_usd), 0)
  return Math.max(0, num(bot.equity) - num(bot.cash))
}

// Tổng dự phòng khi máy chủ cũ chưa trả `totals`: cộng từ danh sách bot. Phần trăm lời lỗ tính trên tổng vốn ban đầu.
export function computeTotals(bots: TotalsBot[]): BotTotals {
  const start = bots.reduce((sum, bot) => sum + num(bot.start), 0)
  const equity = bots.reduce((sum, bot) => sum + num(bot.equity), 0)
  return {
    bots: bots.length,
    running: bots.filter((bot) => !bot.paused).length,
    start,
    equity,
    cash: bots.reduce((sum, bot) => sum + num(bot.cash), 0),
    holdings_value: bots.reduce((sum, bot) => sum + botHoldingsValue(bot), 0),
    pnl: equity - start,
    pnl_pct: start > 0 ? ((equity - start) / start) * 100 : 0,
    positions: bots.reduce((sum, bot) => sum + (bot.positions?.length ?? 0), 0),
    closed: bots.reduce((sum, bot) => sum + num(bot.closed), 0),
    wins: bots.reduce((sum, bot) => sum + num(bot.wins), 0),
    losses: bots.reduce((sum, bot) => sum + num(bot.losses), 0),
  }
}

// Dùng `totals` của máy chủ nếu có, thiếu thì tự tính.
export function resolveTotals(overview: { bots?: TotalsBot[] | null; totals?: BotTotals | null }): BotTotals {
  const totals = overview.totals
  return totals && isNum(totals.equity) && isNum(totals.start) ? totals : computeTotals(overview.bots ?? [])
}

// Bảng Các bot: phần trăm lời lỗ giảm dần; thiếu số thì xuống cuối; bằng nhau thì theo tên.
export function sortBotsByPnl<T extends { name: string; pnl_pct: number }>(bots: T[]): T[] {
  return [...bots].sort((a, b) => {
    const x = isNum(a.pnl_pct) ? a.pnl_pct : Number.NEGATIVE_INFINITY
    const y = isNum(b.pnl_pct) ? b.pnl_pct : Number.NEGATIVE_INFINITY
    return x === y ? a.name.localeCompare(b.name, 'vi') : y - x
  })
}

export interface MergedPosition {
  symbol: string
  shares: number
  cost: number
  // null khi có lệnh chưa có giá hiện tại.
  value: number | null
  pnl: number | null
  pnl_pct: number | null
  price: number | null
  holders: { bot_id: string; name: string; shares: number }[]
}

export interface MergedPositions {
  rows: MergedPosition[]
  cost: number
  value: number | null
  pnl: number | null
  pnl_pct: number | null
}

// Bảng Mọi mã các bot đang giữ: gộp lệnh của mọi bot theo mã, ghi bot nào giữ; kèm tổng vốn và tổng giá trị.
export function mergePositions(bots: Bot[]): MergedPositions {
  const map = new Map<string, MergedPosition>()
  for (const bot of bots) {
    for (const position of bot.positions ?? []) {
      const row = map.get(position.symbol) ?? { symbol: position.symbol, shares: 0, cost: 0, value: 0, pnl: null, pnl_pct: null, price: null, holders: [] }
      row.shares += num(position.shares)
      row.cost += num(position.cost_usd)
      row.value = row.value === null || !isNum(position.value_usd) ? null : row.value + position.value_usd
      if (isNum(position.price)) row.price = position.price
      row.holders.push({ bot_id: bot.id, name: bot.name, shares: num(position.shares) })
      map.set(position.symbol, row)
    }
  }
  const rows = [...map.values()].map((row) => {
    const pnl = row.value === null ? null : row.value - row.cost
    return { ...row, pnl, pnl_pct: pnl === null || row.cost <= 0 ? null : (pnl / row.cost) * 100 }
  })
  rows.sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost) || a.symbol.localeCompare(b.symbol))
  const cost = rows.reduce((sum, row) => sum + row.cost, 0)
  const value = rows.every((row) => row.value !== null) ? rows.reduce((sum, row) => sum + (row.value ?? 0), 0) : null
  const pnl = value === null ? null : value - cost
  return { rows, cost, value, pnl, pnl_pct: pnl === null || cost <= 0 ? null : (pnl / cost) * 100 }
}

const toSeconds = (value: TimeValue | null | undefined): number | null => {
  if (isNum(value)) return value < 100_000_000_000 ? value : value / 1000
  if (typeof value === 'string' && value) {
    const parsed = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Date.parse(value) / 1000
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export interface LinePoint {
  time: number
  value: number
}

// Chuỗi (ts, pct) của máy chủ thành điểm cho biểu đồ đường: thời gian là giây nguyên, tăng dần, không trùng
// (thư viện biểu đồ đòi vậy); điểm thiếu số thì bỏ; trùng giây thì giữ điểm sau. `offsetSec` để dời sang giờ Việt Nam.
export function seriesToPoints(series: Pick<EquityPoint, 'ts' | 'pct'>[] | null | undefined, offsetSec = 0): LinePoint[] {
  const bySecond = new Map<number, number>()
  for (const point of series ?? []) {
    const seconds = toSeconds(point.ts)
    if (seconds === null || !isNum(point.pct)) continue
    bySecond.set(Math.floor(seconds) + offsetSec, point.pct)
  }
  return [...bySecond.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time, value }))
}

export const BENCHMARK_ID = 'benchmark'

export interface ChartLine {
  id: string
  name: string
  // Phần trăm hiện tại, hiện trong chú giải.
  pct: number | null
  // Rỗng khi chưa đủ hai điểm: có trong chú giải nhưng không vẽ đường.
  points: LinePoint[]
  benchmark: boolean
}

// Các đường của biểu đồ Biến thiên tài sản: mỗi bot một đường theo series[].pct, thêm VN-Index nếu máy chủ có trả.
export function buildChartLines(bots: Pick<Bot, 'id' | 'name' | 'pnl_pct' | 'series'>[], benchmark: Benchmark | null | undefined, offsetSec = 0): ChartLine[] {
  const lines: ChartLine[] = bots.map((bot) => {
    const points = seriesToPoints(bot.series, offsetSec)
    return { id: bot.id, name: bot.name, pct: isNum(bot.pnl_pct) ? bot.pnl_pct : (points.at(-1)?.value ?? null), points: points.length >= 2 ? points : [], benchmark: false }
  })
  const reference = seriesToPoints(benchmark?.series, offsetSec)
  if (benchmark && reference.length >= 2) lines.push({ id: BENCHMARK_ID, name: benchmark.name || 'VN-Index', pct: reference.at(-1)?.value ?? null, points: reference, benchmark: true })
  return lines
}

// Ít nhất một bot có đủ hai điểm thì mới vẽ biểu đồ; không thì hiện câu giải thích.
export const hasChartData = (lines: ChartLine[]) => lines.some((line) => !line.benchmark && line.points.length >= 2)

// Lệnh mua chưa về tài khoản (T+2): còn trước giờ hàng về.
export function isAwaitingSettlement(sellableAt: TimeValue | null | undefined, nowMs: number): boolean {
  const seconds = toSeconds(sellableAt)
  return seconds !== null && seconds * 1000 > nowMs
}

// Sổ thật chưa ghi gì: chưa nạp, không tiền mặt, không giữ mã nào.
export function isPortfolioEmpty(portfolio: Portfolio | null | undefined): boolean {
  return !portfolio || (!portfolio.deposited_vnd && !portfolio.cash_vnd && (portfolio.holdings?.length ?? 0) === 0)
}
