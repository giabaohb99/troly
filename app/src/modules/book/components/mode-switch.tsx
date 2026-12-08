import { Link } from 'react-router-dom'
import { cn } from '@/shared/utils/cn'

// Nút chuyển Cốt lõi, Đọc sách ở đầu màn của một cuốn (QĐ-69).
export function ModeSwitch({ bookId, mode }: { bookId: number; mode: 'digest' | 'read' }) {
  const item = (active: boolean) => cn('flex-1 rounded-md px-3 py-1.5 text-center text-sm', active ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground')
  return (
    <div className="mx-auto flex w-full max-w-xs gap-1 rounded-lg bg-secondary p-1">
      <Link replace to={`/sach/${bookId}/cot-loi`} className={item(mode === 'digest')}>
        Cốt lõi
      </Link>
      <Link replace to={`/sach/${bookId}`} className={item(mode === 'read')}>
        Đọc sách
      </Link>
    </div>
  )
}
