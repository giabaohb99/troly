import { CheckCircle2, ChevronLeft, Circle, CircleDot, ExternalLink, Target } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { getPlan, listPlans, setItemStatus } from '@/modules/plan/api/plan-api'
import type { Health, Milestone, PlanItem, PlanSummary } from '@/modules/plan/types/plan'
import { queryKeys } from '@/shared/constants/query-keys'
import { EmptyState } from '@/shared/components/empty-state'
import { ErrorState } from '@/shared/components/error-state'
import { PageHeader } from '@/shared/components/page-header'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

// Màn Kế hoạch gọn (QĐ-75): làm chủ yếu qua chat, màn này để nhìn tổng thể và đánh dấu việc xong.

const ASK_NEW = 'Lập giúp anh một kế hoạch: '

function shortDate(value: string | null): string {
  if (!value) return ''
  const [, m, d] = value.split('-')
  return `${d}/${m}`
}

export function healthLabel(health: Health, daysLeft: number | null, targetDate: string | null): string | null {
  switch (health) {
    case 'xong':
      return 'Xong'
    case 'tre':
      return targetDate ? `Trễ, hạn ${shortDate(targetDate)}` : 'Trễ'
    case 'nguy_co':
      return `Có nguy cơ trễ, còn ${daysLeft} ngày`
    case 'dung_han':
      return daysLeft === null ? 'Đúng hạn' : `Đúng hạn, còn ${daysLeft} ngày`
    default:
      return null
  }
}

const HEALTH_CLASS: Record<string, string> = {
  xong: 'text-primary',
  tre: 'text-destructive',
  nguy_co: 'text-amber-600 dark:text-amber-400',
  dung_han: 'text-muted-foreground',
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  )
}

function PlanCard({ plan }: { plan: PlanSummary }) {
  const current = plan.current_milestone
  const label = current ? healthLabel(current.health, current.days_left, current.target_date) : null
  return (
    <Link to={`/ke-hoach/${plan.id}`} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 transition-colors hover:bg-secondary/50">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-semibold">{plan.title}</span>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{Math.round(plan.progress * 100)}%</span>
      </div>
      <ProgressBar value={plan.progress} />
      <p className="text-sm text-muted-foreground">
        {current ? (
          <>
            Mốc {plan.milestones_done + 1}/{plan.milestones_total}: {current.title}
            {label && <span className={cn('ml-1', HEALTH_CLASS[current.health ?? ''])}>· {label}</span>}
          </>
        ) : plan.milestones_total ? (
          'Đã xong mọi mốc'
        ) : (
          'Chưa có mốc'
        )}
      </p>
      {plan.next_item && <p className="text-sm">Tiếp theo: {plan.next_item.title}</p>}
    </Link>
  )
}

export function PlanListPage() {
  const navigate = useNavigate()
  const plans = useQuery({ queryKey: queryKeys.plan.list, queryFn: listPlans })
  const items = plans.data?.items ?? []
  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title="Kế hoạch" subtitle="Nhờ trợ lý lập, cập nhật, báo tiến độ" />
      {plans.isPending && <SkeletonList rows={3} />}
      {plans.isError && <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />}
      {plans.isSuccess && items.length === 0 && (
        <EmptyState icon={Target} text="Chưa có kế hoạch nào. Nói với trợ lý mục tiêu và hạn, trợ lý lập mốc và việc cho anh.">
          <Button onClick={() => navigate(`/?hoi=${encodeURIComponent(ASK_NEW)}`)}>Nhờ trợ lý lập kế hoạch</Button>
        </EmptyState>
      )}
      {items.map((plan) => (
        <PlanCard key={plan.id} plan={plan} />
      ))}
    </div>
  )
}

