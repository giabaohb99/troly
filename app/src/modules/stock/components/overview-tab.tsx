import { useMemo, useState } from 'react'
import { BellRing, ChevronRight, Radio, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BotsTable, EquityPanel, TotalsPanel, type Money } from '@/modules/stock/components/bot-summary'
import { Receipts } from '@/modules/stock/components/receipts'
import { Panel, Stat } from '@/modules/stock/components/stock-ui'
import type { Bot, Overview } from '@/modules/stock/types/stock'
import { buildChartLines, isAwaitingSettlement, isPortfolioEmpty, mergePositions, resolveTotals } from '@/modules/stock/utils/overview'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDateTime, formatDong, formatPrice, formatShares, formatSignedDong } from '@/modules/stock/utils/stock-format'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

// Thư viện biểu đồ coi mọi mốc thời gian là UTC: dời 7 giờ để trục hiện giờ Việt Nam.
const VN_OFFSET_SEC = 7 * 3600

// Bot chứng khoán dùng tiền đồng.
const DONG: Money = { plain: formatDong, signed: formatSignedDong }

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
              {formatShares(position.shares)} cổ · Tổng vốn {formatDong(position.cost_usd)} · Giá vốn {formatPrice(position.avg_price)}, giá hiện tại {formatPrice(position.price)}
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

// Bảng Mọi mã các bot đang giữ: gộp lệnh của mọi bot theo mã, có dòng tổng vốn và tổng giá trị.
function HeldSymbols({ bots }: { bots: Bot[] }) {
  const merged = useMemo(() => mergePositions(bots), [bots])
  return (
    <Panel title={`Mọi mã các bot đang giữ (${merged.rows.length})`} note="Gộp theo mã.">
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
  const universe = data.session?.universe
  const lines = useMemo(() => buildChartLines(data.bots.filter((bot) => !bot.exit_only), data.benchmark, VN_OFFSET_SEC), [data.bots, data.benchmark])
  return (
    <div className="flex flex-col gap-3">
      <QuickLinks signals={data.new_signals ?? 0} alerts={data.active_alerts ?? 0} onOpen={onOpen} />
      <TotalsPanel
        title="Tổng các bot"
        note={data.bots.some((bot) => bot.exit_only) ? "Gồm cả vốn của bot ngừng mua. Biểu đồ chỉ hiện nhóm được mở lệnh mới." : universe ? `Đang theo dõi ${universe} mã.` : undefined}
        totals={resolveTotals(data)}
        money={DONG}
        holdingsLabel="Cổ phiếu đang giữ"
      />
      <Receipts bots={data.bots} />
      <EquityPanel lines={lines} />
      <BotsTable
        bots={data.bots}
        money={DONG}
        note="Xếp theo lời lỗ. Bấm một bot để xem các mã đang giữ."
        action={
          <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onOpen('bot')}>
            Luật bán
            <ChevronRight className="size-4" />
          </Button>
        }
        renderOpen={(bot) => <BotPositions bot={bot} />}
      />
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <HeldSymbols bots={data.bots} />
        <MyPortfolio data={data} onOpen={onOpen} />
      </div>
    </div>
  )
}
