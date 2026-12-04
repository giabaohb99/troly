import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Briefcase, Landmark, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { CashDialog } from '@/modules/stock/components/cash-dialog'
import { Chip, Panel, Stat } from '@/modules/stock/components/stock-ui'
import { TradeDialog } from '@/modules/stock/components/trade-dialog'
import { useCashEntries, useDeleteCash, useDeleteTrade, usePortfolio, useTrades } from '@/modules/stock/hooks/use-stock'
import type { Cash, Holding, Trade } from '@/modules/stock/types/stock'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDateTime, formatDong, formatPrice, formatShares, formatSignedDong } from '@/modules/stock/utils/stock-format'
import { ErrorState } from '@/shared/components/error-state'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { cn } from '@/shared/utils/cn'

function HoldingRow({ holding }: { holding: Holding }) {
  const tone = TONE_TEXT[signTone(holding.pnl_vnd)]
  return (
    <Link to={`/chung-khoan/${holding.symbol}`} className="flex min-h-14 items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-bold">{holding.symbol}</p>
        <p className="truncate text-xs text-muted-foreground">
          {formatShares(holding.shares)} cổ phiếu, giá vốn {formatPrice(holding.avg_price_vnd)}
        </p>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p className="font-semibold">{holding.value_vnd === null ? `Vốn ${formatDong(holding.cost_vnd)}` : formatDong(holding.value_vnd)}</p>
        <p className={cn('text-xs', tone || 'text-muted-foreground')}>
          {holding.pnl_vnd === null ? 'Chưa có giá' : `${formatSignedDong(holding.pnl_vnd)} (${formatChangePct(holding.pnl_pct)})`}
        </p>
      </div>
    </Link>
  )
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-lg" aria-label={label} className="shrink-0 text-muted-foreground" onClick={onClick}>
      <Trash2 className="size-4" />
    </Button>
  )
}

function TradeRow({ trade, onDelete }: { trade: Trade; onDelete: () => void }) {
  const isBuy = trade.side === 'buy'
  return (
    <li className="flex min-h-14 items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm">
          <span className={cn('font-semibold', isBuy ? 'text-stock-up' : 'text-stock-down')}>{isBuy ? 'Mua' : 'Bán'}</span>
          <Link to={`/chung-khoan/${trade.symbol}`} className="font-bold">
            {trade.symbol}
          </Link>
          <span className="truncate tabular-nums">
            {formatShares(trade.shares)} x {formatPrice(trade.price_vnd)}
          </span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {formatDateTime(trade.traded_at)} · phí {formatDong(trade.fee_vnd)}
          {trade.signal_id ? ' · theo tín hiệu' : ''}
          {trade.note ? ` · ${trade.note}` : ''}
        </p>
      </div>
      <DeleteButton label={`Xóa lệnh ${isBuy ? 'mua' : 'bán'} ${trade.symbol}`} onClick={onDelete} />
    </li>
  )
}

function CashRow({ entry, onDelete }: { entry: Cash; onDelete: () => void }) {
  const deposit = entry.kind === 'deposit'
  const Icon = deposit ? ArrowDownToLine : ArrowUpFromLine
  return (
    <li className="flex min-h-14 items-center gap-2 py-2">
      <Icon className={cn('size-4 shrink-0', deposit ? 'text-stock-up' : 'text-stock-down')} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          {deposit ? 'Nạp' : 'Rút'} <span className="font-semibold tabular-nums">{formatDong(entry.amount_vnd)}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {formatDateTime(entry.happened_at)}
          {entry.note ? ` · ${entry.note}` : ''}
        </p>
      </div>
      <DeleteButton label={`Xóa lần ${deposit ? 'nạp' : 'rút'} ${formatDong(entry.amount_vnd)}`} onClick={onDelete} />
    </li>
  )
}

type Removing = { kind: 'trade'; item: Trade } | { kind: 'cash'; item: Cash }