function ItemRow({ item, onToggle, busy }: { item: PlanItem; onToggle: () => void; busy: boolean }) {
  const done = item.status === 'done'
  const Icon = done ? CheckCircle2 : item.status === 'doing' ? CircleDot : Circle
  return (
    <li className="flex items-start gap-2">
      <button type="button" disabled={busy} onClick={onToggle} aria-label={done ? `Mở lại: ${item.title}` : `Đánh dấu xong: ${item.title}`} className="mt-0.5 shrink-0 disabled:opacity-50">
        <Icon className={cn('size-5', done ? 'text-primary' : 'text-muted-foreground')} />
      </button>
      <span className={cn('min-w-0 flex-1 text-sm', done && 'text-muted-foreground line-through')}>
        {item.title}
        {item.due_date && !done && <span className="ml-1 text-xs text-muted-foreground">hạn {shortDate(item.due_date)}</span>}
      </span>
      {item.url && (
        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Mở tài liệu: ${item.title}`} className="shrink-0 text-muted-foreground hover:text-foreground">
          <ExternalLink className="size-4" />
        </a>
      )}
    </li>
  )
}

function MilestoneBlock({ milestone, index, onToggle, busy }: { milestone: Milestone; index: number; onToggle: (item: PlanItem) => void; busy: boolean }) {
  const label = healthLabel(milestone.health, milestone.days_left, milestone.target_date)
  return (
    <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 font-semibold">
          {index + 1}. {milestone.title}
        </h2>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{Math.round(milestone.progress * 100)}%</span>
      </div>
      <ProgressBar value={milestone.progress} />
      <p className="text-xs">
        {milestone.target_date && <span className="text-muted-foreground">Ngày đích {shortDate(milestone.target_date)}</span>}
        {label && <span className={cn(milestone.target_date && 'ml-1', HEALTH_CLASS[milestone.health ?? ''])}>{milestone.target_date ? `· ${label}` : label}</span>}
      </p>
      {milestone.note && <p className="text-sm text-muted-foreground">{milestone.note}</p>}
      {milestone.items.length > 0 && (
        <ul className="flex flex-col gap-2 pt-1">
          {milestone.items.map((item) => (
            <ItemRow key={item.id} item={item} busy={busy} onToggle={() => onToggle(item)} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function PlanDetailPage() {
  const id = Number(useParams().planId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const plan = useQuery({ queryKey: queryKeys.plan.detail(id), queryFn: () => getPlan(id), enabled: id > 0 })
  const toggle = useMutation({
    mutationFn: (item: PlanItem) => setItemStatus(item.id, item.status === 'done' ? 'todo' : 'done'),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.plan.all }),
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const data = plan.data
  return (
    <div className="flex flex-col gap-4 pb-8">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" className="-ml-2" aria-label="Về danh sách kế hoạch" onClick={() => navigate('/ke-hoach')}>
          <ChevronLeft className="size-5" />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{data?.title ?? 'Kế hoạch'}</h1>
      </div>
      {plan.isPending && <SkeletonList rows={3} />}
      {plan.isError && <ErrorState error={plan.error} onRetry={() => void plan.refetch()} />}
      {data && (
        <>
          <div className="flex flex-col gap-2">
            {data.goal && <p className="text-sm">{data.goal}</p>}
            <div className="flex items-center gap-3">
              <ProgressBar value={data.progress} />
              <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{Math.round(data.progress * 100)}%</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Xong {data.milestones_done}/{data.milestones_total} mốc{data.due_date ? ` · hạn ${shortDate(data.due_date)}/${data.due_date.slice(0, 4)}` : ''}
            </p>
          </div>
          {data.milestones.map((m, i) => (
            <MilestoneBlock key={m.id} milestone={m} index={i} busy={toggle.isPending} onToggle={(item) => toggle.mutate(item)} />
          ))}
          <Button variant="outline" onClick={() => navigate(`/?hoi=${encodeURIComponent(`Kế hoạch ${data.title} tới đâu rồi?`)}`)}>
            Hỏi trợ lý về kế hoạch này
          </Button>
        </>
      )}
    </div>
  )
}
