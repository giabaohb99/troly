import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, FlaskConical } from 'lucide-react'
import { ChartBoundary } from '@/modules/stock/components/chart-boundary'
import { Panel, Stat } from '@/modules/stock/components/stock-ui'
import type { BotTotals } from '@/modules/stock/types/stock'
import { hasChartData, sortBotsByPnl, type ChartLine } from '@/modules/stock/utils/overview'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatShares } from '@/modules/stock/utils/stock-format'
import { Badge } from '@/shared/ui/badge'
import { cn } from '@/shared/utils/cn'

// Ba khối dùng chung cho thẻ Tổng quan (chứng khoán, tiền đồng) và màn Tiền ảo (USD): hàng số lớn của mọi bot giả lập,
// biểu đồ biến thiên tài sản, bảng các bot bấm mở lệnh đang giữ. Cách viết tiền do nơi gọi đưa vào.

// Thư viện biểu đồ nạp chậm, không vào gói chính.
const EquityChart = lazy(() => import('@/modules/stock/components/equity-chart').then((m) => ({ default: m.EquityChart })))

export interface Money {
  plain: (value: number | null | undefined) => string
  signed: (value: number | null | undefined) => string
}

const toneOf = (value: number | null | undefined) => TONE_TEXT[signTone(value)]

// Hàng số lớn: tổng của mọi bot giả lập. Điện thoại xếp lưới 2 cột, màn rộng một hàng.
export function TotalsPanel({ title, note, totals, money, holdingsLabel }: { title: string; note?: string; totals: BotTotals; money: Money; holdingsLabel: string }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FlaskConical className="size-4 text-primary" />
        <h2 className="font-semibold">{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-7">
        <div className="col-span-2 flex min-w-0 flex-col lg:col-span-1">
          <span className="text-xs text-muted-foreground">Tổng tài sản</span>
          <span className="truncate text-2xl font-bold tabular-nums lg:text-base lg:font-semibold">{money.plain(totals.equity)}</span>
          <span className="truncate text-xs text-muted-foreground">Vốn {money.plain(totals.start)}</span>
        </div>
        <Stat label="Lời lỗ" tone={toneOf(totals.pnl)} value={money.signed(totals.pnl)} sub={<span className={toneOf(totals.pnl)}>{formatChangePct(totals.pnl_pct)}</span>} />
        <Stat label="Tiền mặt" value={money.plain(totals.cash)} />
        <Stat label={holdingsLabel} value={money.plain(totals.holdings_value)} />
        <Stat label="Số bot" value={`${totals.running}/${totals.bots}`} sub="đang chạy trên tổng" />
        <Stat label="Lệnh đang giữ" value={formatShares(totals.positions)} />
        <Stat label="Thắng, thua" value={`${totals.wins} thắng, ${totals.losses} thua`} sub={`${totals.closed} lệnh đã đóng`} />
      </div>
    </Panel>
  )
}

