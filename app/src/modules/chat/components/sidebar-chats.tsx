import { Loader2, SquarePen } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { createSession, listSessions } from '@/modules/chat/api/chat-api'
import { sessionTitle, sortSessions } from '@/modules/chat/utils/sessions'
import { queryKeys } from '@/shared/constants/query-keys'
import { cn } from '@/shared/utils/cn'

// Tạo đoạn chat mới rồi mở nó (dùng ở thanh bên màn rộng và tiêu đề màn chat).
export function useNewChat() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => createSession(),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.sessionsAll })
      navigate(`/?phien=${created.id}`, { replace: true })
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
}

// Thanh bên màn rộng (QĐ-61): nút Đoạn chat mới ở trên, danh sách đoạn chat gần đây ở dưới.
export function NewChatButton() {
  const newChat = useNewChat()
  return (
    <button
      type="button"
      disabled={newChat.isPending}
      onClick={() => newChat.mutate()}
      className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary disabled:opacity-50"
    >
      {newChat.isPending ? <Loader2 className="size-4 animate-spin" /> : <SquarePen className="size-4" />}
      Đoạn chat mới
    </button>
  )
}

export function RecentChats() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const currentId = Number(params.get('phien')) || null
  // Khóa riêng (nằm dưới sessionsAll để tạo, đổi tên, xóa phiên đều làm mới), không trùng khóa dạng trang của ngăn Các phiên.
  const list = useQuery({ queryKey: [...queryKeys.chat.sessions(''), 'gan-day'], queryFn: () => listSessions('', null) })
  const items = sortSessions(list.data?.items ?? []).slice(0, 30)
  if (items.length === 0) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">Gần đây</p>
      <ul className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
        {items.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => navigate(`/?phien=${s.id}`)}
              className={cn('block w-full truncate rounded-lg px-3 py-1.5 text-left text-sm transition-colors hover:bg-secondary', s.id === currentId && 'bg-secondary font-medium')}
            >
              {sessionTitle(s)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
