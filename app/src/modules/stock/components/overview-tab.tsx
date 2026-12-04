import { lazy, Suspense, useMemo, useState } from 'react'
import { BellRing, ChevronDown, ChevronRight, FlaskConical, Radio, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ChartBoundary } from '@/modules/stock/components/chart-boundary'
import { Panel, Stat } from '@/modules/stock/components/stock-ui'
import type { Bot, Overview } from '@/modules/stock/types/stock'
import { buildChartLines, hasChartData, isAwaitingSettlement, isPortfolioEmpty, mergePositions, resolveTotals, sortBotsByPnl } from '@/modules/stock/utils/overview'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDateTime, formatDong, formatPrice, formatShares, formatSignedDong } from '@/modules/stock/utils/stock-format'
import { Badge } from '@/shared/ui/badge'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

// Thư viện biểu đồ nạp chậm, không vào gói chính.
const EquityChart = lazy(() => import('@/modules/stock/components/equity-chart').then((m) => ({ default: m.EquityChart })))

// Thư viện biểu đồ coi mọi mốc thời gian là UTC: dời 7 giờ để trục hiện giờ Việt Nam.
const VN_OFFSET_SEC = 7 * 3600

export type OverviewTarget = 'tin-hieu' | 'danh-muc' | 'bot'

const toneOf = (value: number | null | undefined) => TONE_TEXT[signTone(value)]

// Hai nhãn nhỏ bấm được: số tín hiệu mới (sang thẻ Tín hiệu), số mốc đang canh (sang thẻ Danh mục).
function QuickLinks({ signals, alerts, onOpen }: { signals: number; alerts: number; onOpen: (tab: OverviewTarget) => void }) {
  const chip = 'flex min-h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-sm'
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={cn(chip, signals > 0 && 'border-primary text-primary')} onClick={() => onOpen('tin-hieu')}>
        <Radio className="size-4" />
        {signals > 0 ? `${signals} tín hiệu mới` : 'Chưa có tín hiệu mới'}
      </button>
      <button type="button" className={chip} onClick={() => onOpen('danh-muc')}>
        <BellRing className="size-4" />
        {alerts > 0 ? `Đang canh ${alerts} mốc giá` : 'Chưa đặt mốc canh giá'}
      </button>
    </div>
  )
}

// Hàng số lớn: tổng của mọi bot giả lập. Điện thoại xếp lưới 2 cột, màn rộng một hàng.
function BotTotalsPanel({ data }: { data: Overview }) {
  const totals = resolveTotals(data)
  const universe = data.session?.universe
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FlaskConical className="size-4 text-primary" />
        <h2 className="font-semibold">Bot giả lập (tiền giả lập)</h2>
        <span className="text-xs text-muted-foreground">Giá thật, không phải tài khoản thật{universe ? `. Đang theo dõi ${universe} mã.` : '.'}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-7">
        <div className="col-span-2 flex min-w-0 flex-col lg:col-span-1">
          <span className="text-xs text-muted-foreground">Tổng tài sản</span>
          <span className="truncate text-2xl font-bold tabular-nums lg:text-base lg:font-semibold">{formatDong(totals.equity)}</span>
          <span className="truncate text-xs text-muted-foreground">Vốn {formatDong(totals.start)}</span>
        </div>
        <Stat label="Lời lỗ" tone={toneOf(totals.pnl)} value={formatSignedDong(totals.pnl)} sub={<span className={toneOf(totals.pnl)}>{formatChangePct(totals.pnl_pct)}</span>} />
        <Stat label="Tiền mặt" value={formatDong(totals.cash)} />
        <Stat label="Cổ phiếu đang giữ" value={formatDong(totals.holdings_value)} />
        <Stat label="Số bot" value={`${totals.running}/${totals.bots}`} sub="đang chạy trên tổng" />
        <Stat label="Lệnh đang giữ" value={formatShares(totals.positions)} />
        <Stat label="Thắng, thua" value={`${totals.wins} thắng, ${totals.losses} thua`} sub={`${totals.closed} lệnh đã đóng`} />
      </div>
    </Panel>
  )
}

function EquityPanel({ data }: { data: Overview }) {
  const lines = useMemo(() => buildChartLines(data.bots, data.benchmark, VN_OFFSET_SEC), [data.bots, data.benchmark])
  return (
    <Panel title="Biến thiên tài sản (%)" note="Mỗi bot một đường, so với vốn ban đầu. Bấm tên ở chú giải để ẩn hoặc hiện một đường.">
      {hasChartData(lines) ? (
        <ChartBoundary>
          <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-secondary lg:h-80" aria-busy="true" aria-label="Đang tải biểu đồ" />}>
            <EquityChart lines={lines} />
          </Suspense>
        </ChartBoundary>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Chưa đủ dữ liệu để vẽ. Đường tài sản hiện dần sau vài lần bot quét giá; bot mới tạo cần ít nhất hai lần ghi nhận.</p>
      )}
    </Panel>
  )
}

