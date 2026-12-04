import { useState } from 'react'
import { BellRing } from 'lucide-react'
import { SignalCard } from '@/modules/stock/components/signal-card'
import { Chip, ChipRow } from '@/modules/stock/components/stock-ui'
import { useSignals } from '@/modules/stock/hooks/use-stock'
import type { SignalFilter } from '@/modules/stock/types/stock'
import { EmptyState } from '@/shared/components/empty-state'
import { ErrorState } from '@/shared/components/error-state'
import { SkeletonList } from '@/shared/components/skeleton-list'

const FILTERS: { value: SignalFilter; label: string }[] = [
  { value: 'new', label: 'Mới' },
  { value: 'followed', label: 'Đã làm theo' },
  { value: 'skipped', label: 'Đã bỏ qua' },
  { value: 'expired', label: 'Hết hạn' },
  { value: 'all', label: 'Tất cả' },
]

const EMPTY_TEXT: Record<SignalFilter, string> = {
  new: 'Chưa có tín hiệu mới. Khi bot giả lập đặt lệnh, tín hiệu hiện ở đây để tự xem xét.',
  followed: 'Chưa có tín hiệu nào đã làm theo.',
  skipped: 'Chưa có tín hiệu nào đã bỏ qua.',
  expired: 'Chưa có tín hiệu nào hết hạn.',
  all: 'Chưa có tín hiệu nào. Khi bot giả lập đặt lệnh, tín hiệu hiện ở đây.',
}

// Thẻ Tín hiệu: lệnh của các bot giả lập, mặc định chỉ tín hiệu mới, lọc theo trạng thái.
export function SignalsTab() {
  const [status, setStatus] = useState<SignalFilter>('new')
  const signals = useSignals(status)

  return (
    <div className="flex flex-col gap-3">
      <ChipRow label="Lọc trạng thái tín hiệu">
        {FILTERS.map((filter) => (
          <Chip key={filter.value} active={status === filter.value} onClick={() => setStatus(filter.value)}>
            {filter.label}
          </Chip>
        ))}
      </ChipRow>
      {signals.isPending && <SkeletonList rows={3} />}
      {signals.isError && <ErrorState error={signals.error} onRetry={() => void signals.refetch()} />}
      {signals.data && signals.data.length === 0 && <EmptyState icon={BellRing} text={EMPTY_TEXT[status]} />}
      {signals.data && signals.data.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {signals.data.map((signal) => (
            <SignalCard key={signal.id} signal={signal} />
          ))}
        </div>
      )}
    </div>
  )
}
