import { http, HttpResponse } from 'msw'
import type { Alert, AlertKind, BoardRow, Bot, Candle, Cash, Guard, Holding, Portfolio, Signal, SymbolDetail, Trade } from '@/modules/stock/types/stock'

// API giả cho màn Chứng khoán (`npm run dev:mock`). Mọi con số ở đây là số bịa cho đủ hình màn, không phải giá thật.
// localStorage troly.mock.stock = "error" hoặc "disabled" để xem thẻ trạng thái khi dịch vụ bot hỏng hoặc chưa bật;
// "old" giả máy chủ cũ chưa có totals, benchmark, series (thẻ Tổng quan phải tự tính tổng và bỏ biểu đồ).

const API = '/api/v1'
const ok = <T>(data: T, status = 200) => HttpResponse.json({ success: true, message: '', data }, { status })
const fail = (status: number, code: string, message: string) => HttpResponse.json({ success: false, message, data: { code } }, { status })

const SECTORS = [
  'Ngân hàng',
  'Thực phẩm và đồ uống',
  'Xây dựng và Vật liệu',
  'Dịch vụ tài chính',
  'Dầu khí',
  'Bảo hiểm',
  'Điện, nước & xăng dầu khí đốt',
  'Công nghệ Thông tin',
  'Hóa chất',
  'Bán lẻ',
  'Bất động sản',
  'Hàng & Dịch vụ Công nghiệp',
  'Tài nguyên Cơ bản',
  'Hàng cá nhân & Gia dụng',
  'Du lịch và Giải trí',
]

// mã|tên|số thứ tự ngành|giá tham chiếu
const SYMBOLS =
  'ACB|ACB|0|19850;ANV|Thủy sản Nam Việt|1|15450;BAF|Nông nghiệp BAF Việt Nam|1|30950;BID|BIDV|0|29600;BMP|Nhựa Bình Minh|2|130000;BSI|Chứng khoán BIDV|3|25500;BSR|Lọc Hoá dầu Việt Nam|4|23200;BVH|Tập đoàn Bảo Việt|5|56500;BWE|Nước - Môi trường Bình Dương|6|43500;CII|Hạ tầng Kỹ thuật TP.HCM|2|11700;CMG|Tập đoàn Công nghệ CMC|7|18150;CTD|Xây dựng Coteccons|2|66400;CTG|VietinBank|0|30050;CTR|Công trình Viettel|2|57800;CTS|Chứng khoán Vietinbank|3|21100;DBC|Tập đoàn DABACO|1|15950;DCM|Đạm Cà Mau|8|30200;DGW|Thế Giới Số|9|37550;DIG|DIC Corp|10|9500;DPM|Tổng Công ty Phân bón và Hóa chất Dầu khí|8|17550;DSE|Chứng Khoán DNSE|3|19550;DXG|Bluemarq Group|10|10150;EIB|Eximbank|0|15100;EVF|Tài chính Tổng hợp Điện lực|3|10650;FPT|FPT Corp|7|45600;FRT|Bán lẻ FPT|9|150400;FTS|Chứng khoán FPT|3|17150;GAS|PV Gas|6|70900;GEE|Điện lực Gelex|11|58400;GEX|Tập đoàn Gelex|11|18450;GMD|Tập đoàn Gemadept|11|47700;GVR|Tập đoàn CN Cao su VN|8|28000;HAG|Hoàng Anh Gia Lai|1|13800;HAH|Vận tải và Xếp dỡ Hải An|11|44100;HCM|Chứng khoán HSC|3|22650;HDB|HDBank|0|21000;HDG|Tập đoàn Hà Đô|6|15200;HHV|Đầu tư Hạ tầng Giao thông Đèo Cả|2|8870;HPG|Hòa Phát|12|20100;HSG|Tập đoàn Hoa Sen|12|9980;HT1|VICEM Hà Tiên|2|12500;KBC|TCT Đô thị Kinh Bắc|10|26000;KDC|Tập đoàn KIDO|1|50000;KDH|Nhà Khang Điền|10|13350;KOS|Công ty KOSY|10|2480;LPB|LPBank|0|33550;MBB|MBBank|0|18350;MCH|Hàng Tiêu Dùng MaSan|1|128000;MSB|MSB Bank|0|16250;MSN|Tập đoàn Masan|1|67000;MWG|Thế giới di động|9|67500;NAB|Ngân hàng Nam Á|0|12300;NKG|Thép Nam Kim|12|11400;NLG|BĐS Nam Long|10|20900;NT2|Điện lực Nhơn Trạch 2|6|22600;NVL|Novaland|10|10300;OCB|Ngân hàng Phương Đông|0|10550;PAN|Tập đoàn PAN|1|15250;PC1|Tập đoàn PC1|2|16250;PDR|BĐS Phát Đạt|10|10800;PHR|Cao su Phước Hòa|8|27250;PLX|Petrolimex|4|30250;PNJ|Vàng Phú Nhuận|13|12150;POW|Điện lực Dầu khí Việt Nam|6|12800;PVD|Khoan Dầu khí PVDrilling|4|16900;PVT|Vận tải Dầu khí PVTrans|11|18600;REE|Cơ Điện Lạnh REE|6|44200;SAB|SABECO|1|43850;SBT|Mía đường Thành Thành Công - Biên Hòa|1|21450;SHB|SHB|0|10300;SIP|Đầu tư Sài Gòn VRG|10|41500;SJS|SJ Group|10|32550;SSB|SeABank|0|15000;SSI|Chứng khoán SSI|3|18750;STB|NH Sài Gòn Tài Lộc (SACOMBANK)|0|69500;TAL|Đầu Tư Bất Động Sản Taseco|10|23200;TCB|Techcombank|0|21000;TCH|ĐT DV Tài chính Hoàng Huy|10|12400;TCX|Chứng khoán TCBS|3|27250;TPB|TPBank|0|12050;VCB|Vietcombank|0|49200;VCG|VINACONEX|2|13700;VCI|Chứng khoán Vietcap|3|18350;VCK|Chứng Khoán VPS|3|24950;VGC|Tổng Công ty Viglacera|2|38100;VHC|Thủy sản Vĩnh Hoàn|1|49150;VHM|Vinhomes|10|55000;VIB|VIBBank|0|13200;VIC|VinGroup|10|236000;VIX|Chứng khoán VIX|3|11650;VJC|Vietjet Air|14|132000;VND|Chứng khoán VNDIRECT|3|13500;VNM|VINAMILK|1|55200;VPB|VPBank|0|20200;VPI|Đầu tư Văn Phú - Invest|10|59200;VPL|Vinpearl|14|95300;VPX|Chứng khoán VPBank|3|14350;VRE|Vincom Retail|10|23800;VSC|VICONSHIP|11|11750;VTP|Bưu chính Viettel|11|42600'

