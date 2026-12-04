import { useState } from 'react'
import { Bot, CircleCheck, CircleSlash, Clock, Loader2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { SimNote } from '@/modules/stock/components/stock-ui'
import { TradeDialog } from '@/modules/stock/components/trade-dialog'
import { useSkipSignal } from '@/modules/stock/hooks/use-stock'
import type { Signal } from '@/modules/stock/types/stock'
import { askPath, signalQuestion } from '@/modules/stock/utils/ask'
import { signalLevelLines } from '@/modules/stock/utils/levels'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatDateTime, formatDong, formatShares, formatSignedDong } from '@/modules/stock/utils/stock-format'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

const DECIDED = {
  followed: { icon: CircleCheck, text: 'Đã làm theo', tone: 'text-primary' },
  skipped: { icon: CircleSlash, text: 'Đã bỏ qua', tone: 'text-muted-foreground' },
  expired: { icon: Clock, text: 'Hết hạn', tone: 'text-muted-foreground' },
} as const

// Thẻ một tín hiệu: lệnh bot giả lập vừa đặt, thuật lại trung tính; người dùng tự quyết có làm theo không.
export function SignalCard({ signal }: { signal: Signal }) {
  const navigate = useNavigate()
  const skip = useSkipSignal()
  const [following, setFollowing] = useState<number | null>(null)
  const isBuy = signal.side === 'buy'
  const levels = isBuy ? signalLevelLines(signal) : []
  const decided = signal.status === 'new' ? null : DECIDED[signal.status]

  const handleSkip = () =>
    skip.mutate(signal.id, {
      onSuccess: () => toast.success(`Đã bỏ qua tín hiệu ${signal.symbol}`),
      onError: (error) => toast.error(getErrorMessage(error)),
    })

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4" aria-label={`Tín hiệu ${isBuy ? 'mua' : 'bán'} ${signal.symbol} của bot ${signal.bot_name}`}>
      <header className="flex items-center gap-2">
        <span className={cn('rounded-md px-2 py-0.5 text-xs font-bold tracking-wide', isBuy ? 'bg-stock-up/15 text-stock-up' : 'bg-stock-down/15 text-stock-down')}>{isBuy ? 'MUA' : 'BÁN'}</span>
        <Link to={`/chung-khoan/${signal.symbol}`} className="text-lg leading-none font-bold underline-offset-4 hover:underline">
          {signal.symbol}
        </Link>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatDateTime(signal.traded_at)}</span>
      </header>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Bot className="size-4 shrink-0" />
        <span className="min-w-0 truncate">
          Bot giả lập <span className="font-medium text-foreground">{signal.bot_name}</span>
        </span>
      </p>
      <dl className="grid grid-cols-3 gap-2 rounded-xl bg-secondary px-3 py-2 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Số cổ phiếu</dt>
          <dd className="truncate font-semibold tabular-nums">{signal.shares ? formatShares(signal.shares) : 'Chưa rõ'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Giá</dt>
          <dd className="truncate font-semibold tabular-nums">{signal.price_vnd ? formatDong(signal.price_vnd) : 'Chưa rõ'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Giá trị</dt>
          <dd className="truncate font-semibold tabular-nums">{formatDong(signal.amount_vnd)}</dd>
        </div>
      </dl>
      {!isBuy && typeof signal.pnl_vnd === 'number' && (
        <p className="text-sm">
          <span className="text-muted-foreground">{signal.pnl_vnd > 0 ? 'Bot lãi ' : signal.pnl_vnd < 0 ? 'Bot lỗ ' : 'Bot hòa vốn '}</span>
          <span className={cn('font-semibold tabular-nums', TONE_TEXT[signTone(signal.pnl_vnd)])}>{formatSignedDong(signal.pnl_vnd)}</span>
          <span className="text-muted-foreground"> (tiền giả lập)</span>
        </p>
      )}
      {signal.reason && (
        <p className="text-sm">
          <span className="text-muted-foreground">Lý do của bot: </span>
          {signal.reason}
        </p>
      )}
      {levels.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">CÁC MỐC BÁN CỦA BOT</p>
          <dl className="flex flex-col gap-1 text-sm">
            {levels.map((line) => (
              <div key={line.label} className="flex justify-between gap-3">
                <dt className="shrink-0 text-muted-foreground">{line.label}</dt>
                <dd className="min-w-0 text-right tabular-nums">{line.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <SimNote />
      {decided ? (
        <div className="flex items-center gap-2">
          <p className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium', decided.tone)}>
            <decided.icon className="size-4 shrink-0" />
            <span className="truncate">
              {decided.text}
              {signal.decided_at ? ` lúc ${formatDateTime(signal.decided_at)}` : ''}
            </span>
          </p>
          <Button variant="outline" size="sm" onClick={() => navigate(askPath(signalQuestion(signal)))}>
            Hỏi thêm
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button className="h-10 flex-1" onClick={() => setFollowing(Date.now())}>
            Đã làm theo
          </Button>
          <Button variant="secondary" className="h-10" disabled={skip.isPending} onClick={handleSkip}>
            {skip.isPending && <Loader2 className="size-4 animate-spin" />}
            Bỏ qua
          </Button>
          <Button variant="outline" className="h-10" onClick={() => navigate(askPath(signalQuestion(signal)))}>
            Hỏi thêm
          </Button>
        </div>
      )}
      {following !== null && <TradeDialog key={following} open signal={signal} onOpenChange={(value) => !value && setFollowing(null)} />}
    </article>
  )
}