// Biểu đồ Biến thiên tài sản (%); chưa bot nào đủ hai điểm thì hiện câu giải thích thay biểu đồ trống.
export function EquityPanel({ lines }: { lines: ChartLine[] }) {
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

export interface SummaryBot {
  exit_only?: boolean
  id: string
  name: string
  paused: boolean
  uses_claude: boolean
  cash: number
  equity: number
  pnl: number
  pnl_pct: number
  wins: number
  losses: number
  positions: unknown[]
}

interface BotsTableProps<T extends SummaryBot> {
  bots: T[]
  money: Money
  note: string
  action?: ReactNode
  // Cột thêm ở màn rộng (bên phải cột Thắng, thua) và dòng chữ thêm ở điện thoại.
  extraColumns?: { label: string; render: (bot: T) => ReactNode }[]
  mobileExtra?: (bot: T) => string | null
  // Nội dung hiện ra khi bấm mở một bot (các lệnh đang giữ).
  renderOpen: (bot: T) => ReactNode
}

// Bảng Các bot: xếp theo phần trăm lời lỗ giảm dần; bấm một dòng để xem bot đó đang giữ gì.
export function BotsTable<T extends SummaryBot>({ bots, money, note, action, extraColumns = [], mobileExtra, renderOpen }: BotsTableProps<T>) {
  const [open, setOpen] = useState<string | null>(null)
  const [showOld, setShowOld] = useState(false)
  const retired = bots.filter((bot) => bot.exit_only).length
  const sorted = useMemo(() => sortBotsByPnl(bots).filter((bot) => showOld || !bot.exit_only), [bots, showOld])
  // Lưới cột chỉ có hiệu lực ở màn rộng (lg:grid); điện thoại xếp khối nên kiểu này không ảnh hưởng.
  const grid = { gridTemplateColumns: `minmax(0,2.2fr) repeat(${5 + extraColumns.length}, minmax(0,1fr)) 1.5rem` }
  const gridClass = 'lg:grid lg:items-center lg:gap-3'
  return (
    <Panel title={`Các bot (${bots.length})`} note={note} action={action}>
      {bots.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có bot nào đang chạy.</p>
      ) : (
        <div>
          <div className={cn('hidden border-b pb-2 text-xs text-muted-foreground', gridClass)} style={grid} aria-hidden="true">
            <span>Bot</span>
            <span className="text-right">Tài sản</span>
            <span className="text-right">Lời lỗ</span>
            <span className="text-right">Tiền mặt</span>
            <span className="text-right">Lệnh giữ</span>
            <span className="text-right">Thắng, thua</span>
            {extraColumns.map((column) => (
              <span key={column.label} className="text-right">
                {column.label}
              </span>
            ))}
            <span />
          </div>
          <ul className="divide-y">
            {sorted.map((bot) => {
              const expanded = open === bot.id
              const tone = toneOf(bot.pnl)
              const extra = mobileExtra?.(bot)
              const badges = (
                <>
                  {bot.uses_claude && <Badge variant="secondary">Có Claude</Badge>}
                  {bot.exit_only && !bot.paused && <Badge variant="outline">Chỉ canh bán</Badge>}
                  {bot.paused && <Badge variant="outline">Tạm dừng</Badge>}
                </>
              )
              return (
                <li key={bot.id}>
                  <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : bot.id)} className={cn('w-full py-2.5 text-left text-sm', gridClass)} style={grid}>
                    {/* Điện thoại: vài dòng gọn. */}
                    <span className="flex items-center gap-2 lg:hidden">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">{bot.name}</span>
                          {badges}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          Tiền mặt {money.plain(bot.cash)} · {bot.positions.length} lệnh đang giữ
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {bot.wins} thắng, {bot.losses} thua
                          {extra ? ` · ${extra}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className={cn('block font-semibold', tone)}>{formatChangePct(bot.pnl_pct)}</span>
                        <span className="block text-xs text-muted-foreground">{money.plain(bot.equity)}</span>
                      </span>
                      <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                    </span>
                    {/* Màn rộng: một dòng theo cột. */}
                    <span className="hidden flex-wrap items-center gap-1.5 lg:flex">
                      <span className="font-semibold">{bot.name}</span>
                      {badges}
                    </span>
                    <span className="hidden text-right tabular-nums lg:block">{money.plain(bot.equity)}</span>
                    <span className={cn('hidden text-right font-semibold tabular-nums lg:block', tone)}>{formatChangePct(bot.pnl_pct)}</span>
                    <span className="hidden text-right tabular-nums lg:block">{money.plain(bot.cash)}</span>
                    <span className="hidden text-right tabular-nums lg:block">{bot.positions.length}</span>
                    <span className="hidden text-right tabular-nums lg:block">
                      {bot.wins} / {bot.losses}
                    </span>
                    {extraColumns.map((column) => (
                      <span key={column.label} className="hidden text-right tabular-nums lg:block">
                        {column.render(bot)}
                      </span>
                    ))}
                    <ChevronDown className={cn('hidden size-4 text-muted-foreground transition-transform lg:block', expanded && 'rotate-180')} />
                  </button>
                  {expanded && renderOpen(bot)}
                </li>
              )
            })}
          </ul>
          {retired > 0 && (
            <button type="button" aria-expanded={showOld} className="w-full border-t py-3 text-sm font-medium text-primary" onClick={() => setShowOld(!showOld)}>
              {showOld ? 'Thu gọn' : 'Xem'} {retired} bot ngừng mua · {bots.filter((bot) => bot.exit_only).reduce((n, bot) => n + bot.positions.length, 0)} vị thế còn giữ
            </button>
          )}
        </div>
      )}
    </Panel>
  )
}