// Số ngẫu nhiên có hạt giống để mỗi lần mở ra cùng một bảng.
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
const round = (value: number, digits = 2) => Number(value.toFixed(digits))
// Bước giá sàn HOSE: dưới 10.000 là 10 đồng, dưới 50.000 là 50 đồng, còn lại 100 đồng.
const tick = (price: number) => (price < 10_000 ? 10 : price < 50_000 ? 50 : 100)
const snap = (price: number, mode: 'round' | 'floor' | 'ceil' = 'round') => Math[mode](price / tick(price)) * tick(price)

// Một số mã cố định ở trần, sàn, tham chiếu để thấy đủ năm màu giá.
const FIXED: Record<string, 'ceiling' | 'floor' | 'ref'> = { ANV: 'ceiling', CMG: 'ceiling', FRT: 'ceiling', NVL: 'floor', KOS: 'floor', DIG: 'ref', HCM: 'ref', VHM: 'ref' }

const board: BoardRow[] = SYMBOLS.split(';').map((line) => {
  const [symbol, name, sectorIndex, refText] = line.split('|')
  const random = seeded(hash(symbol))
  const ref = Number(refText)
  const ceiling = snap(ref * 1.07, 'floor')
  const floor = snap(ref * 0.93, 'ceil')
  const fixed = FIXED[symbol]
  const price = fixed === 'ceiling' ? ceiling : fixed === 'floor' ? floor : fixed === 'ref' ? ref : snap(ref * (1 + (random() - 0.45) * 0.07))
  const isBank = sectorIndex === '0'
  const missing = random() < 0.06
  return {
    symbol,
    name,
    exchange: 'HOSE',
    sector: SECTORS[Number(sectorIndex)],
    price,
    ref,
    ceiling,
    floor,
    change_pct: ((price - ref) / ref) * 100,
    volume: Math.round(200_000 + random() * random() * 18_000_000),
    foreign_net_bn: round((random() - 0.5) * 60, 3),
    fund_score: missing ? null : round(0.15 + random() * 0.7, 3),
    pe: missing ? null : round(isBank ? 5 + random() * 8 : 5 + random() * 25),
    pb: round(0.7 + random() * 2.5),
    roe_pct: missing ? null : round(4 + random() * 24),
    market_cap_bn: Math.round(3_000 + random() * random() * 400_000),
  }
})
const bySymbol = new Map(board.map((row) => [row.symbol, row]))
const priceOf = (symbol: string) => bySymbol.get(symbol)?.price ?? 0

const now = Date.now()
const epoch = (minutesAgo: number) => Math.round((now - minutesAgo * 60_000) / 1000)
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
// Hàng về T+2 lúc 13:00.
const sellableAt = Math.floor(epoch(-2 * 24 * 60) / 86_400) * 86_400 + 6 * 3_600

const GUARDS: Record<string, Guard> = {
  'theo-da': { stop_loss_pct: -7, trail_after_pct: 8, trailing_pct: 7, take_profit_pct: 15, max_hold_days: 30 },
  'bat-day': { stop_loss_pct: -6, trail_after_pct: 5, trailing_pct: 4, take_profit_pct: 8, max_hold_days: 15 },
  claude: { stop_loss_pct: -7, trail_after_pct: 8, trailing_pct: 7, take_profit_pct: 15, max_hold_days: 30 },
  'chuyen-gia': { stop_loss_pct: -10, trail_after_pct: 12, trailing_pct: 8, take_profit_pct: 25, max_hold_days: 90 },
  'gia-tri': { stop_loss_pct: -12, trail_after_pct: 15, trailing_pct: 10, take_profit_pct: 30, max_hold_days: 120 },
  'moi-tao': { stop_loss_pct: -7, trail_after_pct: 8, trailing_pct: 7, take_profit_pct: 15, max_hold_days: 30 },
}

