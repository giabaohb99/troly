import { useDeferredValue, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Library, Loader2, MoreVertical, Plus, Search, Sparkles, Upload, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { deleteBook, listBooks, retryBook, searchLibrary, updateBook, uploadBook, type BookPatch } from '@/modules/book/api/book-api'
import { Snippet } from '@/modules/book/components/search-panels'
import type { Author, Book, LibraryEntry, SeriesEntry } from '@/modules/book/types/book'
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

// Kho sách chung của cả nhà (QĐ-65): ai cũng thấy và đọc mọi sách; tìm theo tên, tác giả; lọc theo thể loại, tác
// giả; bộ nhiều tập là một thẻ. Trang đang đọc, số ghi chú là của tài khoản đang xem.

const authorNames = (authors: Author[]) => authors.map((a) => a.name).join(', ')

export function LibraryPage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [genre, setGenre] = useState('')
  const [onlyDigest, setOnlyDigest] = useState(false)
  const [author, setAuthor] = useState<Author | null>(null)
  const [editing, setEditing] = useState<Book | null>(null)
  const [openSeries, setOpenSeries] = useState<SeriesEntry | null>(null)
  const [removing, setRemoving] = useState<Book | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const query = useQuery({
    queryKey: [...queryKeys.book.list(q.trim(), genre), author?.id ?? 0],
    queryFn: () => listBooks(q.trim(), genre, author?.id ?? null),
    placeholderData: (prev) => prev,
    refetchInterval: (state) =>
      state.state.data?.entries.some((e) => (e.type === 'book' ? e.book.status : e.series.status) === 'processing') ? 5000 : false,
  })
  // Tìm cả trong nội dung sách (QĐ-67), chờ gõ xong một nhịp.
  const contentQ = useDeferredValue(q.trim())
  const content = useQuery({ queryKey: ['book', 'library-search', contentQ], queryFn: () => searchLibrary(contentQ), enabled: contentQ.length >= 2, staleTime: 60_000 })
  const invalidate = () => void qc.invalidateQueries({ queryKey: queryKeys.book.all })
  const upload = useMutation({
    mutationFn: uploadBook,
    onSuccess: () => {
      toast.success('Đã đưa sách lên. Máy đang đọc chữ, trợ lý sẽ điền tác giả, thể loại.')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const retry = useMutation({ mutationFn: retryBook, onSuccess: invalidate, onError: (e: Error) => toast.error(e.message) })
  const remove = useMutation({
    mutationFn: (b: Book) => deleteBook(b.id),
    onSuccess: (r) => {
      toast.success(r.deleted > 1 ? `Đã xóa cả bộ (${r.deleted} tập).` : 'Đã xóa sách khỏi kho.')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const data = query.data
  // Chip Có cốt lõi (QĐ-69): lọc ngay trên máy, bộ sách tính khi có ít nhất một tập có bài.
  const hasDigest = (e: LibraryEntry) =>
    e.type === 'book' ? e.book.digest?.status === 'ready' : e.series.volumes.some((v) => v.digest?.status === 'ready')
  const entries = (data?.entries ?? []).filter((e) => !onlyDigest || hasDigest(e))
  const pickAuthor = (a: Author) => {
    setAuthor(a)
    setOpenSeries(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Kho sách"
        subtitle={data ? `${entries.length} mục, dùng chung cả nhà` : undefined}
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
        <Input className="pl-9" placeholder="Tìm tên sách, tác giả, chữ trong sách" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {author && (
        <div className="flex items-center gap-2 text-sm">
          Sách của <span className="font-semibold">{author.name}</span>
          <Button size="icon-xs" variant="ghost" aria-label="Bỏ lọc tác giả" onClick={() => setAuthor(null)}>
            <X />
          </Button>
        </div>
      )}
      {data && data.genres.length > 0 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <Chip active={!genre && !onlyDigest} label="Tất cả" onClick={() => (setGenre(''), setOnlyDigest(false))} />
          <Chip active={onlyDigest} label="Có cốt lõi" onClick={() => setOnlyDigest((v) => !v)} />
          {data.genres.map((g) => (
            <Chip key={g.genre} active={genre === (g.value ?? '')} label={`${g.genre} ${g.count}`} onClick={() => setGenre(g.value ?? '')} disabled={!g.value} />
          ))}
        </div>
      )}
      {query.isLoading && (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
      {data && entries.length === 0 && !content.data?.length && (
        <EmptyState icon={BookOpen} text={q || genre || author ? 'Không có sách khớp.' : 'Kho sách đang trống. Tải tệp PDF lên, hoặc nhờ trợ lý tìm sách hết bản quyền.'}>
          {!q && !genre && !author && (
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Plus /> Thêm tệp PDF
            </Button>
          )}
        </EmptyState>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {entries.map((e) => (
          <EntryCard key={entryKey(e)} entry={e} onAuthor={pickAuthor} onEdit={setEditing} onSeries={setOpenSeries} onRetry={(id) => retry.mutate(id)} />
        ))}
      </ul>
      {contentQ.length >= 2 && content.data && content.data.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Trong nội dung sách</h2>
          <ul className="flex flex-col gap-2">
            {content.data.map((b) => (
              <li key={b.book_id} className="rounded-2xl border bg-card p-3">
                <p className="text-sm font-medium">
                  {b.title} <span className="font-normal text-muted-foreground">· {b.count} chỗ</span>
                </p>
                {b.hits.map((h) => (
                  <Link key={h.paragraph} to={`/sach/${b.book_id}?phan=${h.section}&doan=${h.paragraph}`} className="mt-1 block rounded-md px-1 py-1 text-sm hover:bg-secondary">
                    <span className="text-xs text-muted-foreground">Trang {h.page}: </span>
                    <Snippet text={h.snippet} />
                  </Link>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
      {openSeries && <SeriesDialog series={openSeries} onClose={() => setOpenSeries(null)} onAuthor={pickAuthor} />}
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
        title={removing?.series_id ? 'Xóa cả bộ sách khỏi kho?' : 'Xóa sách khỏi kho?'}
        description={`${removing?.title ?? ''} sẽ không còn trong kho chung; ghi chú của mọi người trên sách này cũng mất.`}
        confirmLabel="Xóa"
        onConfirm={() => {
          if (removing) remove.mutate(removing)
          setRemoving(null)
        }}
      />
    </div>
  )
}

const entryKey = (e: LibraryEntry) => (e.type === 'book' ? `b${e.book.id}` : `s${e.series.id}`)

function Chip({ active, label, onClick, disabled }: { active: boolean; label: string; onClick: () => void; disabled?: boolean }) {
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

function Cover({ id, title, busy, series, url }: { id: number; title: string; busy: boolean; series?: number; url?: string | null }) {
  // Ảnh bìa dựng từ trang đầu tệp PDF (QĐ-68); chưa có thì bìa chữ màu theo mã.
  const hue = (id * 47) % 360
  const [broken, setBroken] = useState(false)
  return (
    <div className="relative flex h-24 w-16 shrink-0 items-center justify-center overflow-visible rounded-md p-1.5 text-center text-[10px] leading-tight font-semibold text-white shadow-sm" style={{ background: `hsl(${hue} 45% 38%)` }}>
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full rounded-md object-cover" onError={() => setBroken(true)} />
      ) : null}
      {busy ? <Loader2 className="relative size-4 animate-spin" /> : !url || broken ? <span className="line-clamp-5">{title}</span> : null}
      {series ? <span className="absolute -right-1 -bottom-1 rounded bg-foreground px-1 text-[9px] text-background">{series} tập</span> : null}
    </div>
  )
}

const openPath = (b: Book) => (!b.progress && b.digest?.status === 'ready' ? `/sach/${b.id}/cot-loi` : `/sach/${b.id}`)

function MetaBadges({ genre, pending, source }: { genre: string | null; pending: boolean; source: Book['meta_source'] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {genre && <span className={cn('rounded-full px-2 py-0.5', pending ? 'border border-dashed border-amber-500' : 'bg-secondary')}>{genre}</span>}
      {pending && <span className="text-amber-600">Thể loại mới, chờ duyệt</span>}
      {source === 'ai' && (
        <span className="inline-flex items-center gap-0.5 text-muted-foreground">
          <Sparkles className="size-3" /> AI gợi ý
        </span>
      )}
    </div>
  )
}

function AuthorLinks({ authors, onAuthor }: { authors: Author[]; onAuthor: (a: Author) => void }) {
  if (!authors.length) return <span className="text-sm text-muted-foreground">Chưa rõ tác giả</span>
  return (
    <span className="truncate text-sm text-muted-foreground">
      {authors.map((a, k) => (
        <span key={a.id}>
          {k > 0 && ', '}
          <button type="button" className="hover:text-primary hover:underline" onClick={() => onAuthor(a)}>
            {a.name}
          </button>
        </span>
      ))}
    </span>
  )
}

function Progress({ book }: { book: Book }) {
  if (book.status === 'processing') {
    const done = book.scanned_pages && book.page_count ? ` ${book.scanned_pages}/${book.page_count} trang` : ''
    return <p className="mt-auto text-xs text-muted-foreground">Đang đọc chữ{done}...</p>
  }
  if (!book.page_count) return null
  const read = book.progress?.page ?? 0
  return (
    <div className="mt-auto flex items-center gap-2 text-xs text-muted-foreground">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
        <div className="h-full bg-primary" style={{ width: `${Math.round((read / book.page_count) * 100)}%` }} />
      </div>
      <span>{read ? `Trang ${read}/${book.page_count}` : `${book.page_count} trang`}</span>
      {book.notes_count ? <span>{book.notes_count} ghi chú</span> : null}
    </div>
  )
}

function EntryCard({
  entry,
  onAuthor,
  onEdit,
  onSeries,
  onRetry,
}: {
  entry: LibraryEntry
  onAuthor: (a: Author) => void
  onEdit: (b: Book) => void
  onSeries: (s: SeriesEntry) => void
  onRetry: (id: number) => void
}) {
  if (entry.type === 'series') {
    const s = entry.series
    const reading = s.reading
    return (
      <li className="flex gap-3 rounded-2xl border bg-card p-3">
        <button type="button" className="shrink-0" onClick={() => onSeries(s)} aria-label={`Xem các tập của ${s.title}`}>
          <Cover id={s.id + 1000} title={s.title} busy={s.status === 'processing'} series={s.volumes.length} url={s.cover_url} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <button type="button" className="line-clamp-2 text-left font-semibold" onClick={() => onSeries(s)}>
            {s.title}
          </button>
          <AuthorLinks authors={s.authors} onAuthor={onAuthor} />
          <MetaBadges genre={s.genre} pending={s.genre_pending} source={s.meta_source} />
          <div className="mt-auto flex flex-wrap items-center gap-2 text-xs">
            {reading ? (
              <Link to={`/sach/${reading.book_id}`} className="font-medium text-primary">
                Đọc tiếp tập {reading.volume_no}
              </Link>
            ) : (
              <Link to={`/sach/${s.volumes[0].id}`} className="font-medium text-primary">
                Đọc tập 1
              </Link>
            )}
            <span className="text-muted-foreground">{s.volumes.length} tập</span>
          </div>
        </div>
        {s.can_edit && (
          <Button size="icon-sm" variant="ghost" aria-label="Sửa thông tin bộ sách" onClick={() => onEdit(s.volumes[0])}>
            <MoreVertical />
          </Button>
        )}
      </li>
    )
  }
  const b = entry.book
  return (
    <li className="flex gap-3 rounded-2xl border bg-card p-3">
      <Link to={openPath(b)} className="shrink-0">
        <Cover id={b.id} title={b.title} busy={b.status === 'processing'} url={b.cover_url} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link to={openPath(b)} className="line-clamp-2 font-semibold">
          {b.title}
        </Link>
        <AuthorLinks authors={b.authors} onAuthor={onAuthor} />
        <MetaBadges genre={b.genre} pending={b.genre_pending} source={b.meta_source} />
        {b.digest?.status === 'ready' && (
          <Link to={`/sach/${b.id}/cot-loi`} className="w-fit rounded-full bg-emerald-500/12 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-300">
            Cốt lõi{b.digest.minutes ? ` · ${b.digest.minutes} phút` : ''}
          </Link>
        )}
        {b.status === 'failed' && <span className="text-xs text-destructive">Chưa đọc được chữ trong tệp</span>}
        <Progress book={b} />
      </div>
      <div className="flex flex-col items-end gap-1">
        {b.can_edit && (
          <Button size="icon-sm" variant="ghost" aria-label="Sửa thông tin sách" onClick={() => onEdit(b)}>
            <MoreVertical />
          </Button>
        )}
        {b.status === 'failed' && b.can_edit && (
          <Button size="xs" variant="outline" onClick={() => onRetry(b.id)}>
            Thử lại
          </Button>
        )}
      </div>
    </li>
  )
}

function SeriesDialog({ series, onClose, onAuthor }: { series: SeriesEntry; onClose: () => void; onAuthor: (a: Author) => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Library className="size-5" /> {series.title}
          </DialogTitle>
          <DialogDescription asChild>
            <div>
              <AuthorLinks authors={series.authors} onAuthor={onAuthor} />
              {series.translator && <span className="block text-xs">Dịch: {series.translator}</span>}
            </div>
          </DialogDescription>
        </DialogHeader>
        {series.description && <p className="text-sm text-muted-foreground">{series.description}</p>}
        <ul className="-mx-2 min-h-0 overflow-y-auto">
          {series.volumes.map((v) => (
            <li key={v.id}>
              <Link to={`/sach/${v.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-secondary">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Tập {v.volume_no}</span>
                  <span className="block text-xs text-muted-foreground">
                    {v.status === 'processing' ? 'Đang đọc chữ...' : v.progress ? `Đang đọc trang ${v.progress.page}/${v.page_count}` : `${v.page_count ?? '?'} trang`}
                  </span>
                </span>
                {series.reading?.book_id === v.id && <span className="text-xs text-primary">Đang đọc</span>}
              </Link>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function EditDialog({ book, genres, onClose, onDelete }: { book: Book; genres: string[]; onClose: () => void; onDelete: () => void }) {
  const qc = useQueryClient()
  const [title, setTitle] = useState(book.title)
  const [authors, setAuthors] = useState(authorNames(book.authors))
  const [translator, setTranslator] = useState(book.translator ?? '')
  const [genre, setGenre] = useState(book.genre ?? '')
  const [description, setDescription] = useState(book.description ?? '')
  const save = useMutation({
    mutationFn: (extra: BookPatch) =>
      updateBook(book.id, {
        title: title.trim(),
        authors: authors.split(/[,;&]/).map((a) => a.trim()).filter(Boolean),
        translator: translator.trim() || null,
        genre: genre.trim() || null,
        description: description.trim() || null,
        ...extra,
      }),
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
          <DialogTitle>{book.series_id ? 'Thông tin tập sách' : 'Thông tin sách'}</DialogTitle>
          <DialogDescription>{book.meta_source === 'ai' ? 'Trợ lý đã điền gợi ý; sửa ở đây thì trợ lý không ghi đè nữa.' : 'Người đưa sách vào kho và chủ tài khoản sửa được.'}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim()) save.mutate({})
          }}
        >
          <Field id="book-title" label="Tên sách">
            <Input id="book-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
          </Field>
          <Field id="book-authors" label="Tác giả (cách nhau bằng dấu phẩy)">
            <Input id="book-authors" value={authors} onChange={(e) => setAuthors(e.target.value)} maxLength={600} />
          </Field>
          <Field id="book-translator" label="Người dịch">
            <Input id="book-translator" value={translator} onChange={(e) => setTranslator(e.target.value)} maxLength={300} />
          </Field>
          <Field id="book-genre" label={book.genre_pending ? 'Thể loại (AI đề xuất thể loại mới, chờ duyệt)' : 'Thể loại'}>
            <Input id="book-genre" list="book-genres" value={genre} onChange={(e) => setGenre(e.target.value)} maxLength={80} />
            <datalist id="book-genres">
              {genres.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </Field>
          <Field id="book-desc" label="Giới thiệu">
            <Textarea id="book-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={3000} />
          </Field>
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
              {book.series_id ? 'Xóa cả bộ' : 'Xóa sách'}
            </Button>
            <div className="flex gap-2">
              {book.genre_pending && (
                <Button type="button" variant="outline" onClick={() => save.mutate({ approve_genre: true })} disabled={save.isPending}>
                  Duyệt thể loại
                </Button>
              )}
              <Button type="submit" disabled={!title.trim() || save.isPending}>
                Lưu
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  )
}
