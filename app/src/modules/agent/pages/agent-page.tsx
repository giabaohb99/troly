import { Bot, MessageSquare, Pause, Play, Server, Trash2, Zap } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { deleteAgent, listAgents, runAgent, setAgentStatus } from '@/modules/agent/api/agent-api'
import type { Agent } from '@/modules/agent/types/agent'
import { queryKeys } from '@/shared/constants/query-keys'
import { EmptyState } from '@/shared/components/empty-state'
import { ErrorState } from '@/shared/components/error-state'
import { PageHeader } from '@/shared/components/page-header'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { cn } from '@/shared/utils/cn'
import { formatTime, formatWhen } from '@/shared/utils/format'

// Màn Agent con (QĐ-76): tạo và sửa nhiệm vụ qua chat (thẻ duyệt); màn này để xem tình hình và điều khiển nhanh.

const ASK_NEW = 'Tạo giúp anh một agent: '

export function lastRunLabel(agent: Pick<Agent, 'last_status' | 'last_run_at'>): { text: string; tone: string } | null {
  if (!agent.last_status) return null
  const when = agent.last_run_at ? ` · ${formatWhen(agent.last_run_at)}` : ''
  switch (agent.last_status) {
    case 'running':
      return { text: `Đang chạy${when}`, tone: 'text-primary' }
    case 'failed':
      return { text: `Lỗi${when}`, tone: 'text-destructive' }
    default:
      return { text: `Xong${when}`, tone: 'text-muted-foreground' }
  }
}

// Tóm tắt là đầu câu trả lời Markdown; thẻ nhỏ chỉ cần chữ trơn.
export function plainSummary(text: string): string {
  return text.replace(/\*\*|__|^#+\s*/gm, '')
}

function nextRunText(agent: Agent): string {
  if (agent.status === 'paused') return 'Đang tạm dừng'
  if (!agent.next_run_at) return agent.schedule_text
  return `${agent.schedule_text} · lần tới ${formatWhen(agent.next_run_at)} ${formatTime(agent.next_run_at)}`
}

function AgentCard({ agent }: { agent: Agent }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.agent.list })
  const onError = (error: unknown) => toast.error(getErrorMessage(error))
  const toggle = useMutation({
    mutationFn: () => setAgentStatus(agent.id, agent.status === 'active' ? 'paused' : 'active'),
    onSuccess: (a) => {
      toast.success(a.status === 'paused' ? 'Đã tạm dừng.' : 'Đã bật lại theo lịch.')
      void refresh()
    },
    onError,
  })
  const run = useMutation({
    mutationFn: () => runAgent(agent.id),
    onSuccess: () => {
      toast.success('Đã xếp chạy ngay, kết quả báo vào đoạn chat của agent.')
      void refresh()
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => deleteAgent(agent.id),
    onSuccess: () => {
      toast.success('Đã xóa agent.')
      void refresh()
    },
    onError,
  })
  const last = lastRunLabel(agent)
  const Icon = agent.executor === 'vps' ? Server : Bot
  const busy = toggle.isPending || run.isPending || remove.isPending
  return (
    <section className={cn('flex flex-col gap-2 rounded-2xl border bg-card p-4', agent.status === 'paused' && 'opacity-75')}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{agent.name}</h2>
          <p className="text-sm text-muted-foreground">{agent.executor_text}</p>
        </div>
      </div>
      <p className="text-sm">{nextRunText(agent)}</p>
      <p className="line-clamp-3 text-sm text-muted-foreground">{agent.instructions}</p>
      {last && (
        <div className="rounded-xl bg-secondary/60 px-3 py-2 text-sm">
          <span className={cn('font-medium', last.tone)}>{last.text}</span>
          {agent.last_summary && <p className="mt-1 line-clamp-4 whitespace-pre-line">{plainSummary(agent.last_summary)}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => run.mutate()}>
          <Zap className="size-4" /> Chạy ngay
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => toggle.mutate()}>
          {agent.status === 'active' ? <Pause className="size-4" /> : <Play className="size-4" />}
          {agent.status === 'active' ? 'Tạm dừng' : 'Bật lại'}
        </Button>
        {agent.conversation_id && (
          <Button size="sm" variant="ghost" onClick={() => navigate(`/?phien=${agent.conversation_id}`)}>
            <MessageSquare className="size-4" /> Đoạn chat
          </Button>
        )}
        <ConfirmDialog
          trigger={
            <Button size="sm" variant="ghost" disabled={busy} aria-label={`Xóa agent ${agent.name}`} className="ml-auto text-destructive">
              <Trash2 className="size-4" />
            </Button>
          }
          title={`Xóa agent ${agent.name}?`}
          description="Agent ngừng hẳn. Đoạn chat báo cáo của nó vẫn giữ để đọc lại."
          onConfirm={() => remove.mutate()}
        />
      </div>
    </section>
  )
}

export function AgentListPage() {
  const navigate = useNavigate()
  const agents = useQuery({ queryKey: queryKeys.agent.list, queryFn: listAgents, refetchInterval: 30_000 })
  const items = agents.data ?? []
  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title="Agent" subtitle="Trợ lý giao việc lặp lại cho agent con, nắm tình hình và báo lại" />
      {agents.isPending && <SkeletonList rows={3} />}
      {agents.isError && <ErrorState error={agents.error} onRetry={() => void agents.refetch()} />}
      {agents.isSuccess && items.length === 0 && (
        <EmptyState icon={Bot} text="Chưa có agent nào. Nói với trợ lý việc cần làm lặp lại và giờ chạy, ví dụ: mỗi sáng 7 giờ tóm tắt thư và lịch hôm nay.">
          <Button onClick={() => navigate(`/?hoi=${encodeURIComponent(ASK_NEW)}`)}>Nhờ trợ lý tạo agent</Button>
        </EmptyState>
      )}
      {items.map((agent) => (
        <AgentCard key={agent.id} agent={agent} />
      ))}
      {items.length > 0 && (
        <Button variant="outline" onClick={() => navigate(`/?hoi=${encodeURIComponent(ASK_NEW)}`)}>
          Nhờ trợ lý tạo agent mới
        </Button>
      )}
    </div>
  )
}