const BOT_INFO = [
  { id: 'theo-da', name: 'Theo đà', uses_claude: false, description: 'Mua mã đang trong xu hướng tăng, hôm nay tăng kèm khối lượng lớn, gần đỉnh 20 phiên. Cắt lỗ 7%; lãi từng đạt 8% thì bám đỉnh, rơi 7% là bán; lãi 15% chốt nửa; giữ tối đa 30 ngày.', holds: [['FRT', 25, 157_015], ['HPG', 150, 19_800]] },
  { id: 'bat-day', name: 'Bắt đáy', uses_claude: false, description: 'Ngược với Theo đà: mua mã đã rơi sâu khỏi đỉnh 20 phiên, RSI thấp, hôm nay bắt đầu xanh lại. Cắt lỗ 6%; lãi từng đạt 5% thì bám đỉnh, rơi 4% là bán; lãi 8% chốt nửa; giữ tối đa 15 ngày.', holds: [['BID', 100, 29_845], ['CII', 200, 12_118], ['MWG', 43, 68_946]] },
  { id: 'claude', name: 'Claude', uses_claude: true, description: 'Bộ lọc rộng hơn Theo đà; mã qua bộ lọc thì Claude đọc số liệu giá, khối lượng, khối ngoại rồi quyết mua hay bỏ, kèm lý do. Cắt lỗ 7%; lãi từng đạt 8% thì bám đỉnh, rơi 7% là bán; lãi 15% chốt nửa; giữ tối đa 30 ngày.', holds: [['FRT', 19, 157_216]] },
  { id: 'chuyen-gia', name: 'Chuyên gia', uses_claude: true, description: 'Chỉ xét mã có điểm cơ bản từ 0,55 và không đang rơi; rồi Claude đọc cả hồ sơ: báo cáo tài chính, định giá, đà giá, tin tức, kỹ thuật. Cắt lỗ 10%; lãi từng đạt 12% thì bám đỉnh, rơi 8% là bán; lãi 25% chốt nửa; giữ tối đa 90 ngày.', holds: [] },
  { id: 'gia-tri', name: 'Giá trị', uses_claude: false, description: 'Bot mẫu đang tạm dừng: chỉ mua mã định giá thấp so với ngành, giữ dài. Cắt lỗ 12%; lãi từng đạt 15% thì bám đỉnh, rơi 10% là bán; lãi 30% chốt nửa; giữ tối đa 120 ngày.', holds: [['VNM', 60, 54_800]] },
  { id: 'moi-tao', name: 'Bot mới', uses_claude: false, description: 'Bot mẫu vừa tạo, mới ghi nhận một lần nên chưa có đường tài sản.', holds: [] },
] as const

// Đường tài sản giả: 180 điểm cách nhau 2 phút, bắt đầu ở 0% và kết thúc đúng phần trăm lời lỗ hiện tại của bot.
const SERIES_POINTS = 180
function buildSeries(id: string, start: number, pnlPct: number) {
  if (id === 'moi-tao') return [{ ts: epoch(1) + 0.4, equity: start, pct: 0 }]
  const random = seeded(hash(`${id}-series`))
  let wobble = 0
  return Array.from({ length: SERIES_POINTS }, (_, index) => {
    const progress = index / (SERIES_POINTS - 1)
    wobble = wobble * 0.9 + (random() - 0.5) * 0.25
    // Nhiễu tắt dần ở hai đầu để điểm đầu là 0 và điểm cuối khớp số hiện tại.
    const pct = pnlPct * progress + wobble * Math.sin(Math.PI * progress)
    return { ts: epoch((SERIES_POINTS - 1 - index) * 2) + 0.4, equity: start * (1 + pct / 100), pct }
  })
}

function buildBenchmark() {
  const random = seeded(hash('vnindex-series'))
  let wobble = 0
  return {
    name: 'VN-Index',
    series: Array.from({ length: SERIES_POINTS }, (_, index) => {
      const progress = index / (SERIES_POINTS - 1)
      wobble = wobble * 0.9 + (random() - 0.5) * 0.12
      return { ts: epoch((SERIES_POINTS - 1 - index) * 2) + 0.4, pct: 0.59 * progress + wobble * Math.sin(Math.PI * progress) }
    }),
  }
}

function buildBots(): Bot[] {
  return BOT_INFO.map((info) => {
    const positions = info.holds.map(([symbol, shares, avg]) => {
      const price = priceOf(symbol)
      const cost = shares * avg
      const value = shares * price
      return { symbol, shares, avg_price: avg, price, cost_usd: cost, value_usd: value, pnl_usd: value - cost, pnl_pct: ((value - cost) / cost) * 100, opened_at: epoch(180), sellable_at: sellableAt }
    })
    const start = 10_000_000
    const cash = start - positions.reduce((sum, p) => sum + p.cost_usd, 0)
    const equity = cash + positions.reduce((sum, p) => sum + p.value_usd, 0)
    return {
      id: info.id,
      name: info.name,
      description: info.description,
      paused: info.id === 'gia-tri',
      uses_claude: info.uses_claude,
      start,
      cash,
      equity,
      pnl: equity - start,
      pnl_pct: ((equity - start) / start) * 100,
      closed: info.id === 'bat-day' ? 3 : 0,
      wins: info.id === 'bat-day' ? 2 : 0,
      losses: info.id === 'bat-day' ? 1 : 0,
      started_at: epoch(6 * 24 * 60),
      guard: GUARDS[info.id],
      positions,
      series: buildSeries(info.id, start, ((equity - start) / start) * 100),
      realized: info.id === 'bat-day' ? 85_000 : 0,
      holdings_value: positions.reduce((sum, p) => sum + p.value_usd, 0),
    }
  })
}

// Tổng của mọi bot như máy chủ trả trong `totals`.
function buildTotals(bots: Bot[]) {
  const sum = (pick: (bot: Bot) => number) => bots.reduce((total, bot) => total + pick(bot), 0)
  const start = sum((bot) => bot.start)
  const equity = sum((bot) => bot.equity)
  return {
    bots: bots.length,
    running: bots.filter((bot) => !bot.paused).length,
    start,
    equity,
    cash: sum((bot) => bot.cash),
    holdings_value: sum((bot) => bot.holdings_value ?? 0),
    pnl: equity - start,
    pnl_pct: ((equity - start) / start) * 100,
    positions: sum((bot) => bot.positions.length),
    closed: sum((bot) => bot.closed),
    wins: sum((bot) => bot.wins),
    losses: sum((bot) => bot.losses),
  }
}

// Sổ thật giả: nạp 50 triệu, hai lệnh mua.
let nextId = 500
const cashEntries: Cash[] = [{ id: 401, kind: 'deposit', amount_vnd: 50_000_000, happened_at: iso(5 * 24 * 60), note: 'Nạp lần đầu' }]
const trades: Trade[] = [
  { id: 412, symbol: 'MWG', side: 'buy', shares: 100, price_vnd: 67_500, fee_vnd: 10_125, traded_at: iso(26 * 60), signal_id: 304, note: null },
  { id: 411, symbol: 'VCB', side: 'buy', shares: 200, price_vnd: 48_600, fee_vnd: 14_580, traded_at: iso(4 * 24 * 60), signal_id: null, note: 'Mua tích lũy' },
]

