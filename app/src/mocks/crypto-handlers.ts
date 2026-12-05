import { http, HttpResponse } from 'msw'
import type { CryptoBot, CryptoGuard, CryptoOverview, CryptoPosition, CryptoTrade, LiveItem } from '@/modules/stock/types/crypto'

// API giả cho màn Tiền ảo (`npm run dev:mock`). Mọi con số, tên coin và địa chỉ token ở đây là bịa, không phải số thật.
// Dòng trực tiếp sinh thêm theo thời gian (khoảng 3 giây một dòng) để thấy hiệu ứng dòng mới.
// localStorage troly.mock.crypto = "off" giả bên tiền ảo đang tắt; "error" giả bot chưa có phần tiền ảo.

const API = '/api/v1'
const ok = <T>(data: T) => HttpResponse.json({ success: true, message: '', data })

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (text: string) => [...text].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7)

// Địa chỉ token giả dạng base58 dài 44 ký tự, sinh từ tên coin.
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function fakeMint(symbol: string): string {
  const random = seeded(hash(`mint-${symbol}`))
  return Array.from({ length: 44 }, () => BASE58[Math.floor(random() * BASE58.length)]).join('')
}

const startedAt = Date.now()
const seconds = (ms: number) => ms / 1000

const GUARD: CryptoGuard = { stop_loss_pct: -20, trail_after_pct: 30, trailing_pct: 15, take_profit_pct: 100, max_hold_minutes: 90 }

interface BotSeed {
  id: string
  name: string
  description: string
  uses_claude: boolean
  pnl_pct: number
  closed: number
  wins: number
  rugs: number
  expectancy: number | null
  holds: [symbol: string, cost: number, pnlPct: number, minutesAgo: number, tookProfit: boolean][]
  guard: CryptoGuard
}

const BOTS: BotSeed[] = [
  { id: 'song-moi', name: 'Sóng mới', description: 'Bot mẫu: mua coin vừa lên sàn có thanh khoản và người mua tăng nhanh.', uses_claude: false, pnl_pct: -6.4, closed: 6, wins: 2, rugs: 2, expectancy: -1.07, holds: [['MEOW', 12, 18.5, 14, false], ['PEPU', 12, -9.2, 41, false]], guard: GUARD },
  { id: 'xu-huong', name: 'Xu hướng', description: 'Bot mẫu: mua coin đã qua vài giờ đầu, đang tăng đều kèm khối lượng.', uses_claude: false, pnl_pct: 2.1, closed: 4, wins: 3, rugs: 0, expectancy: 0.53, holds: [['BONKY', 15, 112.4, 77, true]], guard: { ...GUARD, max_hold_minutes: 240 } },
  { id: 'bat-hoi', name: 'Bắt hồi', description: 'Bot mẫu: mua coin rơi sâu rồi bật lại, cắt lỗ sớm.', uses_claude: false, pnl_pct: -4.9, closed: 5, wins: 1, rugs: 1, expectancy: -0.98, holds: [], guard: { ...GUARD, stop_loss_pct: -12, max_hold_minutes: 45 } },
  { id: 'claude', name: 'Claude', description: 'Bot mẫu: coin qua bộ lọc thì Claude đọc số liệu rồi quyết mua hay bỏ, kèm lý do.', uses_claude: true, pnl_pct: -3.4, closed: 0, wins: 0, rugs: 0, expectancy: null, holds: [['WAGMI', 20, -17.0, 9, false]], guard: GUARD },
]

const POINTS = 120
function buildSeries(seed: BotSeed, nowMs: number) {
  const random = seeded(hash(`${seed.id}-crypto-series`))
  let wobble = 0
  return Array.from({ length: POINTS }, (_, index) => {
    const progress = index / (POINTS - 1)
    wobble = wobble * 0.85 + (random() - 0.5) * 1.6
    return { ts: seconds(nowMs - (POINTS - 1 - index) * 60_000), pct: seed.pnl_pct * progress + wobble * Math.sin(Math.PI * progress) }
  })
}

function buildBots(nowMs: number): CryptoBot[] {
  return BOTS.map((seed) => {
    const start = 100
    const positions: CryptoPosition[] = seed.holds.map(([symbol, cost, pnlPct, minutesAgo, tookProfit]) => ({
      symbol,
      mint: fakeMint(symbol),
      opened_at: seconds(startedAt - minutesAgo * 60_000),
      cost_usd: cost,
      value_usd: cost * (1 + pnlPct / 100),
      pnl_usd: (cost * pnlPct) / 100,
      pnl_pct: pnlPct,
      took_profit: tookProfit,
    }))
    const equity = start * (1 + seed.pnl_pct / 100)
    const holdings = positions.reduce((sum, position) => sum + (position.value_usd ?? 0), 0)
    return {
      id: seed.id,
      name: seed.name,
      description: seed.description,
      paused: false,
      uses_claude: seed.uses_claude,
      start,
      cash: equity - holdings,
      equity,
      pnl: equity - start,
      pnl_pct: seed.pnl_pct,
      holdings_value: holdings,
      closed: seed.closed,
      wins: seed.wins,
      losses: seed.closed - seed.wins,
      expectancy: seed.expectancy,
      rugs: seed.rugs,
      max_drawdown_pct: Math.min(0, seed.pnl_pct) - 3,
      started_at: seconds(startedAt - 26 * 3_600_000),
      claude_calls_today: seed.uses_claude ? 7 : 0,
      claude_max_per_day: seed.uses_claude ? 40 : 0,
      guard: seed.guard,
      series: buildSeries(seed, nowMs),
      positions,
    }
  })
}