// Lịch sử lệnh và nạp rút, xóa có hỏi lại.
function History() {
  const [view, setView] = useState<'trades' | 'cash'>('trades')
  const [removing, setRemoving] = useState<Removing | null>(null)
  const trades = useTrades()
  const cash = useCashEntries()
  const deleteTrade = useDeleteTrade()
  const deleteCash = useDeleteCash()
  const active = view === 'trades' ? trades : cash

  const confirmDelete = () => {
    if (!removing) return
    const done = { onSuccess: () => toast.success('Đã xóa khỏi sổ'), onError: (error: unknown) => toast.error(getErrorMessage(error)) }
    if (removing.kind === 'trade') deleteTrade.mutate(removing.item.id, done)
    else deleteCash.mutate(removing.item.id, done)
  }

  return (
    <Panel title="Lịch sử">
      <div className="flex gap-2">
        <Chip active={view === 'trades'} onClick={() => setView('trades')}>
          Lệnh{trades.data ? ` (${trades.data.length})` : ''}
        </Chip>
        <Chip active={view === 'cash'} onClick={() => setView('cash')}>
          Nạp rút{cash.data ? ` (${cash.data.length})` : ''}
        </Chip>
      </div>
      {active.isPending && <SkeletonList rows={3} />}
      {active.isError && <ErrorState error={active.error} onRetry={() => void active.refetch()} />}
      {view === 'trades' && trades.data && (
        <ul className="divide-y">
          {trades.data.length === 0 && <li className="py-3 text-sm text-muted-foreground">Chưa ghi lệnh nào.</li>}
          {trades.data.map((trade) => (
            <TradeRow key={trade.id} trade={trade} onDelete={() => setRemoving({ kind: 'trade', item: trade })} />
          ))}
        </ul>
      )}
      {view === 'cash' && cash.data && (
        <ul className="divide-y">
          {cash.data.length === 0 && <li className="py-3 text-sm text-muted-foreground">Chưa ghi lần nạp, rút nào.</li>}
          {cash.data.map((entry) => (
            <CashRow key={entry.id} entry={entry} onDelete={() => setRemoving({ kind: 'cash', item: entry })} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(value) => !value && setRemoving(null)}
        title={removing?.kind === 'cash' ? 'Xóa lần nạp, rút này?' : 'Xóa lệnh này?'}
        description={
          removing?.kind === 'trade'
            ? `${removing.item.side === 'buy' ? 'Mua' : 'Bán'} ${formatShares(removing.item.shares)} ${removing.item.symbol} giá ${formatDong(removing.item.price_vnd)}. Xóa khỏi sổ thì tiền mặt và danh mục tính lại, không lấy lại được.`
            : removing?.kind === 'cash'
              ? `${removing.item.kind === 'deposit' ? 'Nạp' : 'Rút'} ${formatDong(removing.item.amount_vnd)}. Xóa khỏi sổ thì tiền mặt tính lại, không lấy lại được.`
              : ''
        }
        onConfirm={confirmDelete}
      />
    </Panel>
  )
}

// Thẻ Danh mục: sổ thật của chủ tài khoản (lệnh tự đặt trên app công ty chứng khoán rồi ghi lại).
export function PortfolioTab() {
  const portfolio = usePortfolio()
  const [dialog, setDialog] = useState<{ kind: 'trade' | 'cash'; key: number } | null>(null)
  const data = portfolio.data

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Button className="h-10 flex-1" onClick={() => setDialog({ kind: 'trade', key: Date.now() })}>
          <Plus className="size-4" />
          Ghi lệnh
        </Button>
        <Button variant="secondary" className="h-10 flex-1" onClick={() => setDialog({ kind: 'cash', key: Date.now() })}>
          <Landmark className="size-4" />
          Ghi nạp, rút
        </Button>
      </div>

      {portfolio.isPending && <SkeletonList rows={3} />}
      {portfolio.isError && <ErrorState error={portfolio.error} onRetry={() => void portfolio.refetch()} />}

      {data && (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            {!data.prices_ok && (
              <p role="status" className="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                Chưa lấy được giá hiện tại nên chưa tính được giá trị và lời lỗ. Số cổ phiếu, giá vốn và tiền mặt vẫn đúng theo sổ.
              </p>
            )}
            <Panel title="Sổ thật" note="Lệnh tự đặt trên app công ty chứng khoán rồi ghi lại ở đây.">
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Stat label="Tổng giá trị" value={data.total_value_vnd === null ? 'Chưa có giá' : formatDong(data.total_value_vnd)} />
                <Stat
                  label="Lời lỗ"
                  tone={TONE_TEXT[signTone(data.pnl_vnd)]}
                  value={data.pnl_vnd === null ? 'Chưa có giá' : formatSignedDong(data.pnl_vnd)}
                  sub={data.pnl_pct === null ? undefined : formatChangePct(data.pnl_pct)}
                />
                <Stat label="Tiền mặt" value={formatDong(data.cash_vnd)} />
                <Stat label="Đã nạp (trừ rút)" value={formatDong(data.deposited_vnd)} />
                <Stat label="Giá trị cổ phiếu" value={data.holdings_value_vnd === null ? 'Chưa có giá' : formatDong(data.holdings_value_vnd)} />
                <Stat label="Lời lỗ đã chốt" tone={TONE_TEXT[signTone(data.realized_pnl_vnd)]} value={formatSignedDong(data.realized_pnl_vnd)} />
              </div>
            </Panel>
            <Panel title={`Đang giữ (${data.holdings.length})`}>
              {data.holdings.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Briefcase className="size-4 shrink-0" />
                  Chưa giữ mã nào. Ghi nạp tiền rồi ghi lệnh mua đã khớp để theo dõi.
                </p>
              ) : (
                <div className="-my-2 divide-y">
                  {data.holdings.map((holding) => (
                    <HoldingRow key={holding.symbol} holding={holding} />
                  ))}
                </div>
              )}
            </Panel>
          </div>
          <History />
        </div>
      )}

      {dialog?.kind === 'trade' && <TradeDialog key={dialog.key} open onOpenChange={(value) => !value && setDialog(null)} />}
      {dialog?.kind === 'cash' && <CashDialog key={dialog.key} open onOpenChange={(value) => !value && setDialog(null)} />}
    </div>
  )
}