function levels(price: number, guard: Guard) {
  return {
    stop_price_vnd: Math.round(price * (1 + guard.stop_loss_pct / 100)),
    trail_start_price_vnd: Math.round(price * (1 + guard.trail_after_pct / 100)),
    take_profit_price_vnd: Math.round(price * (1 + guard.take_profit_pct / 100)),
    sellable_at: new Date(sellableAt * 1000).toISOString(),
  }
}

function signal(id: number, botId: string, symbol: string, side: 'buy' | 'sell', shares: number | null, price: number | null, reason: string, minutesAgo: number, extra: Partial<Signal> = {}): Signal {
  const guard = GUARDS[botId]
  const amount = shares && price ? Math.round(shares * price * (side === 'buy' ? 1.0015 : 0.9975)) : 2_984_470
  return {
    id,
    bot_id: botId,
    bot_name: BOT_INFO.find((bot) => bot.id === botId)?.name ?? botId,
    symbol,
    side,
    shares,
    price_vnd: price,
    amount_vnd: amount,
    reason,
    traded_at: iso(minutesAgo),
    status: 'new',
    decided_at: null,
    trade_id: null,
    guard,
    levels: side === 'buy' && price ? levels(price, guard) : null,
    ...extra,
  }
}

const signals: Signal[] = [
  signal(307, 'chuyen-gia', 'FPT', 'buy', 60, 46_800, 'Điểm cơ bản 0,57, P/E 8,3 thấp hơn trung vị của chính mã (19,3), lợi nhuận 4 quý tăng 14,8%; giá vừa vượt MA20 kèm khối lượng. 30% tài sản.', 12),
  signal(306, 'theo-da', 'FRT', 'buy', 25, 157_000, 'điểm 0.73. lô lẻ, 40% tài sản (tín hiệu mạnh)', 95),
  signal(305, 'bat-day', 'HSG', 'sell', 300, 10_250, 'Chạm mốc chốt nửa: lãi 8% so với giá mua.', 140, { pnl_vnd: 227_800 }),
  signal(304, 'bat-day', 'MWG', 'buy', 43, 68_900, 'điểm 0.33. lô lẻ, 30% tài sản', 27 * 60, { status: 'followed', decided_at: iso(26 * 60), trade_id: 412 }),
  signal(303, 'bat-day', 'CII', 'buy', 200, 12_100, 'điểm 0.26. 30% tài sản', 28 * 60, { status: 'skipped', decided_at: iso(27 * 60) }),
  signal(302, 'bat-day', 'BID', 'buy', null, null, 'điểm 0.20. 30% tài sản', 3 * 24 * 60, { status: 'expired' }),
]

// Mốc canh giá giả: MWG có dừng lỗ và chốt lời (đặt kèm khi làm theo tín hiệu 304), VCB có mốc bám đỉnh đang bám,
// SSI có mốc cho mã chưa giữ, HPG có một mốc dừng lỗ đã chạm 40 phút trước.
function alertRow(id: number, symbol: string, kind: AlertKind, extra: Partial<Alert>): Alert {
  return {
    id,
    symbol,
    kind,
    price_vnd: null,
    start_price_vnd: null,
    trail_pct: null,
    peak_price_vnd: null,
    trigger_price_vnd: null,
    status: 'active',
    triggered_at: null,
    triggered_price_vnd: null,
    signal_id: null,
    note: null,
    created_at: iso(26 * 60),
    ...extra,
  }
}

const alerts: Alert[] = [
  alertRow(601, 'MWG', 'stop_loss', { price_vnd: 62_800, signal_id: 304 }),
  alertRow(602, 'MWG', 'take_profit', { price_vnd: 73_000, signal_id: 304 }),
  alertRow(603, 'VCB', 'trailing', { start_price_vnd: 48_000, trail_pct: 6, peak_price_vnd: 50_400 }),
  alertRow(604, 'SSI', 'take_profit', { price_vnd: 21_500, note: 'Canh giá cho mã chưa giữ' }),
  alertRow(605, 'HPG', 'stop_loss', { price_vnd: 18_700, status: 'triggered', triggered_at: iso(40), triggered_price_vnd: 18_650, created_at: iso(3 * 24 * 60) }),
]

// Như việc nền của máy chủ: cập nhật đỉnh của mốc bám đỉnh, mốc nào chạm thì chuyển sang đã chạm. Trả mốc kèm mức sẽ báo.
function checkAlerts(): Alert[] {
  for (const alert of alerts) {
    if (alert.status !== 'active') continue
    const price = priceOf(alert.symbol)
    if (!price) continue
    let hit = false
    if (alert.kind === 'trailing' && alert.start_price_vnd && alert.trail_pct) {
      alert.peak_price_vnd = Math.max(alert.peak_price_vnd ?? 0, price)
      const tracking = alert.peak_price_vnd >= alert.start_price_vnd
      alert.trigger_price_vnd = tracking ? Math.round(alert.peak_price_vnd * (1 - alert.trail_pct / 100)) : null
      hit = alert.trigger_price_vnd !== null && price <= alert.trigger_price_vnd
    } else if (alert.price_vnd) {
      alert.trigger_price_vnd = alert.price_vnd
      hit = alert.kind === 'stop_loss' ? price <= alert.price_vnd : price >= alert.price_vnd
    }
    if (hit) Object.assign(alert, { status: 'triggered', triggered_at: new Date().toISOString(), triggered_price_vnd: price })
  }
  return alerts
}

const activeAlertsOf = (symbol: string) => checkAlerts().filter((alert) => alert.status === 'active' && alert.symbol === symbol)

