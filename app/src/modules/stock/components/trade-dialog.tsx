import { useRef, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, getErrorMessage } from '@/core/api/api-error'
import { useCreateTrade, useFollowSignal } from '@/modules/stock/hooks/use-stock'
import type { Side, Signal } from '@/modules/stock/types/stock'
import { ALERT_NOTE, botAlertLines } from '@/modules/stock/utils/alerts'
import { formatDong, formatShares } from '@/modules/stock/utils/stock-format'
import { estimateFee, FEE_HINT, parsePrice, parseShares, PRICE_HINT, priceToInput, readTradeForm, toLocalInput } from '@/modules/stock/utils/trade-form'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { cn } from '@/shared/utils/cn'

interface TradeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Có tín hiệu: hộp Đã làm theo, mã và chiều mua bán theo tín hiệu, số và giá điền sẵn.
  signal?: Signal | null
  // Ghi tay từ trang một mã: điền sẵn mã và giá hiện tại.
  symbol?: string
  price?: number | null
  side?: Side
}

const SIDE_LABEL: Record<Side, string> = { buy: 'Mua', sell: 'Bán' }

// Hộp ghi một lệnh thật đã khớp vào sổ danh mục. Trợ lý chỉ ghi sổ, không đặt lệnh.
// Mỗi lần mở dựng lại từ đầu (key ở chỗ gọi) nên không cần đồng bộ state.
export function TradeDialog({ open, onOpenChange, signal = null, symbol, price, side: initialSide }: TradeDialogProps) {
  const follow = useFollowSignal()
  const create = useCreateTrade()
  const [symbolText, setSymbolText] = useState(signal?.symbol ?? symbol ?? '')
  const [side, setSide] = useState<Side>(signal?.side ?? initialSide ?? 'buy')
  const [sharesText, setSharesText] = useState(signal?.shares ? String(signal.shares) : '')
  const startPrice = signal ? signal.price_vnd : price
  const [priceText, setPriceText] = useState(startPrice ? priceToInput(startPrice) : '')
  const [feeText, setFeeText] = useState('')
  const [tradedAt, setTradedAt] = useState(() => toLocalInput(new Date()))
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  // Tín hiệu mua có mốc bán của bot: mặc định đặt luôn ba mốc canh giá tính trên giá khớp thật.
  const guard = signal?.side === 'buy' ? signal.guard : null
  const [withAlerts, setWithAlerts] = useState(true)
  const savingRef = useRef(false)
  const pending = follow.isPending || create.isPending

  const shares = parseShares(sharesText)
  const priceVnd = parsePrice(priceText)
  const value = shares && priceVnd ? shares * priceVnd : null

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    const result = readTradeForm({ symbol: symbolText, side, sharesText, priceText, feeText, tradedAt, note })
    if (!result.ok) {
      setError(result.error)
      return
    }
    savingRef.current = true
    setError('')
    try {
      const { symbol: savedSymbol, side: savedSide, ...rest } = result.input
      let alertCount = 0
      if (signal) {
        const done = await follow.mutateAsync({ id: signal.id, input: guard ? { ...rest, create_alerts: withAlerts } : rest })
        alertCount = done.alerts?.length ?? 0
      } else await create.mutateAsync(result.input)
      toast.success(`Đã ghi lệnh ${SIDE_LABEL[savedSide].toLowerCase()} ${formatShares(rest.shares)} ${savedSymbol} vào sổ${alertCount ? `, đặt ${alertCount} mốc canh giá` : ''}`)
      onOpenChange(false)
    } catch (err) {
      // Tín hiệu đã được quyết ở nơi khác (409): thẻ sẽ tải lại và hộp này mất theo, nên báo bằng toast rồi đóng.
      if (signal && err instanceof ApiError && err.status === 409) {
        toast.error(getErrorMessage(err))
        onOpenChange(false)
      } else setError(getErrorMessage(err))
    } finally {
      savingRef.current = false
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{signal ? `Đã làm theo: ${SIDE_LABEL[signal.side].toLowerCase()} ${signal.symbol}` : 'Ghi lệnh'}</DialogTitle>
          <DialogDescription>
            {signal
              ? 'Nhập số cổ phiếu và giá đã khớp thật trên app công ty chứng khoán. Trợ lý chỉ ghi vào sổ, không đặt lệnh.'
              : 'Ghi lại lệnh đã khớp thật trên app công ty chứng khoán. Trợ lý chỉ ghi vào sổ, không đặt lệnh.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {!signal && (
            <>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Chiều lệnh">
                {(['buy', 'sell'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={side === item}
                    onClick={() => setSide(item)}
                    className={cn('rounded-xl border py-2 text-sm', side === item && 'border-primary bg-primary/15 text-primary')}
                  >
                    {SIDE_LABEL[item]}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="trade-symbol">Mã cổ phiếu</Label>
                <Input
                  id="trade-symbol"
                  value={symbolText}
                  onChange={(e) => setSymbolText(e.target.value.toUpperCase())}
                  placeholder="FPT"
                  maxLength={10}
                  autoCapitalize="characters"
                  autoComplete="off"
                  required
                />
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="trade-shares">Số cổ phiếu</Label>
              <Input id="trade-shares" inputMode="numeric" autoComplete="off" value={sharesText} onChange={(e) => setSharesText(e.target.value)} placeholder="100" required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="trade-price">Giá khớp (đ)</Label>
              <Input
                id="trade-price"
                inputMode="decimal"
                autoComplete="off"
                value={priceText}
                onChange={(e) => setPriceText(e.target.value)}
                placeholder="46.8"
                aria-describedby="trade-price-hint"
                required
              />
            </div>
          </div>
          <p id="trade-price-hint" className="-mt-2 text-xs text-muted-foreground">
            {PRICE_HINT}
          </p>
          {value !== null && shares && priceVnd && (
            <p className="-mt-2 text-xs text-muted-foreground" data-testid="trade-preview">
              {formatShares(shares)} cổ phiếu x {formatDong(priceVnd)} = {formatDong(value)}. Phí ước tính {formatDong(estimateFee(side, shares, priceVnd))}.
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="trade-fee">Phí và thuế (đ)</Label>
            <Input id="trade-fee" inputMode="decimal" autoComplete="off" value={feeText} onChange={(e) => setFeeText(e.target.value)} placeholder="Tự tính" />
            <p className="text-xs text-muted-foreground">{FEE_HINT[side]}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="trade-at">Thời điểm khớp</Label>
            <Input id="trade-at" type="datetime-local" value={tradedAt} onChange={(e) => setTradedAt(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="trade-note">Ghi chú</Label>
            <Input id="trade-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </div>
          {guard && (
            <div className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex min-h-9 items-center gap-3">
                <input id="trade-alerts" type="checkbox" className="size-5 shrink-0 accent-primary" checked={withAlerts} onChange={(e) => setWithAlerts(e.target.checked)} />
                <Label htmlFor="trade-alerts">Đặt mốc canh giá theo mốc bán của bot</Label>
              </div>
              {withAlerts && (
                <>
                  {priceVnd ? (
                    <dl className="flex flex-col gap-1 text-sm" data-testid="trade-alert-levels">
                      {botAlertLines(priceVnd, guard).map((line) => (
                        <div key={line.label} className="flex justify-between gap-3">
                          <dt className="shrink-0 text-muted-foreground">{line.label}</dt>
                          <dd className="min-w-0 text-right tabular-nums">{line.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="text-sm text-muted-foreground">Nhập giá khớp để thấy ba mốc.</p>
                  )}
                  <p className="text-xs text-muted-foreground">Ba mốc tính trên giá khớp ở trên. {ALERT_NOTE}</p>
                </>
              )}
            </div>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="ml-auto" disabled={pending}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Ghi vào sổ
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
