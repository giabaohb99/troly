import type { ReactNode } from 'react'
import { Info, TriangleAlert } from 'lucide-react'
import { cn } from '@/shared/utils/cn'

// Mảnh giao diện dùng chung trong màn Chứng khoán: hàng thẻ, viên lọc, ô số liệu, câu trạng thái.

export const SIM_NOTE = 'Lệnh của bot giả lập, không phải lời khuyên.'

export interface TabItem<T extends string> {
  value: T
  label: string
  badge?: number
}

export function TabBar<T extends string>({ tabs, value, onChange, label }: { tabs: TabItem<T>[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-xl bg-secondary p-1 [scrollbar-width:none]">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            'flex min-h-10 flex-auto items-center justify-center gap-1 rounded-lg px-1.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors sm:gap-1.5 sm:px-2 sm:text-sm',
            value === tab.value && 'bg-background text-foreground shadow-xs',
          )}
        >
          {tab.label}
          {tab.badge ? <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 font-semibold text-primary-foreground tabular-nums">{tab.badge}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn('shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap', active ? 'border-primary bg-primary/15 text-primary' : 'text-muted-foreground')}
    >
      {children}
    </button>
  )
}

// Hàng viên lọc cuộn ngang trên điện thoại, tràn lề như màn Chi tiêu.
export function ChipRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
      {children}
    </div>
  )
}

export function Panel({ title, note, action, children, className }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4', className)}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {title && <h2 className="font-semibold">{title}</h2>}
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className={cn('truncate font-semibold tabular-nums', tone)}>{value}</span>
      {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}

// Một dòng nhãn bên trái, số bên phải.
export function Line({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="min-w-0 text-muted-foreground">{label}</span>
      <span className={cn('shrink-0 text-right font-medium tabular-nums', tone)}>{value}</span>
    </div>
  )
}

// Thẻ trạng thái của máy chủ: status error hoặc disabled thì hiện câu message thay cho dữ liệu.
export function StatusNote({ status, message }: { status: 'error' | 'disabled'; message: string | null }) {
  const Icon = status === 'error' ? TriangleAlert : Info
  return (
    <div role="status" className={cn('flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm', status === 'error' ? 'border-warning/40 bg-warning/10' : 'bg-card text-muted-foreground')}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', status === 'error' && 'text-warning')} />
      <p>{message || (status === 'error' ? 'Chưa lấy được số liệu chứng khoán, thử lại sau.' : 'Tính năng Chứng khoán chưa bật.')}</p>
    </div>
  )
}

export function SimNote({ className }: { className?: string }) {
  return <p className={cn('text-xs text-muted-foreground', className)}>{SIM_NOTE}</p>
}
