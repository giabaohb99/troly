// Kiểu dữ liệu của tính năng Chứng khoán. Số liệu thị trường và bot đến từ dịch vụ bot giả lập (tiền giả lập,
// giá thật) qua máy chủ Trợ lý; sổ danh mục là lệnh thật chủ tài khoản tự ghi lại. Trợ lý không đặt lệnh.

// Thẻ trạng thái: status khác "ok" thì hiện câu message thay cho dữ liệu.
export interface StockCard<T> {
  status: 'ok' | 'disabled' | 'error'
  message: string | null
  data: T | null
}

// Thời điểm: API của trợ lý trả ISO 8601; khối chuyển tiếp từ dịch vụ bot trả giây epoch.
export type TimeValue = string | number

// Các mốc bán của một bot, tính theo phần trăm so với giá mua.
export interface Guard {
  stop_loss_pct: number
  trail_after_pct: number
  trailing_pct: number
  take_profit_pct: number
  max_hold_days: number
}

export interface BotPosition {
  symbol: string
  shares: number
  avg_price: number
  price: number | null
  // Các trường tên _usd của dịch vụ bot chứa tiền đồng.
  cost_usd: number
  value_usd: number | null
  pnl_usd: number | null
  pnl_pct: number | null
  opened_at: TimeValue | null
  sellable_at: TimeValue | null
}

// Một điểm trên đường tài sản của bot: pct là phần trăm so với vốn ban đầu của bot.
export interface EquityPoint {
  ts: TimeValue
  equity?: number | null
  pct: number | null
}

export interface BotReceipt {
  id: number
  ts: TimeValue
  symbol: string
  side: 'buy' | 'sell'
  shares: number | null
  price: number | null
  gross: number | null
  fee: number | null
  tax: number | null
  costs: number | null
  amount: number
}

export interface Bot {
  exit_only?: boolean
  receipts?: BotReceipt[]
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
  closed: number
  wins: number
  losses: number
  started_at: TimeValue | null
  guard: Guard | null
  positions: BotPosition[]
  // Máy chủ mới trả thêm: đường tài sản (tối đa 200 điểm), lãi lỗ đã chốt, giá trị cổ phiếu đang giữ.
  series?: EquityPoint[] | null
  realized?: number | null
  holdings_value?: number | null
}

// Tổng của mọi bot giả lập (tiền giả lập, đồng); pnl_pct là phần trăm so với tổng vốn ban đầu.
export interface BotTotals {
  bots: number
  running: number
  start: number
  equity: number
  cash: number
  holdings_value: number
  pnl: number
  pnl_pct: number
  positions: number
  closed: number
  wins: number
  losses: number
}

// Mốc so sánh: phần trăm thay đổi của VN-Index từ lúc bắt đầu theo dõi.
export interface Benchmark {
  name: string
  series: { ts: TimeValue; pct: number | null }[]
}

export interface BoardRow {
  symbol: string
  name: string
  exchange: string
  sector: string
  price: number | null
  ref: number | null
  ceiling: number | null
  floor: number | null
  change_pct: number | null
  volume: number | null
  foreign_net_bn: number | null
  // Điểm cơ bản 0..1 so với mã cùng ngành.
  fund_score: number | null
  pe: number | null
  pb: number | null
  roe_pct: number | null
  market_cap_bn: number | null
  // Số cổ phiếu thật đang giữ (sổ của chủ tài khoản).
  held_shares?: number | null
}

export type SignalStatus = 'new' | 'followed' | 'skipped' | 'expired'
export type SignalFilter = SignalStatus | 'all'
export type Side = 'buy' | 'sell'

export interface SignalLevels {
  stop_price_vnd: number | null
  trail_start_price_vnd: number | null
  take_profit_price_vnd: number | null
  sellable_at: TimeValue | null
}

export interface Signal {
  id: number
  bot_id: string
  bot_name: string
  symbol: string
  side: Side
  shares: number | null
  price_vnd: number | null
  amount_vnd: number
  // Lãi lỗ của bot ở lệnh bán (tiền giả lập); lệnh mua là null.
  pnl_vnd?: number | null
  reason: string | null
  traded_at: TimeValue
  status: SignalStatus
  decided_at: TimeValue | null
  trade_id: number | null
  guard: Guard | null
  // Chỉ có với lệnh mua có giá.
  levels: SignalLevels | null
}

export interface Trade {
  id: number
  symbol: string
  side: Side
  shares: number
  price_vnd: number
  fee_vnd: number
  traded_at: TimeValue
  signal_id: number | null
  note: string | null
}

export interface TradeInput {
  symbol: string
  side: Side
  shares: number
  price_vnd: number
  fee_vnd?: number
  traded_at?: string
  note?: string
}

// create_alerts: với tín hiệu mua có mốc bán của bot, máy chủ đặt ba mốc canh giá tính trên giá khớp thật (mặc định bật).
export type FollowInput = Omit<TradeInput, 'symbol' | 'side'> & { create_alerts?: boolean }

// Mốc canh giá: trợ lý theo dõi giá và báo khi chạm mốc, không tự bán.
export type AlertKind = 'stop_loss' | 'take_profit' | 'trailing'
export type AlertStatus = 'active' | 'triggered' | 'cancelled'

