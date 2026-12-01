import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bookmark, BookmarkCheck, ListTree, Loader2, NotebookPen, Type } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { addAnnotation, deleteAnnotation, fetchBookPdf, getBook, listAnnotations, retryBook, saveProgress, updateAnnotation } from '@/modules/book/api/book-api'
import { PdfPage } from '@/modules/book/components/pdf-page'
import { AnnotationDialog, GotoDialog, NotesPanel, SelectionBar, SettingsDialog } from '@/modules/book/components/reader-panels'
import type { Annotation, AnnotationInput, HighlightColor, Rect } from '@/modules/book/types/book'
import { openPdf } from '@/modules/book/utils/pdf'
import {
  loadLocalProgress,
  loadReaderPrefs,
  locatePage,
  pickProgress,
  READER_THEMES,
  saveLocalProgress,
  saveReaderPrefs,
  stepZoom,
  toPageRects,
  type ReaderPrefs,
} from '@/modules/book/utils/reader'
import { queryKeys } from '@/shared/constants/query-keys'
import { Button } from '@/shared/ui/button'
import '@/modules/book/components/reader.css'

// Màn đọc sách (QĐ-65): cuộn dọc các trang PDF, chỉ vẽ trang gần màn hình; nhớ vị trí đọc trên máy và máy chủ
// (đồng bộ điện thoại, web); chọn chữ để tô màu hoặc ghi chú; màu trang giấy ngà, sepia, tối; thu phóng.

const GAP = 12
const MAX_BASE_WIDTH = 860
const EMPTY: Annotation[] = []

type Draft = { id?: number; kind: Annotation['kind']; page: number; quote: string | null; note: string | null; color: HighlightColor | null; rects?: Rect[] }

