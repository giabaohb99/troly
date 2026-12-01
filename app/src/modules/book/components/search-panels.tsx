import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { BookmarkPlus, Globe, Loader2, Search, Sparkles } from 'lucide-react'
import { getErrorMessage } from '@/core/api/api-error'
import { openExternal } from '@/core/native/open-external'
import { lookupTerm, lookupWeb, searchBook } from '@/modules/book/api/book-api'
import type { SearchHit } from '@/modules/book/types/book'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { cn } from '@/shared/utils/cn'

// Tìm trong sách và tra từ khi đọc (QĐ-67).

// Đoạn trích từ máy chủ đánh dấu chữ khớp bằng **...**: in đậm phần đó, phần còn lại là chữ thường (không chèn HTML).
export function Snippet({ text, className }: { text: string; className?: string }) {
  const parts = text.split('**')
  return (
    <span className={className}>
      {parts.map((p, k) => (k % 2 ? <b key={k} className="text-primary">{p}</b> : <span key={k}>{p}</span>))}
    </span>
  )
}

function HitRow({ hit, showVolume, onJump }: { hit: SearchHit; showVolume: boolean; onJump: (h: SearchHit) => void }) {
  return (
    <li>
      <button type="button" className="flex w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left hover:bg-secondary" onClick={() => onJump(hit)}>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {showVolume && hit.volume_no ? <span>Tập {hit.volume_no} ·</span> : null}
          <span className="truncate">{hit.section_title}</span>
          <span>· trang {hit.page}</span>
          {hit.definition && <span className="rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">định nghĩa</span>}
          {hit.first && <span className="rounded bg-secondary px-1">lần đầu</span>}
        </span>
        <Snippet text={hit.snippet} className="line-clamp-3 text-sm" />
      </button>
    </li>
  )
}

export function SearchPanel({
  bookId,
  isSeries,
  initial,
  onClose,
  onJump,
}: {
  bookId: number
  isSeries: boolean
  initial: string
  onClose: () => void
  onJump: (h: SearchHit) => void
}) {
  const [input, setInput] = useState(initial)
  const [q, setQ] = useState(initial)
  const [series, setSeries] = useState(false)
  const query = useQuery({ queryKey: ['book', 'search', bookId, q, series], queryFn: () => searchBook(bookId, q, series), enabled: q.trim().length >= 2 })
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Tìm trong sách</DialogTitle>
          <DialogDescription>{query.data ? `${query.data.total} chỗ có chữ này${query.data.total > query.data.hits.length ? `, hiện ${query.data.hits.length} chỗ đầu` : ''}` : 'Gõ chữ cần tìm, không cần dấu'}</DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setQ(input.trim())
          }}
        >
          <Input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Từ hoặc cụm từ" maxLength={120} />
          <Button type="submit" size="icon" aria-label="Tìm" disabled={input.trim().length < 2}>
            {query.isFetching ? <Loader2 className="animate-spin" /> : <Search />}
          </Button>
        </form>
        {isSeries && (
          <div className="flex gap-1.5">
            <Button size="xs" variant={series ? 'secondary' : 'default'} onClick={() => setSeries(false)}>
              Tập này
            </Button>
            <Button size="xs" variant={series ? 'default' : 'secondary'} onClick={() => setSeries(true)}>
              Cả bộ
            </Button>
          </div>
        )}
        {query.isError && <p className="text-sm text-destructive">{getErrorMessage(query.error)}</p>}
        <ul className="-mx-2 min-h-0 overflow-y-auto">
          {query.data?.hits.map((h) => (
            <HitRow key={`${h.book_id}-${h.paragraph}`} hit={h} showVolume={series} onJump={onJump} />
          ))}
          {query.data && !query.data.hits.length && <li className="px-2 py-4 text-sm text-muted-foreground">Không thấy chữ này trong sách.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

export function LookupPanel({
  bookId,
  term,
  paragraph,
  onClose,
  onJump,
  onSaveNote,
}: {
  bookId: number
  term: string
  paragraph: number | null
  onClose: () => void
  onJump: (h: SearchHit) => void
  onSaveNote: (text: string) => void
}) {
  const query = useQuery({ queryKey: ['book', 'lookup', bookId, term], queryFn: () => lookupTerm(bookId, term, paragraph), staleTime: Infinity, retry: false })
  const web = useMutation({ mutationFn: () => lookupWeb(bookId, term) })
  const [savedText, setSavedText] = useState<string | null>(null)
  const data = query.data
  const explanation = web.data?.explanation ?? data?.explanation ?? null
  const saved = savedText !== null && savedText === explanation
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle className="pr-6">Tra: {term}</DialogTitle>
          <DialogDescription>Giải thích theo cách sách dùng, và những chỗ sách nhắc tới</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          <section className="rounded-lg bg-secondary/60 p-3 text-sm">
            <p className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
              {web.data ? <Globe className="size-3.5" /> : <Sparkles className="size-3.5" />}
              {web.data ? 'Theo kết quả tìm web' : 'AI giải thích theo sách'}
              {(web.data?.cached ?? data?.cached) && ' · đã tra trước đó'}
            </p>
            {query.isLoading && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Đang tra trong sách...
              </p>
            )}
            {query.isError && <p className="text-destructive">{getErrorMessage(query.error)}</p>}
            {explanation && <p className="whitespace-pre-line">{explanation}</p>}
            {data && !explanation && <p className="text-muted-foreground">{data.occurrences.length ? 'Sách chưa nói rõ nghĩa cụm này.' : 'Sách không nhắc tới cụm này.'}</p>}
            {!web.data && data?.sources.length ? <p className="mt-1 text-xs text-muted-foreground">Nguồn: {data.sources.map((s) => s.section).filter(Boolean).join('; ')}</p> : null}
            {web.data?.sources.length ? (
              <ul className="mt-2 flex flex-col gap-0.5 text-xs">
                {web.data.sources.map((s) => (
                  <li key={s.url} className="truncate">
                    <button type="button" className="text-left text-primary underline-offset-2 hover:underline" onClick={() => void openExternal(s.url)}>
                      {s.title}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {web.isError && <p className="mt-1 text-destructive">{getErrorMessage(web.error)}</p>}
          </section>
          <div className="mt-2 flex flex-wrap gap-2">
            {!web.data && data && (
              <Button size="sm" variant="outline" onClick={() => web.mutate()} disabled={web.isPending}>
                {web.isPending ? <Loader2 className="animate-spin" /> : <Globe />} Tìm trên web
              </Button>
            )}
            {explanation && (
              <Button
                size="sm"
                variant="outline"
                disabled={saved || paragraph === null}
                onClick={() => {
                  onSaveNote(explanation)
                  setSavedText(explanation)
                }}
              >
                <BookmarkPlus /> {saved ? 'Đã lưu' : 'Lưu vào ghi chú'}
              </Button>
            )}
          </div>
          {data && data.occurrences.length > 0 && (
            <>
              <p className="mt-3 text-sm font-medium">Trong sách</p>
              <ul className={cn('-mx-2')}>
                {data.occurrences.map((h) => (
                  <HitRow key={`${h.book_id}-${h.paragraph}`} hit={h} showVolume={h.book_id !== bookId} onJump={onJump} />
                ))}
              </ul>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