// Các mã một bot đang giữ, hiện khi bấm mở dòng của bot.
function BotPositions({ bot }: { bot: Bot }) {
  // Giờ hàng về chỉ hiện khi lệnh chưa về; lấy giờ một lần lúc mở để không tính lại mỗi lần vẽ.
  const [now] = useState(() => Date.now())
  if (!bot.positions.length) return <p className="pb-3 text-sm text-muted-foreground">Bot chưa giữ mã nào.</p>
  return (
    <ul className="mb-2 divide-y rounded-xl bg-secondary/60 px-3">
      {bot.positions.map((position) => (
        <li key={position.symbol} className="flex items-center gap-3 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <Link to={`/chung-khoan/${position.symbol}`} className="font-bold underline-offset-4 hover:underline">
              {position.symbol}
            </Link>
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatShares(position.shares)} cổ, giá vốn {formatPrice(position.avg_price)}, giá hiện tại {formatPrice(position.price)}
            </p>
            {isAwaitingSettlement(position.sellable_at, now) && <p className="text-xs text-muted-foreground">Hàng về {formatDateTime(position.sellable_at)}</p>}
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className="font-medium">{formatDong(position.value_usd)}</p>
            <p className={cn('text-xs', toneOf(position.pnl_usd) || 'text-muted-foreground')}>
              {formatSignedDong(position.pnl_usd)} ({formatChangePct(position.pnl_pct)})
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}

const BOT_GRID = 'lg:grid lg:grid-cols-[minmax(0,2.2fr)_repeat(5,minmax(0,1fr))_1.5rem] lg:items-center lg:gap-3'

// Bảng Các bot: xếp theo phần trăm lời lỗ giảm dần; bấm một dòng để xem các mã bot đó đang giữ.
function BotsTable({ bots, onOpen }: { bots: Bot[]; onOpen: (tab: OverviewTarget) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const sorted = useMemo(() => sortBotsByPnl(bots), [bots])
  return (
    <Panel
      title={`Các bot (${bots.length})`}
      note="Xếp theo lời lỗ. Bấm một bot để xem các mã đang giữ."
      action={
        <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onOpen('bot')}>
          Luật bán
          <ChevronRight className="size-4" />
        </Button>
      }
    >
      {bots.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có bot giả lập nào đang chạy.</p>
      ) : (
        <div>
          <div className={cn('hidden border-b pb-2 text-xs text-muted-foreground', BOT_GRID)} aria-hidden="true">
            <span>Bot</span>
            <span className="text-right">Tài sản</span>
            <span className="text-right">Lời lỗ</span>
            <span className="text-right">Tiền mặt</span>
            <span className="text-right">Lệnh giữ</span>
            <span className="text-right">Thắng, thua</span>
            <span />
          </div>
          <ul className="divide-y">
            {sorted.map((bot) => {
              const expanded = open === bot.id
              const tone = toneOf(bot.pnl)
              const badges = (
                <>
                  {bot.uses_claude && <Badge variant="secondary">Có Claude</Badge>}
                  {bot.paused && <Badge variant="outline">Tạm dừng</Badge>}
                </>
              )
              return (
                <li key={bot.id}>
                  <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : bot.id)} className={cn('w-full py-2.5 text-left text-sm', BOT_GRID)}>
                    {/* Điện thoại: hai dòng gọn. */}
                    <span className="flex items-center gap-2 lg:hidden">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">{bot.name}</span>
                          {badges}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          Tiền mặt {formatDong(bot.cash)} · {bot.positions.length} lệnh đang giữ
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {bot.wins} thắng, {bot.losses} thua
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className={cn('block font-semibold', tone)}>{formatChangePct(bot.pnl_pct)}</span>
                        <span className="block text-xs text-muted-foreground">{formatDong(bot.equity)}</span>
                      </span>
                      <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                    </span>
                    {/* Màn rộng: một dòng theo cột. */}
                    <span className="hidden flex-wrap items-center gap-1.5 lg:flex">
                      <span className="font-semibold">{bot.name}</span>
                      {badges}
                    </span>
                    <span className="hidden text-right tabular-nums lg:block">{formatDong(bot.equity)}</span>
                    <span className={cn('hidden text-right font-semibold tabular-nums lg:block', tone)}>{formatChangePct(bot.pnl_pct)}</span>
                    <span className="hidden text-right tabular-nums lg:block">{formatDong(bot.cash)}</span>
                    <span className="hidden text-right tabular-nums lg:block">{bot.positions.length}</span>
                    <span className="hidden text-right tabular-nums lg:block">
                      {bot.wins} / {bot.losses}
                    </span>
                    <ChevronDown className={cn('hidden size-4 text-muted-foreground transition-transform lg:block', expanded && 'rotate-180')} />
                  </button>
                  {expanded && <BotPositions bot={bot} />}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Panel>
  )
}

// Bảng Mọi mã các bot đang giữ: gộp lệnh của mọi bot theo mã, có dòng tổng vốn và tổng giá trị.
function HeldSymbols({ bots }: { bots: Bot[] }) {
  const merged = useMemo(() => mergePositions(bots), [bots])
  return (
    <Panel title={`Mọi mã các bot đang giữ (${merged.rows.length})`} note="Vị thế giả lập, gộp theo mã.">
      {merged.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa bot nào giữ mã nào.</p>
      ) : (
        <div>
          <ul className="divide-y">
            {merged.rows.map((row) => (
              <li key={row.symbol} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <Link to={`/chung-khoan/${row.symbol}`} className="font-bold underline-offset-4 hover:underline">
                    {row.symbol}
                  </Link>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {row.holders.map((holder) => `${holder.name} ${formatShares(holder.shares)}`).join(' · ')}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-medium">{row.value === null ? `Vốn ${formatDong(row.cost)}` : formatDong(row.value)}</p>
                  <p className={cn('text-xs', toneOf(row.pnl) || 'text-muted-foreground')}>{row.pnl === null ? 'Chưa có giá' : `${formatSignedDong(row.pnl)} (${formatChangePct(row.pnl_pct)})`}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 border-t pt-2 text-sm font-semibold">
            <span className="min-w-0 flex-1">
              Tổng <span className="font-normal text-muted-foreground">vốn {formatDong(merged.cost)}</span>
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block">{merged.value === null ? 'Chưa đủ giá' : `Giá trị ${formatDong(merged.value)}`}</span>
              {merged.pnl !== null && (
                <span className={cn('block text-xs font-normal', toneOf(merged.pnl) || 'text-muted-foreground')}>
                  {formatSignedDong(merged.pnl)} ({formatChangePct(merged.pnl_pct)})
                </span>
              )}
            </span>
          </div>
        </div>
      )}
    </Panel>
  )
}

// Khối nhỏ sổ thật của chủ tài khoản, tách bạch với phần bot giả lập ở trên.
function MyPortfolio({ data, onOpen }: { data: Overview; onOpen: (tab: OverviewTarget) => void }) {
  const portfolio = data.portfolio
  const empty = isPortfolioEmpty(portfolio)
  return (
    <Panel className="border-primary/40">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Wallet className="size-4 text-primary" />
        <h2 className="font-semibold">Danh mục thật của tôi</h2>
        <span className="text-xs text-muted-foreground">Sổ tự ghi lệnh thật, không liên quan tiền của bot.</span>
      </div>
      {empty || !portfolio ? (
        <p className="text-sm text-muted-foreground">Chưa ghi gì vào sổ thật. Ghi lần nạp tiền đầu tiên để bắt đầu theo dõi danh mục của mình.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-3">
          <Stat label="Tổng giá trị" value={portfolio.total_value_vnd === null ? 'Chưa có giá' : formatDong(portfolio.total_value_vnd)} />
          <Stat label="Tiền mặt" value={formatDong(portfolio.cash_vnd)} />
          <Stat
            label="Lời lỗ"
            tone={toneOf(portfolio.pnl_vnd)}
            value={portfolio.pnl_vnd === null ? 'Chưa có giá' : formatSignedDong(portfolio.pnl_vnd)}
            sub={portfolio.pnl_pct === null ? undefined : <span className={toneOf(portfolio.pnl_vnd)}>{formatChangePct(portfolio.pnl_pct)}</span>}
          />
        </div>
      )}
      <Button variant={empty ? 'default' : 'secondary'} className="h-10 self-start" onClick={() => onOpen('danh-muc')}>
        {empty ? 'Ghi nạp tiền đầu tiên' : 'Mở Danh mục'}
        <ChevronRight className="size-4" />
      </Button>
    </Panel>
  )
}

// Thẻ Tổng quan: bức tranh chung của các bot giả lập (tổng tài sản, biến thiên, từng bot, mã đang giữ) và khối nhỏ sổ thật.
export function OverviewTab({ data, onOpen }: { data: Overview; onOpen: (tab: OverviewTarget) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <QuickLinks signals={data.new_signals ?? 0} alerts={data.active_alerts ?? 0} onOpen={onOpen} />
      <BotTotalsPanel data={data} />
      <EquityPanel data={data} />
      <BotsTable bots={data.bots} onOpen={onOpen} />
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <HeldSymbols bots={data.bots} />
        <MyPortfolio data={data} onOpen={onOpen} />
      </div>
    </div>
  )
}
