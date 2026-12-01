import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Loader2, MoreVertical, Plus, Search, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { deleteBook, dropBookCache, listBooks, retryBook, updateBook, uploadBook } from '@/modules/book/api/book-api'
import type { Book } from '@/modules/book/types/book'
import { EmptyState } from '@/shared/components/empty-state'
import { PageHeader } from '@/shared/components/page-header'
import { queryKeys } from '@/shared/constants/query-keys'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { Textarea } from '@/shared/ui/textarea'
import { cn } from '@/shared/utils/cn'

// Kho sách (QĐ-65): sách PDF của riêng từng người; tìm theo tên, tác giả; lọc theo thể loại; tải tệp lên.
// Sách thêm qua trợ lý (Gutenberg, Internet Archive, tệp gửi trong chat) cũng hiện ở đây.

const SOURCE_LABEL: Record<Book['source'], string> = { upload: '', chat: 'Từ chat', gutenberg: 'Project Gutenberg', archive: 'Internet Archive' }

export function LibraryPage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [genre, setGenre] = useState('')
  const [editing, setEditing] = useState<Book | null>(null)
  const [removing, setRemoving] = useState<Book | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const query = useQuery({
    queryKey: queryKeys.book.list(q.trim(), genre),
    queryFn: () => listBooks(q.trim(), genre),
    placeholderData: (prev) => prev,
    refetchInterval: (state) => (state.state.data?.items.some((b) => b.status === 'processing') ? 5000 : false),
  })
  const upload = useMutation({
    mutationFn: uploadBook,
    onSuccess: () => {
      toast.success('Đã thêm sách. Trợ lý đang đọc để điền tác giả, thể loại.')
      void qc.invalidateQueries({ queryKey: queryKeys.book.all })
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const retry = useMutation({
    mutationFn: retryBook,
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.book.all }),
    onError: (e: Error) => toast.error(e.message),
  })
  const remove = useMutation({
    mutationFn: (b: Book) => deleteBook(b.id).then(() => dropBookCache(b.id)),
    onSuccess: () => {
      toast.success('Đã xóa sách khỏi kho.')
      void qc.invalidateQueries({ queryKey: queryKeys.book.all })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const data = query.data
  const items = data?.items ?? []

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Kho sách"
        subtitle={data ? `${items.length} cuốn${genre ? ` thể loại ${genre}` : ''}` : undefined}
        actions={
          <Button onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
            {upload.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
            Thêm sách
          </Button>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) upload.mutate(file)
        }}
      />
      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" placeholder="Tìm tên sách, tác giả" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {data && data.genres.length > 0 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <GenreChip active={!genre} label="Tất cả" onClick={() => setGenre('')} />
          {data.genres.map((g) => (
            <GenreChip key={g.genre} active={genre === (g.value ?? '')} label={`${g.genre} ${g.count}`} onClick={() => setGenre(g.value ?? '')} disabled={!g.value} />
          ))}
        </div>
      )}
      {query.isLoading && (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
      {data && items.length === 0 && (
        <EmptyState icon={BookOpen} text={q || genre ? 'Không có sách khớp.' : 'Kho sách đang trống. Tải tệp PDF lên, hoặc nhờ trợ lý tìm sách hết bản quyền.'}>
          {!q && !genre && (
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Plus /> Thêm tệp PDF
            </Button>
          )}
        </EmptyState>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((b) => (
          <li key={b.id} className="flex gap-3 rounded-2xl border bg-card p-3">
            <Link to={`/sach/${b.id}`} className="flex min-w-0 flex-1 gap-3">
              <Cover book={b} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="line-clamp-2 font-semibold">{b.title}</p>
                <p className="truncate text-sm text-muted-foreground">{b.author ?? (b.status === 'processing' ? 'Đang nhận diện...' : 'Chưa rõ tác giả')}</p>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {b.genre && <span className="rounded-full bg-secondary px-2 py-0.5">{b.genre}</span>}
                  {SOURCE_LABEL[b.source] && <span className="text-muted-foreground">{SOURCE_LABEL[b.source]}</span>}
                  {b.status === 'failed' && <span className="text-destructive">{b.file_id ? 'Lỗi đọc tệp' : 'Chưa tải được từ nguồn'}</span>}
                </div>
                <Progress book={b} />
              </div>
            </Link>
            {b.status === 'failed' && (
              <Button size="sm" variant="outline" onClick={() => retry.mutate(b.id)} disabled={retry.isPending}>
                Thử lại
              </Button>
            )}
            <Button size="icon-sm" variant="ghost" aria-label="Sửa thông tin sách" onClick={() => setEditing(b)}>
              <MoreVertical />
            </Button>
          </li>
        ))}
      </ul>
      {editing && (
        <EditDialog
          book={editing}
          genres={data?.suggested_genres ?? []}
          onClose={() => setEditing(null)}
          onDelete={() => {
            setRemoving(editing)
            setEditing(null)
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Xóa sách khỏi kho?"
        description={`${removing?.title ?? ''} cùng ghi chú, highlight của sách sẽ không còn trong kho.`}
        confirmLabel="Xóa"

        onConfirm={() => {
          if (removing) remove.mutate(removing)
          setRemoving(null)
        }}
      />
    </div>
  )
}

function GenreChip({ active, label, onClick, disabled }: { active: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn('shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap disabled:opacity-60', active ? 'border-primary bg-primary text-primary-foreground' : 'bg-background')}
    >
      {label}
    </button>
  )
}

function Cover({ book }: { book: Book }) {
  // Bìa chữ: màu theo mã sách cho dễ phân biệt, khỏi vẽ trang đầu khi xem danh sách.
  const hue = (book.id * 47) % 360
  return (
    <div className="flex h-24 w-16 shrink-0 items-center justify-center rounded-md p-1.5 text-center text-[10px] leading-tight font-semibold text-white shadow-sm" style={{ background: `hsl(${hue} 45% 38%)` }}>
      {book.status === 'processing' ? <Loader2 className="size-4 animate-spin" /> : <span className="line-clamp-5">{book.title}</span>}
    </div>
  )
}

function Progress({ book }: { book: Book }) {
  if (!book.page_count) return null
  const read = book.progress.at ? book.progress.page : 0
  const pct = Math.round((read / book.page_count) * 100)
  return (
    <div className="mt-auto flex items-center gap-2 text-xs text-muted-foreground">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span>{read ? `Trang ${read}/${book.page_count}` : `${book.page_count} trang`}</span>
      {book.notes_count ? <span>{book.notes_count} ghi chú</span> : null}
    </div>
  )
}

function EditDialog({ book, genres, onClose, onDelete }: { book: Book; genres: string[]; onClose: () => void; onDelete: () => void }) {
  const qc = useQueryClient()
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author ?? '')
  const [genre, setGenre] = useState(book.genre ?? '')
  const [description, setDescription] = useState(book.description ?? '')
  const save = useMutation({
    mutationFn: () => updateBook(book.id, { title: title.trim(), author: author.trim() || null, genre: genre.trim() || null, description: description.trim() || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.book.all })
      onClose()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Thông tin sách</DialogTitle>
          <DialogDescription>Trợ lý tự điền gợi ý; sửa ở đây thì trợ lý không ghi đè nữa.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim()) save.mutate()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-title">Tên sách</Label>
            <Input id="book-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-author">Tác giả</Label>
            <Input id="book-author" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={300} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-genre">Thể loại</Label>
            <Input id="book-genre" list="book-genres" value={genre} onChange={(e) => setGenre(e.target.value)} maxLength={80} />
            <datalist id="book-genres">
              {genres.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-desc">Giới thiệu</Label>
            <Textarea id="book-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={3000} />
          </div>
          <div className="flex justify-between gap-2">
            <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
              Xóa sách
            </Button>
            <Button type="submit" disabled={!title.trim() || save.isPending}>
              Lưu
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