export function ReaderPage() {
  const bookId = Number(useParams().bookId)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const bookQuery = useQuery({
    queryKey: queryKeys.book.detail(bookId),
    queryFn: () => getBook(bookId),
    refetchInterval: (q) => (q.state.data && (q.state.data.status === 'processing' || !q.state.data.file_id) ? 5000 : false),
  })
  const notesQuery = useQuery({ queryKey: queryKeys.book.annotations(bookId), queryFn: () => listAnnotations(bookId) })
  const book = bookQuery.data
  const notes = notesQuery.data ?? EMPTY

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadPct, setLoadPct] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [baseRatio, setBaseRatio] = useState(1.414)
  const [ratios, setRatios] = useState<Record<number, number>>({})
  const [prefs, setPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ w: 0, h: 0 })
  const [scrollTop, setScrollTop] = useState(0)
  const [selection, setSelection] = useState<{ page: number; quote: string; rects: Rect[] } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [panel, setPanel] = useState<'notes' | 'goto' | 'settings' | null>(null)
  const anchor = useRef<{ page: number; offset: number } | null>(null)
  const restored = useRef(false)

  // Tải tệp PDF (bộ nhớ đệm trước), mở bằng pdf.js.
  const fileId = book?.file_id
  const bookRef = useRef(book)
  useEffect(() => {
    bookRef.current = book
  })
  useEffect(() => {
    const current = bookRef.current
    if (!current || !fileId) return
    let cancelled = false
    let opened: PDFDocumentProxy | null = null
    setLoadError(null)
    fetchBookPdf(current, (loaded, total) => total && setLoadPct(Math.round((loaded / total) * 100)))
      .then(openPdf)
      .then(async (pdf) => {
        opened = pdf
        if (cancelled) return
        const first = await pdf.getPage(1)
        const v = first.getViewport({ scale: 1 })
        setBaseRatio(v.height / v.width)
        setDoc(pdf)
      })
      .catch(() => !cancelled && setLoadError('Không mở được sách, kiểm tra mạng rồi thử lại.'))
    return () => {
      cancelled = true
      void opened?.loadingTask.destroy()
    }
  }, [bookId, fileId])

  // Đo khung đọc.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setView({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [doc])

  const pageCount = doc?.numPages ?? 0
  const pageWidth = Math.max(200, Math.round(Math.min(view.w - 16, MAX_BASE_WIDTH) * prefs.zoom))
  const layout = useMemo(() => {
    const heights: number[] = []
    const tops: number[] = []
    let y = GAP
    for (let i = 1; i <= pageCount; i++) {
      const h = Math.round(pageWidth * (ratios[i] ?? baseRatio))
      tops.push(y)
      heights.push(h)
      y += h + GAP
    }
    return { heights, tops, total: y }
  }, [pageCount, pageWidth, ratios, baseRatio])

  const onSize = useCallback(
    (page: number, ratio: number) => setRatios((prev) => (Math.abs((prev[page] ?? baseRatio) - ratio) < 0.002 ? prev : { ...prev, [page]: ratio })),
    [baseRatio],
  )

  // Về đúng chỗ đang đọc lần đầu; khi đổi thu phóng hoặc khổ trang thì giữ nguyên trang và vị trí trong trang.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !doc || !book || !view.w || !layout.tops.length) return
    if (!restored.current) {
      const asked = Number(params.get('trang'))
      anchor.current = asked >= 1 ? { page: Math.min(asked, pageCount), offset: 0 } : pickProgress(book.progress, loadLocalProgress(book.id))
      restored.current = true
    }
    const target = anchor.current
    if (!target) return
    const idx = Math.min(Math.max(target.page, 1), pageCount) - 1
    el.scrollTop = layout.tops[idx] + target.offset * layout.heights[idx] - (target.offset ? 0 : GAP / 2)
    setScrollTop(el.scrollTop)
  }, [doc, book?.id, view.w, layout])

  const rafRef = useRef(0)
  const onScroll = () => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      const el = scrollRef.current
      if (!el || !restored.current) return
      setScrollTop(el.scrollTop)
      anchor.current = locatePage(layout.tops, layout.heights, el.scrollTop, 0)
    })
  }

  const current = layout.tops.length ? locatePage(layout.tops, layout.heights, scrollTop, view.h) : { page: 1, offset: 0 }
  // Vị trí lưu lại tính theo mép trên khung đọc để mở lại đúng chỗ dù màn hình cao thấp khác nhau.
  const position = layout.tops.length ? locatePage(layout.tops, layout.heights, scrollTop, 0) : { page: 1, offset: 0 }
  const firstVisible = position.page
  const lastVisible = layout.tops.length ? locatePage(layout.tops, layout.heights, scrollTop + view.h, 0).page : 1

  const offsetStep = Math.round(position.offset * 50)
  // Lưu vị trí đọc: ngay trên máy, sau 1,5 giây dừng cuộn thì lên máy chủ.
  const pending = useRef<{ page: number; offset: number } | null>(null)
  const flush = useCallback(() => {
    const p = pending.current
    if (!p) return
    pending.current = null
    void saveProgress(bookId, p.page, p.offset).catch(() => undefined)
  }, [bookId])
  useEffect(() => {
    if (!restored.current || !doc) return
    saveLocalProgress(bookId, position.page, position.offset)
    pending.current = { page: position.page, offset: position.offset }
    const t = window.setTimeout(flush, 1500)
    return () => window.clearTimeout(t)
  }, [position.page, offsetStep, doc])
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
      void qc.invalidateQueries({ queryKey: queryKeys.book.all })
    }
  }, [flush, qc])

  // Chọn chữ trên lớp chữ của trang: hiện thanh tô màu.
  useEffect(() => {
    let timer = 0
    const read = () => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return setSelection(null)
      const range = sel.getRangeAt(0)
      const node = range.startContainer
      const start = node instanceof Element ? node : node.parentElement
      const pageEl = start?.closest<HTMLElement>('.book-page')
      if (!pageEl || !scrollRef.current?.contains(pageEl)) return setSelection(null)
      const rects = toPageRects([...range.getClientRects()], pageEl.getBoundingClientRect())
      const quote = sel.toString().replace(/\s+/g, ' ').trim()
      if (!rects.length || !quote) return setSelection(null)
      setSelection({ page: Number(pageEl.dataset.page), quote: quote.slice(0, 2000), rects })
    }
    const onChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(read, 250)
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [])

  const setNotes = (fn: (items: Annotation[]) => Annotation[]) => qc.setQueryData<Annotation[]>(queryKeys.book.annotations(bookId), (old) => fn(old ?? []))
  const addMutation = useMutation({
    mutationFn: (body: AnnotationInput) => addAnnotation(bookId, body),
    onSuccess: (a) => setNotes((items) => [...items.filter((x) => x.id !== a.id), a].sort((x, y) => x.page - y.page || x.id - y.id)),
    onError: (e: Error) => toast.error(e.message),
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, note, color }: { id: number; note: string; color: HighlightColor | null }) => updateAnnotation(bookId, id, { note: note || null, ...(color ? { color } : {}) }),
    onSuccess: (a) => setNotes((items) => items.map((x) => (x.id === a.id ? a : x))),
    onError: (e: Error) => toast.error(e.message),
  })
  const deleteMutation = useMutation({
    mutationFn: (a: Annotation) => deleteAnnotation(bookId, a.id),
    onSuccess: (_r, a) => setNotes((items) => items.filter((x) => x.id !== a.id)),
    onError: (e: Error) => toast.error(e.message),
  })

  const clearSelection = () => {
    document.getSelection()?.removeAllRanges()
    setSelection(null)
  }
  const highlight = (color: HighlightColor) => {
    if (!selection) return
    addMutation.mutate({ kind: 'highlight', page: selection.page, color, quote: selection.quote, rects: selection.rects })
    clearSelection()
  }

  const byPage = useMemo(() => {
    const map = new Map<number, Annotation[]>()
    for (const a of notes) if (a.kind === 'highlight') map.set(a.page, [...(map.get(a.page) ?? []), a])
    return map
  }, [notes])
  const bookmarks = useMemo(() => new Set(notes.filter((a) => a.kind === 'bookmark').map((a) => a.page)), [notes])
  const currentBookmark = notes.find((a) => a.kind === 'bookmark' && a.page === current.page)

  // Bấm vào đoạn đã tô: mở ghi chú của đoạn đó.
  const onPageClick = (e: React.MouseEvent) => {
    if (document.getSelection()?.isCollapsed === false) return
    const pageEl = (e.target as HTMLElement).closest<HTMLElement>('.book-page')
    if (!pageEl) return
    const box = pageEl.getBoundingClientRect()
    const x = (e.clientX - box.left) / box.width
    const y = (e.clientY - box.top) / box.height
    const hit = (byPage.get(Number(pageEl.dataset.page)) ?? []).find((a) => a.rects.some(([rx, ry, rw, rh]) => x >= rx && x <= rx + rw && y >= ry - 0.004 && y <= ry + rh + 0.004))
    if (hit) setDraft(hit)
  }

  const jump = (page: number) => {
    const el = scrollRef.current
    setPanel(null)
    if (!el || !layout.tops.length) return
    const idx = Math.min(Math.max(page, 1), pageCount) - 1
    anchor.current = { page: idx + 1, offset: 0 }
    el.scrollTop = layout.tops[idx] - GAP / 2
  }

  const updatePrefs = (next: Partial<ReaderPrefs>) =>
    setPrefs((p) => {
      const merged = { ...p, ...next }
      saveReaderPrefs(merged)
      return merged
    })

  const theme = READER_THEMES.find((t) => t.value === prefs.theme) ?? READER_THEMES[1]
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/sach'))

  let body: React.ReactNode = null
  if (bookQuery.isError) body = <Status text="Không tìm thấy sách này." />
  else if (!book) body = <Status spin text="Đang mở sách..." />
  else if (!book.file_id && book.status === 'failed')
    body = (
      <Status text="Không tải được sách từ nguồn.">
        <Button size="sm" onClick={() => retryBook(book.id).then(() => bookQuery.refetch())}>
          Thử lại
        </Button>
      </Status>
    )
  else if (!book.file_id) body = <Status spin text="Trợ lý đang tải sách về, chờ chút..." />
  else if (loadError) body = <Status text={loadError} />
  else if (!doc) body = <Status spin text={loadPct !== null ? `Đang tải sách ${loadPct}%` : 'Đang mở sách...'} />

  return (
    <div className="book-reader flex h-dvh flex-col" data-theme={prefs.theme} style={{ background: theme.app, ['--page-bg' as string]: theme.page }}>
      <header className="z-20 flex shrink-0 items-center gap-1 border-b bg-background px-2 pt-[max(env(safe-area-inset-top),0.5rem)] pb-2">
        <Button size="icon" variant="ghost" aria-label="Quay lại" onClick={goBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{book?.title ?? 'Sách'}</p>
          {book?.author && <p className="truncate text-xs text-muted-foreground">{book.author}</p>}
        </div>
        {doc && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={currentBookmark ? 'Bỏ đánh dấu trang' : 'Đánh dấu trang'}
              onClick={() => (currentBookmark ? deleteMutation.mutate(currentBookmark) : addMutation.mutate({ kind: 'bookmark', page: current.page }))}
            >
              {currentBookmark ? <BookmarkCheck className="text-red-500" /> : <Bookmark />}
            </Button>
            <Button size="icon" variant="ghost" aria-label="Mục lục, đi tới trang" onClick={() => setPanel('goto')}>
              <ListTree />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Ghi chú và highlight" onClick={() => setPanel('notes')}>
              <NotebookPen />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Cài đặt đọc" onClick={() => setPanel('settings')}>
              <Type />
            </Button>
          </>
        )}
      </header>
      {body ?? (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto overscroll-contain" onScroll={onScroll} onClick={onPageClick}>
          <div className="flex flex-col items-center px-2" style={{ minWidth: pageWidth + 16, gap: GAP, paddingTop: GAP, paddingBottom: GAP }}>
            {layout.heights.map((h, i) => (
              <PdfPage
                key={i + 1}
                doc={doc!}
                pageNumber={i + 1}
                width={pageWidth}
                height={h}
                active={i + 1 >= firstVisible - 1 && i + 1 <= lastVisible + 2}
                highlights={byPage.get(i + 1) ?? EMPTY}
                bookmarked={bookmarks.has(i + 1)}
                onSize={onSize}
              />
            ))}
          </div>
        </div>
      )}
      {doc && !selection && (
        <button
          type="button"
          onClick={() => setPanel('goto')}
          className="fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-xs text-white"
        >
          {current.page} / {pageCount}
        </button>
      )}
      {selection && (
        <SelectionBar
          onHighlight={highlight}
          onNote={() => {
            setDraft({ kind: 'highlight', page: selection.page, quote: selection.quote, note: '', color: 'yellow', rects: selection.rects })
            clearSelection()
          }}
          onCancel={clearSelection}
        />
      )}
      {draft && (
        <AnnotationDialog
          key={draft.id ?? `new-${draft.page}`}
          open
          annotation={draft}
          title={draft.id ? (draft.kind === 'note' ? 'Ghi chú' : 'Đoạn đã tô') : draft.kind === 'note' ? 'Ghi chú trang' : 'Tô và ghi chú'}
          onClose={() => setDraft(null)}
          onSave={(note, color) => {
            if (draft.id) updateMutation.mutate({ id: draft.id, note, color })
            else addMutation.mutate({ kind: draft.kind, page: draft.page, quote: draft.quote, note: note || null, color: draft.kind === 'highlight' ? color : null, rects: draft.rects ?? null })
            setDraft(null)
          }}
          onDelete={
            draft.id
              ? () => {
                  const target = notes.find((a) => a.id === draft.id)
                  if (target) deleteMutation.mutate(target)
                  setDraft(null)
                }
              : undefined
          }
        />
      )}
      <NotesPanel
        open={panel === 'notes'}
        onClose={() => setPanel(null)}
        items={notes}
        onJump={jump}
        onEdit={(a) => {
          setPanel(null)
          setDraft(a)
        }}
        onDelete={(a) => deleteMutation.mutate(a)}
        onAddNote={() => {
          setPanel(null)
          setDraft({ kind: 'note', page: current.page, quote: null, note: '', color: null })
        }}
      />
      {panel === 'goto' && <GotoDialog open onClose={() => setPanel(null)} pageCount={pageCount} current={current.page} outline={bookQuery.data?.outline ?? []} onJump={jump} />}
      <SettingsDialog
        open={panel === 'settings'}
        onClose={() => setPanel(null)}
        theme={prefs.theme}
        zoom={prefs.zoom}
        onTheme={(t) => updatePrefs({ theme: t })}
        onZoom={(dir) => updatePrefs({ zoom: dir === 0 ? 1 : stepZoom(prefs.zoom, dir) })}
      />
    </div>
  )
}

function Status({ text, spin, children }: { text: string; spin?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
      {spin && <Loader2 className="size-6 animate-spin" />}
      <p>{text}</p>
      {children}
    </div>
  )
}
