import { useRef, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { useCreateCash } from '@/modules/stock/hooks/use-stock'
import type { CashKind } from '@/modules/stock/types/stock'
import { fromLocalInput, toLocalInput } from '@/modules/stock/utils/trade-form'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { cn } from '@/shared/utils/cn'
import { formatMoney, parseMoney } from '@/shared/utils/format'

const KIND_LABEL: Record<CashKind, string> = { deposit: 'Nạp tiền', withdraw: 'Rút tiền' }

// Hộp ghi một lần nạp hoặc rút tiền của tài khoản chứng khoán thật vào sổ.
export function CashDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useCreateCash()
  const [kind, setKind] = useState<CashKind>('deposit')
  const [amountText, setAmountText] = useState('')
  const [happenedAt, setHappenedAt] = useState(() => toLocalInput(new Date()))
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const savingRef = useRef(false)
  const amount = parseMoney(amountText)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    if (!amount) {
      setError('Số tiền chưa đúng, ví dụ 10tr hoặc 10.000.000.')
      return
    }
    savingRef.current = true
    setError('')
    try {
      await create.mutateAsync({ kind, amount_vnd: amount, ...(happenedAt ? { happened_at: fromLocalInput(happenedAt) } : {}), ...(note.trim() ? { note: note.trim() } : {}) })
      toast.success(`Đã ghi ${KIND_LABEL[kind].toLowerCase()} ${formatMoney(amount)}`)
      onOpenChange(false)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      savingRef.current = false
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ghi nạp, rút tiền</DialogTitle>
          <DialogDescription>Ghi lại tiền đã nạp vào hoặc rút khỏi tài khoản chứng khoán. Gõ 10tr, 500k cũng được.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Loại">
            {(['deposit', 'withdraw'] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={kind === item}
                onClick={() => setKind(item)}
                className={cn('rounded-xl border py-2 text-sm', kind === item && 'border-primary bg-primary/15 text-primary')}
              >
                {KIND_LABEL[item]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cash-amount">Số tiền</Label>
            <Input id="cash-amount" inputMode="decimal" autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="10tr" required />
            {amount !== null && <p className="text-xs text-muted-foreground">{formatMoney(amount)}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cash-at">Thời điểm</Label>
            <Input id="cash-at" type="datetime-local" value={happenedAt} onChange={(e) => setHappenedAt(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cash-note">Ghi chú</Label>
            <Input id="cash-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="ml-auto" disabled={create.isPending}>
            {create.isPending && <Loader2 className="size-4 animate-spin" />}
            Ghi vào sổ
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
