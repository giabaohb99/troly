import { FlaskConical } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Receipts } from '@/modules/stock/components/receipts'
import { Panel, Stat } from '@/modules/stock/components/stock-ui'
import type { Bot } from '@/modules/stock/types/stock'
import { guardLines } from '@/modules/stock/utils/levels'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDate, formatDong, formatPrice, formatShares, formatSignedDong } from '@/modules/stock/utils/stock-format'
import { EmptyState } from '@/shared/components/empty-state'
import { Badge } from '@/shared/ui/badge'
import { cn } from '@/shared/utils/cn'

function BotCard({ bot }: { bot: Bot }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{bot.name}</h2>
        {bot.uses_claude && <Badge variant="secondary">Có Claude nhận định</Badge>}
        {bot.paused && <Badge variant="outline">Đang tạm dừng</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{bot.description}</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        <Stat label="Tài sản" value={formatDong(bot.equity)} sub={`Vốn đầu ${formatDong(bot.start)}`} />
        <Stat label="Lời lỗ" tone={TONE_TEXT[signTone(bot.pnl)]} value={formatChangePct(bot.pnl_pct)} sub={formatSignedDong(bot.pnl)} />
        <Stat label="Thắng, thua" value={`${bot.wins} thắng, ${bot.losses} thua`} sub={`${bot.closed} lệnh đã đóng`} />
        <Stat label="Tiền mặt" value={formatDong(bot.cash)} />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground">LỆNH ĐANG GIỮ ({bot.positions.length})</p>
        {bot.positions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Bot chưa giữ mã nào.</p>
        ) : (
          <ul className="divide-y">
            {bot.positions.map((position) => (
              <li key={position.symbol}>
                <Link to={`/chung-khoan/${position.symbol}`} className="flex min-h-12 items-center gap-3 py-1.5 text-sm">
                  <span className="w-12 shrink-0 font-bold">{position.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {formatShares(position.shares)} cổ phiếu · Tổng vốn {formatDong(position.cost_usd)} · Giá vốn {formatPrice(position.avg_price)}
                    {position.sellable_at ? `, hàng về ${formatDate(position.sellable_at).slice(0, 5)}` : ''}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block font-medium">{formatPrice(position.price)}</span>
                    <span className={cn('block text-xs', TONE_TEXT[signTone(position.pnl_pct)] || 'text-muted-foreground')}>{formatChangePct(position.pnl_pct)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {bot.guard && (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">CÁC MỐC BÁN</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {guardLines(bot.guard).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <Receipts bots={[bot]} compact />
    </Panel>
  )
}

// Thẻ Bot: các bot giả lập đang chạy bằng tiền giả lập, giá thật.
export function BotsTab({ bots }: { bots: Bot[] }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-start gap-2 rounded-2xl border bg-card px-4 py-3 text-sm text-muted-foreground">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-primary" />
        Kết quả của bot không phải lời khuyên; mọi lệnh thật do người dùng tự quyết.
      </p>
      {bots.length === 0 ? (
        <EmptyState icon={FlaskConical} text="Chưa có bot nào đang chạy." />
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {bots.filter((bot) => !bot.exit_only).map((bot) => (
            <BotCard key={bot.id} bot={bot} />
          ))}
          {bots.some((bot) => bot.exit_only) && (
            <details className="lg:col-span-2">
              <summary className="cursor-pointer py-3 text-sm font-semibold">Bot ngừng mua và lịch sử lệnh</summary>
              <div className="grid gap-3 lg:grid-cols-2">
                {bots.filter((bot) => bot.exit_only).map((bot) => <BotCard key={bot.id} bot={bot} />)}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