// Mỗi mã mỗi loại một mốc đang chờ: mốc mới cùng loại thay mốc cũ (mốc cũ thành đã hủy).
function addAlert(symbol: string, kind: AlertKind, extra: Partial<Alert>): Alert {
  for (const old of alerts) {
    if (old.status === 'active' && old.symbol === symbol && old.kind === kind) old.status = 'cancelled'
  }
  const alert = alertRow(++nextId, symbol, kind, { created_at: new Date().toISOString(), ...extra })
  alerts.unshift(alert)
  checkAlerts()
  return alert
}

function buildPortfolio(): Portfolio {
  const deposited = cashEntries.reduce((sum, entry) => sum + (entry.kind === 'deposit' ? entry.amount_vnd : -entry.amount_vnd), 0)
  let cash = deposited
  let realized = 0
  const lots = new Map<string, { shares: number; cost: number }>()
  for (const trade of [...trades].sort((a, b) => String(a.traded_at).localeCompare(String(b.traded_at)))) {
    const lot = lots.get(trade.symbol) ?? { shares: 0, cost: 0 }
    const gross = trade.shares * trade.price_vnd
    if (trade.side === 'buy') {
      cash -= gross + trade.fee_vnd
      lot.shares += trade.shares
      lot.cost += gross + trade.fee_vnd
    } else {
      const avg = lot.shares ? lot.cost / lot.shares : 0
      cash += gross - trade.fee_vnd
      realized += gross - trade.fee_vnd - avg * trade.shares
      lot.shares -= trade.shares
      lot.cost -= avg * trade.shares
    }
    lots.set(trade.symbol, lot)
  }
  const holdings: Holding[] = [...lots.entries()]
    .filter(([, lot]) => lot.shares > 0)
    .map(([symbol, lot]) => {
      const price = priceOf(symbol) || null
      const value = price ? price * lot.shares : null
      return {
        symbol,
        name: bySymbol.get(symbol)?.name ?? symbol,
        shares: lot.shares,
        avg_price_vnd: Math.round(lot.cost / lot.shares),
        cost_vnd: Math.round(lot.cost),
        price_vnd: price,
        value_vnd: value,
        pnl_vnd: value === null ? null : Math.round(value - lot.cost),
        pnl_pct: value === null ? null : ((value - lot.cost) / lot.cost) * 100,
        alerts: activeAlertsOf(symbol),
      }
    })
  const pricesOk = holdings.every((holding) => holding.value_vnd !== null)
  const holdingsValue = pricesOk ? holdings.reduce((sum, holding) => sum + (holding.value_vnd ?? 0), 0) : null
  const total = holdingsValue === null ? null : Math.round(cash + holdingsValue)
  return {
    deposited_vnd: deposited,
    cash_vnd: Math.round(cash),
    holdings,
    holdings_value_vnd: holdingsValue,
    total_value_vnd: total,
    pnl_vnd: total === null ? null : total - deposited,
    pnl_pct: total === null || !deposited ? null : ((total - deposited) / deposited) * 100,
    realized_pnl_vnd: Math.round(realized),
    prices_ok: pricesOk,
  }
}

const heldShares = (symbol: string) => buildPortfolio().holdings.find((holding) => holding.symbol === symbol)?.shares ?? 0

// 250 phiên nến ngày (bỏ thứ Bảy, Chủ nhật), đi lùi từ giá tham chiếu để phiên cuối đóng đúng tham chiếu.
function buildCandles(row: BoardRow): Candle[] {
  const random = seeded(hash(`${row.symbol}-candles`))
  const drift = (random() - 0.5) * 0.003
  const result: Candle[] = []
  let close = row.ref ?? 10_000
  const day = new Date(now)
  while (result.length < 250) {
    day.setUTCDate(day.getUTCDate() - 1)
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue
    const open = snap(close / (1 + drift + (random() - 0.5) * 0.045))
    const high = snap(Math.max(open, close) * (1 + random() * 0.012), 'ceil')
    const low = snap(Math.min(open, close) * (1 - random() * 0.012), 'floor')
    result.push({ day: day.toISOString().slice(0, 10), o: open, h: high, l: low, c: close, v: Math.round((row.volume ?? 1_000_000) * (0.4 + random() * 1.4)) })
    close = open
  }
  return result.reverse()
}

