import type { BotTotals, EquityPoint, StockCard, TimeValue } from '@/modules/stock/types/stock'

// Màn Tiền ảo: các bot tiền ảo giả lập (tiền giả lập, USD) của dịch vụ bot, máy chủ Trợ lý chuyển tiếp nguyên khối.
// Chỉ để xem; trợ lý không mua bán tiền ảo và không có sổ thật cho tiền ảo.

// Các mốc bán của bot tiền ảo: phần trăm so với giá mua, hạn giữ tính bằng phút.
export interface CryptoGuard {
  stop_loss_pct: number | null
  trail_after_pct: number | null
  trailing_pct: number | null
  take_profit_pct: number | null
  max_hold_minutes: number | null
}

export interface CryptoPosition {
  quantity?: number | null
  symbol: string
  // Địa chỉ token trên Solana, dùng để mở trang biểu đồ ngoài.
  mint: string | null
  opened_at: TimeValue | null
  cost_usd: number
  // Bán ngay thì thu về khoảng này.
  value_usd: number | null
  pnl_usd: number | null
  pnl_pct: number | null
  took_profit: boolean
}

export interface CryptoBot {
  exit_only?: boolean
  id: string
  name: string
  description: string
  paused: boolean
  uses_claude: boolean
  start: number
  cash: number
  equity: number
  pnl: number
  pnl_pct: number
  holdings_value: number | null
  closed: number
  wins: number
  losses: number
  // Lãi lỗ kỳ vọng mỗi lệnh (USD); chưa đủ lệnh thì null.
  expectancy: number | null
  // Số lệnh mất trắng.
  rugs: number | null
  max_drawdown_pct: number | null
  started_at: TimeValue | null
  claude_calls_today: number | null
  claude_max_per_day: number | null
  guard: CryptoGuard | null
  series: EquityPoint[] | null
  positions: CryptoPosition[]
}

export type LiveKind = 'info' | 'pass' | 'skip' | 'keep'

// Một việc các agent vừa làm. bot rỗng là việc chung của cả hệ thống.
export interface LiveItem {
  ts: TimeValue
  bot: string
  agent: string
  symbol: string
  message: string
  kind: LiveKind | string
}

export interface CryptoTrade {
  quantity?: number | null
  price?: number | null
  fee?: number | null
  friction?: number | null
  id: number
  ts: TimeValue
  bot: string
  symbol: string
  side: 'buy' | 'sell'
  amount: number | null
  // Chỉ lệnh bán mới có lời lỗ.
  pnl: number | null
  reason: string | null
}

export interface CryptoOverview {
  now: number | null
  // Bên tiền ảo của dịch vụ bot có đang chạy không.
  running: boolean
  currency: string
  btc_change_1h: number | null
  heartbeat: { scan_count?: number | null; last_scan_at?: TimeValue | null; scan_seconds?: number | null; watching?: number | null } | null
  market: { tracked?: number | null; finished?: number | null; dead_pct?: number | null } | null
  totals: BotTotals | null
  bots: CryptoBot[]
  live: LiveItem[] | null
  trades: CryptoTrade[] | null
}

export type CryptoCard = StockCard<CryptoOverview>