export interface Alert {
  id: number
  symbol: string
  kind: AlertKind
  // Dừng lỗ (báo khi giá về tới mức này trở xuống), chốt lời (báo khi giá lên tới mức này trở lên).
  price_vnd: number | null
  // Bám đỉnh: giá bắt đầu bám, rơi bao nhiêu % từ đỉnh thì báo, đỉnh cao nhất thấy được từ lúc đặt mốc.
  start_price_vnd: number | null
  trail_pct: number | null
  peak_price_vnd: number | null
  // Mức giá sẽ báo lúc này; mốc bám đỉnh chưa bám thì null.
  trigger_price_vnd: number | null
  status: AlertStatus
  triggered_at: TimeValue | null
  triggered_price_vnd: number | null
  signal_id: number | null
  note: string | null
  created_at: TimeValue | null
}

export interface AlertInput {
  symbol: string
  kind: AlertKind
  price_vnd?: number
  start_price_vnd?: number
  trail_pct?: number
  note?: string
}

export type CashKind = 'deposit' | 'withdraw'

export interface Cash {
  id: number
  kind: CashKind
  amount_vnd: number
  happened_at: TimeValue
  note: string | null
}

export interface CashInput {
  kind: CashKind
  amount_vnd: number
  happened_at?: string
  note?: string
}

export interface Holding {
  symbol: string
  name: string | null
  shares: number
  avg_price_vnd: number
  cost_vnd: number
  price_vnd: number | null
  value_vnd: number | null
  pnl_vnd: number | null
  pnl_pct: number | null
  // Mốc canh giá đang chờ của mã; máy chủ cũ chưa có trường này thì coi là rỗng.
  alerts?: Alert[] | null
}

export interface Portfolio {
  deposited_vnd: number
  cash_vnd: number
  holdings: Holding[]
  holdings_value_vnd: number | null
  total_value_vnd: number | null
  pnl_vnd: number | null
  pnl_pct: number | null
  realized_pnl_vnd: number | null
  // false: chưa lấy được giá hiện tại, các trường giá trị là null.
  prices_ok: boolean
}

export interface Overview {
  index: { value: number | null; change_pct: number | null } | null
  // universe: số mã bot đang theo dõi (máy chủ cũ chưa có).
  session: { label: string; live: boolean; last_scan_at: TimeValue | null; universe?: number | null } | null
  bots: Bot[]
  board: BoardRow[]
  portfolio: Portfolio | null
  new_signals: number
  // Số mốc canh giá đang chờ; máy chủ cũ chưa có thì coi là 0.
  active_alerts?: number | null
  // Máy chủ cũ chưa có hai trường này: app tự tính tổng từ bots và bỏ đường VN-Index.
  totals?: BotTotals | null
  benchmark?: Benchmark | null
}

export interface Technical {
  vol_ratio: number | null
  rsi: number | null
  ma20: number | null
  ma50: number | null
  high20: number | null
  below_high_pct: number | null
  avg_value_bn: number | null
  foreign_net_bn: number | null
  score: number | null
}

export interface Fundamentals {
  is_bank: boolean
  period: string | null
  published: string | null
  market_cap_bn: number | null
  pe: number | null
  pb: number | null
  pe_own_median: number | null
  roe_pct: number | null
  roa_pct: number | null
  net_margin_pct: number | null
  gross_margin_pct: number | null
  debt_to_equity: number | null
  dividend_yield_pct: number | null
  revenue_growth_pct: number | null
  profit_growth_pct: number | null
  profit_growth_ttm_pct: number | null
  npl_pct: number | null
  nim_pct: number | null
  casa_pct: number | null
  // Ý kiến của công ty chứng khoán (bên ngoài), không phải của trợ lý.
  broker_rating: string | null
  broker_target: number | null
  foreign_pct: number | null
  fetched_at: TimeValue | null
}

export interface Scores {
  value: number | null
  quality: number | null
  growth: number | null
  total: number | null
  peers: number | null
  peer_group: string | null
}

export interface NewsItem {
  ts: TimeValue | null
  title: string
  summary: string | null
  source: string | null
  sentiment: string | null
  url: string | null
}

export interface Verdict {
  bot_id: string
  bot: string
  ts: TimeValue | null
  decision: 'buy' | 'skip' | string
  confidence: number | null
  reason: string | null
}

export interface BotView {
  bot_id: string
  bot: string
  status: string
  reasons: string[]
}

export interface BotHolder {
  bot_id: string
  bot: string
  shares: number
  avg_price: number
  pnl_pct: number | null
  sellable_at: TimeValue | null
}

export interface Candle {
  day: string
  o: number
  h: number
  l: number
  c: number
  v: number
}

export interface SymbolDetail {
  symbol: string
  name: string
  exchange: string
  sector: string
  price: number | null
  ref: number | null
  ceiling: number | null
  floor: number | null
  change_pct: number | null
  volume: number | null
  updated_at: TimeValue | null
  // Mỗi mức là [giá, khối lượng].
  bids?: [number, number][] | null
  asks?: [number, number][] | null
  technical: Technical | null
  fundamentals: Fundamentals | null
  scores: Scores | null
  // Nhãn tiếng Việt sang số (lợi suất, độ biến động, sụt sâu nhất).
  profile: Record<string, number | null> | null
  news: NewsItem[] | null
  verdicts: Verdict[] | null
  bot_views: BotView[] | null
  holders: BotHolder[] | null
  // Tối đa 250 phiên, cũ trước, không gồm hôm nay.
  candles: Candle[] | null
  my: Holding | null
  signals: Signal[] | null
  // Mốc canh giá đang chờ của mã; máy chủ cũ chưa có thì coi là rỗng.
  alerts?: Alert[] | null
}