function buildDetail(row: BoardRow): SymbolDetail {
  const random = seeded(hash(`${row.symbol}-detail`))
  const candles = buildCandles(row)
  const closes = candles.map((candle) => candle.c)
  const average = (count: number) => closes.slice(-count).reduce((sum, value) => sum + value, 0) / count
  const back = (sessions: number) => ((closes[closes.length - 1] - closes[closes.length - 1 - sessions]) / closes[closes.length - 1 - sessions]) * 100
  const high20 = Math.max(...candles.slice(-20).map((candle) => candle.h))
  const isBank = row.sector === 'Ngân hàng'
  const price = row.price ?? 0
  const bots = buildBots()
  const total = row.fund_score
  // Vài mã chưa đủ lịch sử để thấy trạng thái thiếu số liệu kỹ thuật.
  const hasTechnical = random() > 0.15
  return {
    symbol: row.symbol,
    name: row.name,
    exchange: row.exchange,
    sector: row.sector,
    price: row.price,
    ref: row.ref,
    ceiling: row.ceiling,
    floor: row.floor,
    change_pct: row.change_pct,
    volume: row.volume,
    updated_at: epoch(2),
    bids: [0, 1, 2].map((step) => [price - step * tick(price), Math.round(10_000 + random() * 90_000)] as [number, number]),
    asks: [1, 2, 3].map((step) => [price + step * tick(price), Math.round(10_000 + random() * 90_000)] as [number, number]),
    technical: hasTechnical
      ? { vol_ratio: round(0.5 + random() * 2.2), rsi: round(25 + random() * 50, 1), ma20: Math.round(average(20)), ma50: Math.round(average(50)), high20, below_high_pct: round(((high20 - price) / high20) * 100, 1), avg_value_bn: round(20 + random() * 400, 1), foreign_net_bn: row.foreign_net_bn, score: round(random(), 2) }
      : null,
    fundamentals: {
      is_bank: isBank,
      period: 'Q3/2026',
      published: '2026-10-29',
      market_cap_bn: row.market_cap_bn,
      pe: row.pe,
      pb: row.pb,
      pe_own_median: row.pe ? round(row.pe * (0.8 + random() * 1.4)) : null,
      roe_pct: row.roe_pct,
      roa_pct: round(isBank ? 0.8 + random() * 1.5 : 2 + random() * 12),
      net_margin_pct: round(isBank ? 30 + random() * 20 : 3 + random() * 18),
      gross_margin_pct: isBank ? null : round(10 + random() * 30),
      debt_to_equity: isBank ? null : round(0.2 + random() * 1.5),
      dividend_yield_pct: random() < 0.25 ? null : round(random() * 6),
      revenue_growth_pct: round((random() - 0.35) * 50, 1),
      profit_growth_pct: round((random() - 0.4) * 60, 1),
      profit_growth_ttm_pct: round((random() - 0.35) * 40, 1),
      npl_pct: isBank ? round(0.6 + random() * 2.2) : null,
      nim_pct: isBank ? round(2.4 + random() * 2.6) : null,
      casa_pct: isBank ? round(8 + random() * 30) : null,
      broker_rating: random() < 0.2 ? null : random() < 0.7 ? 'BUY' : 'HOLD',
      broker_target: snap(price * (1.05 + random() * 0.35)),
      foreign_pct: round(random() * 49),
      fetched_at: epoch(30),
    },
    scores: total === null ? null : { value: round(Math.min(1, total + (random() - 0.5) * 0.4), 3), quality: round(Math.min(1, total + (random() - 0.5) * 0.4), 3), growth: round(Math.max(0, total + (random() - 0.5) * 0.4), 3), total, peers: isBank ? 18 : 100, peer_group: isBank ? 'Ngân hàng' : 'cả rổ' },
    profile: {
      '1 tháng (%)': round(back(22), 1),
      '3 tháng (%)': round(back(66), 1),
      '6 tháng (%)': round(back(132), 1),
      'độ biến động năm hóa (%)': round(18 + random() * 22, 1),
      'sụt sâu nhất 6 tháng (%)': -round(8 + random() * 28, 1),
      '3 tháng so với VN-Index (điểm %)': round(back(66) - 4.2, 1),
    },
    news: [
      { ts: epoch(90), title: `${row.symbol}: Kết quả kinh doanh quý 3 vượt kế hoạch (tin mẫu)`, summary: `Doanh thu và lợi nhuận quý 3 của ${row.name} cùng tăng so với cùng kỳ, ban lãnh đạo giữ nguyên kế hoạch cả năm.`, source: 'Tin mẫu', sentiment: 'tích cực', url: `https://example.com/tin/${row.symbol.toLowerCase()}-quy-3` },
      { ts: epoch(26 * 60), title: `${row.symbol}: Cổ đông lớn đăng ký bán bớt cổ phiếu (tin mẫu)`, summary: 'Giao dịch dự kiến thực hiện bằng thỏa thuận và khớp lệnh trong một tháng tới.', source: 'Tin mẫu', sentiment: 'tiêu cực', url: `https://example.com/tin/${row.symbol.toLowerCase()}-co-dong` },
      { ts: epoch(3 * 24 * 60), title: `${row.symbol}: Lịch họp đại hội cổ đông bất thường (tin mẫu)`, summary: null, source: 'Tin mẫu', sentiment: 'trung tính', url: `https://example.com/tin/${row.symbol.toLowerCase()}-dai-hoi` },
      { ts: epoch(5 * 24 * 60), title: `Nhóm ${row.sector.toLowerCase()} giao dịch sôi động (tin mẫu)`, summary: 'Dòng tiền quay lại nhóm ngành sau hai tuần đi ngang.', source: 'Tin mẫu', sentiment: '', url: null },
    ],
    verdicts: ['FRT', 'FPT'].includes(row.symbol)
      ? [
          { bot_id: 'claude', bot: 'Claude', ts: epoch(95), decision: 'buy', confidence: 0.6, reason: `${row.symbol} vượt đỉnh 20 phiên với khối lượng gấp 2,4 lần bình quân, khối ngoại mua ròng, giá đứng trên MA20 và MA50. RSI chưa quá mua.` },
          { bot_id: 'chuyen-gia', bot: 'Chuyên gia', ts: epoch(26 * 60), decision: 'skip', confidence: 0.55, reason: 'Định giá hợp lý nhưng tăng trưởng doanh thu quý gần nhất âm; chờ thêm báo cáo quý tới.' },
        ]
      : [],
    bot_views: BOT_INFO.map((info, index) => ({
      bot_id: info.id,
      bot: info.name,
      status: info.holds.some(([symbol]) => symbol === row.symbol) ? 'đang giữ' : index % 2 === 0 ? 'chưa đạt' : 'đang theo dõi',
      reasons: index % 2 === 0 ? ['giá chưa vượt đỉnh 20 phiên', 'khối lượng thấp hơn 1,5 lần bình quân'] : ['RSI chưa xuống dưới 35'],
    })),
    holders: bots.flatMap((bot) => bot.positions.filter((position) => position.symbol === row.symbol).map((position) => ({ bot_id: bot.id, bot: bot.name, shares: position.shares, avg_price: position.avg_price, pnl_pct: position.pnl_pct, sellable_at: position.sellable_at }))),
    candles,
    my: buildPortfolio().holdings.find((holding) => holding.symbol === row.symbol) ?? null,
    signals: signals.filter((item) => item.symbol === row.symbol).slice(0, 10),
    alerts: activeAlertsOf(row.symbol),
  }
}