// Kịch bản việc các agent làm, lặp lại theo vòng; cứ 7 nhịp có một lệnh giả.
const COINS = ['MEOW', 'PEPU', 'BONKY', 'WAGMI', 'DOGGO', 'FROGE', 'MOONA', 'ZILLA']
const SCRIPT: Omit<LiveItem, 'ts' | 'symbol'>[] = [
  { bot: '', agent: 'Dò coin', message: 'Dò xong một vòng: 252 coin đang xét, thêm 3 coin mới.', kind: 'info' },
  { bot: 'Sóng mới', agent: 'Phân tích', message: 'Thanh khoản 48.000 USD, người mua 5 phút tăng gấp 2: đạt bộ lọc.', kind: 'pass' },
  { bot: 'Xu hướng', agent: 'Phân tích', message: 'Mới lên sàn 6 phút, chưa đủ 2 giờ theo luật của bot.', kind: 'skip' },
  { bot: 'Sóng mới', agent: 'Kiểm định', message: 'Kiểm định hợp đồng: không thấy quyền in thêm, 10 ví lớn nhất giữ 18%.', kind: 'pass' },
  { bot: 'Claude', agent: 'Claude quyết định', message: 'Bỏ: khối lượng dồn vào 3 ví, giá đã tăng 180% trong 20 phút.', kind: 'skip' },
  { bot: 'Bắt hồi', agent: 'Phân tích', message: 'Rơi 41% khỏi đỉnh nhưng chưa có nến xanh nào: chờ thêm.', kind: 'skip' },
  { bot: 'Sóng mới', agent: 'Chia vốn', message: 'Chia 12% vốn cho lệnh này.', kind: 'info' },
  { bot: 'Sóng mới', agent: 'Khớp lệnh giả', message: 'Mua 12,00 USD (lệnh giả lập).', kind: 'keep' },
  { bot: 'Xu hướng', agent: 'Canh lỗ', message: 'Lãi đang +38%, đã qua mốc bám đỉnh: bám đỉnh từ đây.', kind: 'info' },
  { bot: '', agent: 'Thị trường', message: 'BTC 1 giờ +0,42%: thị trường bình thường, các bot chạy đủ.', kind: 'info' },
]

const live: LiveItem[] = []
const trades: CryptoTrade[] = [
  { id: 9003, ts: seconds(startedAt - 9 * 60_000), bot: 'Claude', symbol: 'WAGMI', side: 'buy', amount: 20, pnl: null, reason: 'Claude chọn mua: thanh khoản tăng đều, ví lớn phân tán.' },
  { id: 9002, ts: seconds(startedAt - 31 * 60_000), bot: 'Xu hướng', symbol: 'BONKY', side: 'sell', amount: 16.86, pnl: 9.36, reason: 'Chốt nửa: lãi chạm +100%.' },
  { id: 9001, ts: seconds(startedAt - 52 * 60_000), bot: 'Bắt hồi', symbol: 'FROGE', side: 'sell', amount: 0.4, pnl: -9.6, reason: 'Mất trắng: thanh khoản bị rút.' },
]
let nextTradeId = 9100
let lastTick = Math.floor((startedAt - 90_000) / 3000)

// Sinh thêm các dòng trực tiếp cho những nhịp 3 giây đã trôi qua từ lần hỏi trước; máy chủ giữ 80 dòng mới nhất.
function advance(nowMs: number) {
  const tick = Math.floor(nowMs / 3000)
  for (let n = lastTick + 1; n <= tick; n++) {
    const step = SCRIPT[n % SCRIPT.length]
    const symbol = step.bot ? COINS[Math.floor(n / SCRIPT.length + n) % COINS.length] : ''
    const ts = n * 3 + 0.25
    live.unshift({ ...step, ts, symbol })
    if (step.agent === 'Khớp lệnh giả') trades.unshift({ id: ++nextTradeId, ts, bot: step.bot, symbol, side: 'buy', amount: 12, pnl: null, reason: 'Đạt bộ lọc và qua kiểm định.' })
  }
  lastTick = tick
  live.splice(80)
  trades.splice(40)
}

function buildOverview(running: boolean): CryptoOverview {
  const nowMs = Date.now()
  advance(nowMs)
  const bots = buildBots(nowMs)
  const sum = (pick: (bot: CryptoBot) => number) => bots.reduce((total, bot) => total + pick(bot), 0)
  const start = sum((bot) => bot.start)
  const equity = sum((bot) => bot.equity)
  const cash = sum((bot) => bot.cash)
  return {
    now: seconds(nowMs),
    running,
    currency: 'USD',
    btc_change_1h: 0.42,
    heartbeat: { scan_count: 1_200 + Math.floor((nowMs - startedAt) / 20_000), last_scan_at: seconds(nowMs - 4_000), scan_seconds: 20, watching: 252 },
    market: { tracked: 3_480, finished: 3_228, dead_pct: 61.3 },
    totals: {
      bots: bots.length,
      running: running ? bots.filter((bot) => !bot.paused).length : 0,
      start,
      equity,
      cash,
      holdings_value: equity - cash,
      pnl: equity - start,
      pnl_pct: (equity / start - 1) * 100,
      positions: sum((bot) => bot.positions.length),
      closed: sum((bot) => bot.closed),
      wins: sum((bot) => bot.wins),
      losses: sum((bot) => bot.losses),
    },
    bots,
    live: [...live],
    trades: [...trades],
  }
}

export const cryptoHandlers = [
  http.get(`${API}/stock/crypto/overview`, () => {
    const mode = localStorage.getItem('troly.mock.crypto')
    if (mode === 'error') return ok({ status: 'error', message: 'Bot giả lập bản này chưa có phần tiền ảo.', data: null })
    return ok({ status: 'ok', message: null, data: buildOverview(mode !== 'off') })
  }),
]
