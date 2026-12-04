import { useRef, useState, type FormEvent } from 'react'
import { BellRing, Info, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { useAlerts, useCreateAlert, useDeleteAlert } from '@/modules/stock/hooks/use-stock'
import type { Alert, AlertKind } from '@/modules/stock/types/stock'
import { ALERT_HELP, ALERT_KINDS, ALERT_LABEL, ALERT_NOTE, alertText, compareText, findAlert, immediateNote, parsePct, readAlertForm, trailingTrigger } from '@/modules/stock/utils/alerts'
import { formatDong, formatPrice, formatRatio } from '@/modules/stock/utils/stock-format'
import { parsePrice, PRICE_HINT, priceToInput } from '@/modules/stock/utils/trade-form'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { cn } from '@/shared/utils/cn'

// Câu nhắc phải có ở mọi chỗ đặt mốc: trợ lý chỉ báo, không tự bán.
export function AlertNote({ className }: { className?: string }) {
  return (
    <p role="note" className={cn('flex items-start gap-2 rounded-xl border bg-secondary/60 px-3 py-2 text-xs text-muted-foreground', className)}>
      <Info className="mt-0.5 size-3.5 shrink-0" />
      {ALERT_NOTE}
    </p>
  )
}

interface SectionProps {
  symbol: string
  kind: AlertKind
  current: Alert | null
  price: number | null
  avgPrice: number | null
}

// Một loại mốc: mốc đang có (kèm nút hủy), ô nhập, phần trăm so với giá hiện tại và giá vốn ngay khi gõ, nút lưu.
function AlertSection({ symbol, kind, current, price, avgPrice }: SectionProps) {
  const create = useCreateAlert()
  const remove = useDeleteAlert()
  const startLevel = kind === 'trailing' ? current?.start_price_vnd : current?.price_vnd
  const [priceText, setPriceText] = useState(startLevel ? priceToInput(startLevel) : '')
  const [pctText, setPctText] = useState(current?.trail_pct ? formatRatio(current.trail_pct, 1) : '')
  const [error, setError] = useState('')
  const savingRef = useRef(false)
  const label = ALERT_LABEL[kind]
  const level = parsePrice(priceText)
  const pct = kind === 'trailing' ? parsePct(pctText) : null
  const compare = compareText(level, price, avgPrice)
  // Mốc đang có mà chưa sửa gì thì không nhắc lại chuyện sẽ báo ngay.
  const soon = current && level === startLevel ? null : immediateNote(kind, level, price)
  const priceId = `alert-${kind}-price`

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    const result = readAlertForm(symbol, kind, { priceText, pctText })
    if (!result.ok) {
      setError(result.error)
      return
    }
    savingRef.current = true
    setError('')
    try {
      await create.mutateAsync(result.input)
      toast.success(`Đã đặt mốc ${label.toLowerCase()} cho ${symbol}`)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      savingRef.current = false
    }
  }

  const handleCancel = () => {
    if (!current) return
    remove.mutate(current.id, {
      onSuccess: () => toast.success(`Đã hủy mốc ${label.toLowerCase()} của ${symbol}`),
      onError: (err) => toast.error(getErrorMessage(err)),
    })
  }

  return (
    <section className="flex flex-col gap-2 rounded-xl border p-3" aria-label={`Mốc ${label.toLowerCase()}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{label}</h3>
        {current && (
          <span className="flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
            <BellRing className="size-3" />
            Đang canh
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{ALERT_HELP[kind]}</p>
      {current && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
          <span className="min-w-0 tabular-nums">
            {alertText(current)}
            {kind === 'trailing' && current.trigger_price_vnd && current.peak_price_vnd ? ` (đỉnh ${formatPrice(current.peak_price_vnd)}, rơi ${formatRatio(current.trail_pct, 1)}%)` : ''}
          </span>
          <Button type="button" variant="ghost" size="sm" className="shrink-0 text-destructive" disabled={remove.isPending} onClick={handleCancel}>
            {remove.isPending && <Loader2 className="size-4 animate-spin" />}
            Hủy mốc
          </Button>
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor={priceId}>{kind === 'trailing' ? 'Giá bắt đầu bám (đ)' : `Giá ${label.toLowerCase()} (đ)`}</Label>
            <Input id={priceId} inputMode="decimal" autoComplete="off" value={priceText} onChange={(e) => setPriceText(e.target.value)} placeholder="46.8" />
          </div>
          {kind === 'trailing' && (
            <div className="flex w-24 shrink-0 flex-col gap-1.5">
              <Label htmlFor="alert-trailing-pct">Rơi (%)</Label>
              <Input id="alert-trailing-pct" inputMode="decimal" autoComplete="off" value={pctText} onChange={(e) => setPctText(e.target.value)} placeholder="8" />
            </div>
          )}
          {/* Bám đỉnh có hai ô nên nút lưu xuống dòng riêng cho vừa màn hẹp. */}
          <Button type="submit" variant={current ? 'secondary' : 'default'} className={cn('shrink-0', kind === 'trailing' && 'w-full')} disabled={create.isPending}>
            {create.isPending && <Loader2 className="size-4 animate-spin" />}
            {current ? 'Đổi mốc' : 'Lưu mốc'}
          </Button>
        </div>
        {level !== null && (
          <p className="text-xs text-muted-foreground tabular-nums" data-testid={`alert-${kind}-compare`}>
            {formatDong(level)}
            {compare ? `: ${compare}` : ''}
            {kind === 'trailing' && pct ? `. Nếu đỉnh đúng bằng mức này thì báo khi giá về ${formatDong(trailingTrigger(level, pct))}.` : ''}
          </p>
        )}
        {soon && <p className="text-xs text-warning">{soon}</p>}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  )
}

interface PriceAlertDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  symbol: string
  // Giá hiện tại và giá vốn (nếu đang giữ) để hiện phần trăm chênh ngay khi gõ.
  price?: number | null
  avgPrice?: number | null
}

// Hộp Mốc canh giá của một mã: dừng lỗ, chốt lời, bám đỉnh. Mỗi mã mỗi loại một mốc đang chờ; lưu mốc mới cùng loại là thay mốc cũ.
export function PriceAlertDialog({ open, onOpenChange, symbol, price = null, avgPrice = null }: PriceAlertDialogProps) {
  const alerts = useAlerts('active', symbol, open)
  const list = alerts.data ?? []
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mốc canh giá {symbol}</DialogTitle>
          <DialogDescription>
            {price ? `Giá hiện tại ${formatDong(price)}` : 'Chưa có giá hiện tại'}
            {avgPrice ? `, giá vốn ${formatDong(avgPrice)}` : ''}. {PRICE_HINT}
          </DialogDescription>
        </DialogHeader>
        <AlertNote />
        {alerts.isPending ? (
          <div className="h-40 animate-pulse rounded-xl bg-secondary" aria-busy="true" aria-label="Đang tải" />
        ) : (
          <div className="flex flex-col gap-3">
            {ALERT_KINDS.map((kind) => {
              const current = findAlert(list, kind)
              // Mốc đổi (lưu, hủy, máy chủ thay mốc cũ) thì dựng lại phần này để ô nhập theo mốc mới.
              return <AlertSection key={`${kind}-${current?.id ?? 'none'}`} symbol={symbol} kind={kind} current={current} price={price} avgPrice={avgPrice} />
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