// Giả cảnh dịch vụ bot hỏng hoặc chưa bật để xem thẻ trạng thái.
function outage() {
  const mode = localStorage.getItem('troly.mock.stock')
  if (mode === 'error') return { status: 'error', message: 'Chưa lấy được số liệu từ bot giả lập, thử lại sau ít phút.', data: null }
  if (mode === 'disabled') return { status: 'disabled', message: 'Chưa nối dịch vụ bot giả lập.', data: null }
  return null
}

interface TradeBody {
  symbol?: string
  side?: 'buy' | 'sell'
  shares?: number
  price_vnd?: number
  fee_vnd?: number
  traded_at?: string
  note?: string
}

// Ghi một lệnh vào sổ giả theo luật của máy chủ: phí mặc định, không bán quá số đang giữ.
function addTrade(body: TradeBody, signalId: number | null): Trade | string {
  const symbol = String(body.symbol ?? '').toUpperCase()
  const shares = Number(body.shares)
  const price = Number(body.price_vnd)
  if (!bySymbol.has(symbol)) return 'Mã này không thuộc rổ VN100.'
  if (!Number.isInteger(shares) || shares <= 0) return 'Số cổ phiếu phải là số nguyên dương.'
  if (!(price > 0)) return 'Giá phải lớn hơn 0.'
  const side = body.side === 'sell' ? 'sell' : 'buy'
  if (side === 'sell' && shares > heldShares(symbol)) return `Không bán được ${shares} cổ phiếu ${symbol}: sổ chỉ đang giữ ${heldShares(symbol)}.`
  const trade: Trade = {
    id: ++nextId,
    symbol,
    side,
    shares,
    price_vnd: price,
    fee_vnd: body.fee_vnd ?? Math.round(shares * price * (side === 'buy' ? 0.0015 : 0.0025)),
    traded_at: body.traded_at ?? new Date().toISOString(),
    signal_id: signalId,
    note: body.note ?? null,
  }
  trades.unshift(trade)
  // Bán hết một mã thì các mốc đang chờ của mã đó tự hủy.
  if (side === 'sell' && heldShares(symbol) === 0) {
    for (const alert of alerts) if (alert.status === 'active' && alert.symbol === symbol) alert.status = 'cancelled'
  }
  return trade
}

export const stockHandlers = [
  http.get(`${API}/stock/overview`, () => {
    const down = outage()
    if (down) return ok(down)
    const held = new Map(buildPortfolio().holdings.map((holding) => [holding.symbol, holding.shares]))
    const bots = buildBots()
    // Máy chủ cũ: chưa có totals, benchmark, series, realized, holdings_value, universe.
    const old = localStorage.getItem('troly.mock.stock') === 'old'
    return ok({
      status: 'ok',
      message: null,
      data: {
        index: { value: 1659.55, change_pct: 0.59 },
        session: { label: 'đang khớp lệnh liên tục', live: true, last_scan_at: epoch(1), ...(old ? {} : { universe: board.length }) },
        bots: old ? bots.map((bot) => ({ ...bot, series: undefined, realized: undefined, holdings_value: undefined })) : bots,
        ...(old ? {} : { totals: buildTotals(bots), benchmark: buildBenchmark() }),
        board: board.map((row) => ({ ...row, held_shares: held.get(row.symbol) ?? 0 })),
        portfolio: buildPortfolio(),
        new_signals: signals.filter((item) => item.status === 'new').length,
        active_alerts: checkAlerts().filter((alert) => alert.status === 'active').length,
      },
    })
  }),
  http.get(`${API}/stock/symbols/:symbol`, ({ params }) => {
    const down = outage()
    if (down) return ok(down)
    const row = bySymbol.get(String(params.symbol).toUpperCase())
    // Như máy chủ thật: mã ngoài rổ trả 200 kèm thẻ lỗi, không phải 404.
    if (!row) return ok({ status: 'error', message: `Mã ${String(params.symbol).toUpperCase()} không thuộc rổ VN100.`, data: null })
    return ok({ status: 'ok', message: null, data: buildDetail(row) })
  }),

  http.get(`${API}/stock/signals`, ({ request }) => {
    const status = new URL(request.url).searchParams.get('status') ?? 'new'
    return ok({ items: signals.filter((item) => status === 'all' || item.status === status) })
  }),
  http.post(`${API}/stock/signals/:id/follow`, async ({ params, request }) => {
    const item = signals.find((entry) => entry.id === Number(params.id))
    if (!item) return fail(404, 'NOT_FOUND', 'Không có tín hiệu này.')
    if (item.status !== 'new') return fail(409, 'CONFLICT', 'Tín hiệu này đã được quyết rồi, không quyết lại được.')
    const body = (await request.json()) as TradeBody & { create_alerts?: boolean }
    const trade = addTrade({ ...body, symbol: item.symbol, side: item.side }, item.id)
    if (typeof trade === 'string') return fail(400, 'VALIDATION_ERROR', trade)
    Object.assign(item, { status: 'followed', decided_at: new Date().toISOString(), trade_id: trade.id })
    // Tín hiệu mua có mốc bán của bot: đặt ba mốc canh giá tính trên giá khớp thật (create_alerts mặc định bật).
    const created: Alert[] = []
    if (item.side === 'buy' && item.guard && body.create_alerts !== false) {
      const price = trade.price_vnd
      created.push(
        addAlert(item.symbol, 'stop_loss', { price_vnd: Math.round(price * (1 + item.guard.stop_loss_pct / 100)), signal_id: item.id }),
        addAlert(item.symbol, 'take_profit', { price_vnd: Math.round(price * (1 + item.guard.take_profit_pct / 100)), signal_id: item.id }),
        addAlert(item.symbol, 'trailing', { start_price_vnd: Math.round(price * (1 + item.guard.trail_after_pct / 100)), trail_pct: item.guard.trailing_pct, signal_id: item.id }),
      )
    }
    return ok({ signal: item, trade, alerts: created })
  }),
  http.post(`${API}/stock/signals/:id/skip`, ({ params }) => {
    const item = signals.find((entry) => entry.id === Number(params.id))
    if (!item) return fail(404, 'NOT_FOUND', 'Không có tín hiệu này.')
    if (item.status !== 'new') return fail(409, 'CONFLICT', 'Tín hiệu này đã được quyết rồi, không quyết lại được.')
    Object.assign(item, { status: 'skipped', decided_at: new Date().toISOString() })
    return ok(item)
  }),

  http.get(`${API}/stock/alerts`, ({ request }) => {
    const query = new URL(request.url).searchParams
    const status = query.get('status') ?? 'active'
    const symbol = query.get('symbol')?.toUpperCase()
    const items = checkAlerts().filter((alert) => (status === 'all' || alert.status === status) && (!symbol || alert.symbol === symbol))
    return ok({ items: [...items].sort((a, b) => String(b.triggered_at ?? b.created_at).localeCompare(String(a.triggered_at ?? a.created_at))) })
  }),
  http.post(`${API}/stock/alerts`, async ({ request }) => {
    const body = (await request.json()) as { symbol?: string; kind?: AlertKind; price_vnd?: number; start_price_vnd?: number; trail_pct?: number; note?: string }
    const symbol = String(body.symbol ?? '').toUpperCase()
    if (!bySymbol.has(symbol)) return fail(400, 'VALIDATION_ERROR', `Mã ${symbol} không thuộc rổ VN100 nên không có giá để canh.`)
    if (body.kind === 'stop_loss' || body.kind === 'take_profit') {
      if (!(Number(body.price_vnd) > 0)) return fail(400, 'VALIDATION_ERROR', 'Giá của mốc phải lớn hơn 0.')
      return ok(addAlert(symbol, body.kind, { price_vnd: Math.round(Number(body.price_vnd)), note: body.note ?? null }), 201)
    }
    if (body.kind === 'trailing') {
      if (!(Number(body.start_price_vnd) > 0)) return fail(400, 'VALIDATION_ERROR', 'Giá bắt đầu bám phải lớn hơn 0.')
      const pct = Number(body.trail_pct)
      if (!(pct >= 1 && pct <= 50)) return fail(400, 'VALIDATION_ERROR', 'Phần trăm rơi từ đỉnh phải từ 1 đến 50.')
      return ok(addAlert(symbol, 'trailing', { start_price_vnd: Math.round(Number(body.start_price_vnd)), trail_pct: pct, note: body.note ?? null }), 201)
    }
    return fail(400, 'VALIDATION_ERROR', 'Loại mốc là stop_loss, take_profit hoặc trailing.')
  }),
  http.delete(`${API}/stock/alerts/:id`, ({ params }) => {
    const index = alerts.findIndex((alert) => alert.id === Number(params.id))
    if (index < 0) return fail(404, 'NOT_FOUND', 'Không có mốc canh giá này.')
    alerts.splice(index, 1)
    return ok({ deleted: Number(params.id) })
  }),

  http.get(`${API}/stock/portfolio`, () => {
    const portfolio = buildPortfolio()
    // Dịch vụ bot hỏng thì không có giá: giá trị và lời lỗ là null, số cổ phiếu và tiền mặt vẫn đúng.
    if (!outage()) return ok(portfolio)
    return ok({
      ...portfolio,
      holdings: portfolio.holdings.map((holding) => ({ ...holding, price_vnd: null, value_vnd: null, pnl_vnd: null, pnl_pct: null })),
      holdings_value_vnd: null,
      total_value_vnd: null,
      pnl_vnd: null,
      pnl_pct: null,
      prices_ok: false,
    })
  }),
  http.get(`${API}/stock/trades`, () => ok({ items: [...trades].sort((a, b) => String(b.traded_at).localeCompare(String(a.traded_at))) })),
  http.post(`${API}/stock/trades`, async ({ request }) => {
    const trade = addTrade((await request.json()) as TradeBody, null)
    return typeof trade === 'string' ? fail(400, 'VALIDATION_ERROR', trade) : ok(trade, 201)
  }),
  http.delete(`${API}/stock/trades/:id`, ({ params }) => {
    const index = trades.findIndex((trade) => trade.id === Number(params.id))
    if (index < 0) return fail(404, 'NOT_FOUND', 'Không có lệnh này.')
    trades.splice(index, 1)
    return ok({ deleted: Number(params.id) })
  }),
  http.get(`${API}/stock/cash`, () => ok({ items: [...cashEntries].sort((a, b) => String(b.happened_at).localeCompare(String(a.happened_at))) })),
  http.post(`${API}/stock/cash`, async ({ request }) => {
    const body = (await request.json()) as { kind?: 'deposit' | 'withdraw'; amount_vnd?: number; happened_at?: string; note?: string }
    if (!(Number(body.amount_vnd) > 0)) return fail(400, 'VALIDATION_ERROR', 'Số tiền phải lớn hơn 0.')
    const entry: Cash = { id: ++nextId, kind: body.kind === 'withdraw' ? 'withdraw' : 'deposit', amount_vnd: Number(body.amount_vnd), happened_at: body.happened_at ?? new Date().toISOString(), note: body.note ?? null }
    cashEntries.unshift(entry)
    return ok(entry, 201)
  }),
  http.delete(`${API}/stock/cash/:id`, ({ params }) => {
    const index = cashEntries.findIndex((entry) => entry.id === Number(params.id))
    if (index < 0) return fail(404, 'NOT_FOUND', 'Không có lần nạp, rút này.')
    cashEntries.splice(index, 1)
    return ok({ deleted: Number(params.id) })
  }),
]
