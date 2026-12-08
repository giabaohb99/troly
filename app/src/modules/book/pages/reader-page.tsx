import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, ListTree, Loader2, NotebookPen, Search, StickyNote, Type } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import { Files } from '@/core/native/files'
import { addAnnotation, deleteAnnotation, getBook, getDownload, getSection, listAnnotations, retryBook, saveProgress, updateAnnotation } from '@/modules/book/api/book-api'
import { AnnotationDialog, type Draft, NotesPanel, SelectionBar, SettingsDialog, TocDialog } from '@/modules/book/components/reader-panels'
import { ModeSwitch } from '@/modules/book/components/mode-switch'
import { LookupPanel, SearchPanel } from '@/modules/book/components/search-panels'
import type { Anchor, Annotation, AnnotationInput, HighlightColor, SearchHit } from '@/modules/book/types/book'
import {
  type Block,
  colorCss,
  loadLocalPosition,
  loadReaderPrefs,
  offsetWithin,
  parseSection,
  pickPosition,
  type Position,
  READER_THEMES,
  type ReaderPrefs,
  saveLocalPosition,
  saveReaderPrefs,
  segmentsFor,
} from '@/modules/book/utils/reader'
import { queryKeys } from '@/shared/constants/query-keys'
import { Button } from '@/shared/ui/button'

// Màn đọc sách (QĐ-65): đọc bản HTML trích từ PDF theo từng phần (chương), chữ chảy theo khổ màn hình; màu trang
// trắng, giấy ngà, sepia, tối; cỡ chữ. Vị trí đọc (phần, đoạn) lưu trên máy và máy chủ nên điện thoại và web về
// cùng chỗ. Chọn chữ để tô màu hoặc ghi chú; ghi chú, highlight, đánh dấu là của riêng tài khoản đang đọc.

const EMPTY: Annotation[] = []

type Pending = Draft & { anchor?: Anchor }

const Paragraph = memo(function Paragraph({ block, highlights, noted, marked, onMark }: { block: Block; highlights: Annotation[]; noted: boolean; marked: boolean; onMark: (a: Annotation) => void }) {
  const Tag = block.tag
  const segments = segmentsFor(block, highlights)
  const cls = block.tag === 'p' ? 'mb-[0.9em] text-justify [hyphens:auto]' : block.tag === 'h2' ? 'mt-[1.6em] mb-[0.8em] text-[1.35em] font-bold leading-snug' : 'mt-[1.2em] mb-[0.6em] text-[1.12em] font-semibold'
  return (
    <Tag data-i={block.i} data-page={block.page} className={`relative ${cls}`}>
      {marked && <Bookmark className="absolute top-1 -left-5 size-3.5 fill-red-500 text-red-500" aria-label="Đã đánh dấu" />}
      {segments.map((s, k) =>
        s.marks.length ? (
          <mark
            key={k}
            onClick={() => onMark(s.marks[s.marks.length - 1])}
            className="cursor-pointer rounded-[2px] text-inherit"
            style={{ background: `color-mix(in srgb, ${colorCss(s.marks[s.marks.length - 1].color)} 45%, transparent)` }}
          >
            {s.text}
          </mark>
        ) : (
          <span key={k}>{s.text}</span>
        ),
      )}
      {noted && <StickyNote className="ml-1 inline size-3.5 align-baseline opacity-60" aria-label="Có ghi chú" />}
    </Tag>
  )
})

// Đổi tập trong bộ sách là đổi đường dẫn: dựng lại màn từ đầu để không lẫn vị trí của tập trước.
export function ReaderPage() {
  const bookId = Number(useParams().bookId)
  return <Reader key={bookId} bookId={bookId} />
}

function Reader({ bookId }: { bookId: number }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const bookQuery = useQuery({
    queryKey: queryKeys.book.detail(bookId),
    queryFn: () => getBook(bookId),
    refetchInterval: (q) => (q.state.data?.status === 'processing' ? 5000 : false),
  })
  const notesQuery = useQuery({ queryKey: queryKeys.book.annotations(bookId), queryFn: () => listAnnotations(bookId) })
  const book = bookQuery.data
  const notes = notesQuery.data ?? EMPTY

  const [seq, setSeq] = useState<number | null>(null)
  const target = useRef<{ paragraph: number } | null>(null)
  const sectionQuery = useQuery({
    queryKey: [...queryKeys.book.detail(bookId), 'section', seq],
    queryFn: () => getSection(bookId, seq!),
    enabled: seq !== null && book?.status === 'ready',
    staleTime: Infinity,
  })
  const blocks = useMemo(() => (sectionQuery.data ? parseSection(sectionQuery.data.html) : []), [sectionQuery.data])
  const [prefs, setPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const [selection, setSelection] = useState<{ anchor: Anchor; quote: string } | null>(null)
  const [draft, setDraft] = useState<Pending | null>(null)
  const [panel, setPanel] = useState<'notes' | 'toc' | 'settings' | 'search' | null>(null)
  const [lookup, setLookup] = useState<{ term: string; anchor: Anchor } | null>(null)
  const [position, setPosition] = useState<Position | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Mở sách: về phần, đoạn đang đọc (máy chủ hoặc máy, lấy bản mới hơn); ?phan=&doan= từ trợ lý hoặc ghi chú.
  useEffect(() => {
    if (!book || book.status !== 'ready' || seq !== null || !book.sections.length) return
    // ?phan=&doan= từ kết quả tìm, tra (QĐ-67); ?trang= từ trợ lý.
    const askedSection = Number(params.get('phan'))
    const askedParagraph = Number(params.get('doan'))
    if (askedSection && book.sections.some((s) => s.seq === askedSection)) {
      target.current = { paragraph: askedParagraph || book.sections.find((s) => s.seq === askedSection)!.p_from }
      setSeq(askedSection)
      return
    }
    const askedPage = Number(params.get('trang'))
    const fromPage = askedPage ? book.sections.find((s) => s.page_from <= askedPage && askedPage <= s.page_to) : undefined
    const pos = pickPosition(book.progress, loadLocalPosition(book.id))
    const start = fromPage ? { section: fromPage.seq, paragraph: fromPage.p_from } : pos ?? { section: book.sections[0].seq, paragraph: book.sections[0].p_from }
    target.current = { paragraph: start.paragraph }
    setSeq(book.sections.some((s) => s.seq === start.section) ? start.section : book.sections[0].seq)
  }, [book, seq, params])

  // Đoạn đầu tiên còn thấy ở mép trên khung đọc: vị trí đọc hiện tại.
  const readPosition = useCallback(() => {
    const el = scrollRef.current
    if (!el || seq === null) return
    const top = el.scrollTop + 8
    const nodes = el.querySelectorAll<HTMLElement>('[data-i]')
    let found: HTMLElement | null = nodes[0] ?? null
    for (const n of nodes) {
      if (n.offsetTop + n.offsetHeight > top) {
        found = n
        break
      }
    }
    if (!found) return
    setPosition({ section: seq, paragraph: Number(found.dataset.i), page: Number(found.dataset.page) || 1 })
  }, [seq])

  // Phần mới hiện ra: cuộn tới đoạn cần tới (hoặc đầu phần).
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !blocks.length) return
    const want = target.current?.paragraph
    target.current = null
    const node = want !== undefined ? el.querySelector<HTMLElement>(`[data-i="${want}"]`) : null
    el.scrollTop = node ? node.offsetTop - 12 : 0
    readPosition()
  }, [blocks, readPosition])

  const raf = useRef(0)
  const onScroll = () => {
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(readPosition)
  }

  // Lưu vị trí: ngay trên máy, dừng đọc 1,5 giây thì lên máy chủ.
  const pending = useRef<Position | null>(null)
  const flush = useCallback(() => {
    const p = pending.current
    if (!p) return
    pending.current = null
    void saveProgress(bookId, p.section, p.paragraph, p.page).catch(() => undefined)
  }, [bookId])
  useEffect(() => {
    if (!position) return
    saveLocalPosition(bookId, position)
    pending.current = position
    const t = window.setTimeout(flush, 1500)
    return () => window.clearTimeout(t)
  }, [position, bookId, flush])
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
      void qc.invalidateQueries({ queryKey: queryKeys.book.all })
    }
  }, [flush, qc])

  // Chọn chữ trong nội dung sách: hiện thanh tô màu.
  useEffect(() => {
    let timer = 0
    const read = () => {
      const sel = document.getSelection()
      const root = scrollRef.current
      if (!sel || sel.isCollapsed || !sel.rangeCount || !root || seq === null) return setSelection(null)
      const range = sel.getRangeAt(0)
      const el = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>('[data-i]') ?? null
      const startEl = el(range.startContainer)
      const endEl = el(range.endContainer)
      if (!startEl || !endEl || !root.contains(startEl) || !root.contains(endEl)) return setSelection(null)
      const quote = sel.toString().replace(/\s+/g, ' ').trim()
      if (!quote) return setSelection(null)
      setSelection({
        quote: quote.slice(0, 2000),
        anchor: {
          section: seq,
          start_p: Number(startEl.dataset.i),
          start_off: offsetWithin(startEl, range.startContainer, range.startOffset),
          end_p: Number(endEl.dataset.i),
          end_off: offsetWithin(endEl, range.endContainer, range.endOffset),
          page: Number(startEl.dataset.page) || 1,
        },
      })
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
  }, [seq])

  const setNotes = (fn: (items: Annotation[]) => Annotation[]) => qc.setQueryData<Annotation[]>(queryKeys.book.annotations(bookId), (old) => fn(old ?? []))
  const sortNotes = (items: Annotation[]) => [...items].sort((x, y) => x.start_p - y.start_p || x.start_off - y.start_off || x.id - y.id)
  const addMutation = useMutation({
    mutationFn: (body: AnnotationInput) => addAnnotation(bookId, body),
    onSuccess: (a) => setNotes((items) => sortNotes([...items.filter((x) => x.id !== a.id), a])),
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
    addMutation.mutate({ kind: 'highlight', ...selection.anchor, color, quote: selection.quote })
    clearSelection()
  }

  const inSection = useMemo(() => notes.filter((a) => a.section === seq), [notes, seq])
  const highlights = useMemo(() => inSection.filter((a) => a.kind === 'highlight'), [inSection])
  const notedParagraphs = useMemo(() => new Set(inSection.filter((a) => a.note).map((a) => a.end_p)), [inSection])
  const marked = useMemo(() => new Set(inSection.filter((a) => a.kind === 'bookmark').map((a) => a.start_p)), [inSection])
  const byParagraph = useMemo(() => {
    const map = new Map<number, Annotation[]>()
    for (const b of blocks) {
      const list = highlights.filter((a) => a.start_p <= b.i && b.i <= a.end_p)
      if (list.length) map.set(b.i, list)
    }
    return map
  }, [blocks, highlights])
  const currentBookmark = position ? notes.find((a) => a.kind === 'bookmark' && a.start_p === position.paragraph) : undefined

  const sections = book?.sections ?? []
  const sectionIdx = sections.findIndex((s) => s.seq === seq)
  const prev = sectionIdx > 0 ? sections[sectionIdx - 1] : null
  const next = sectionIdx >= 0 && sectionIdx < sections.length - 1 ? sections[sectionIdx + 1] : null

  // Đọc gần hết phần: tải sẵn phần sau.
  useEffect(() => {
    if (next) void qc.prefetchQuery({ queryKey: [...queryKeys.book.detail(bookId), 'section', next.seq], queryFn: () => getSection(bookId, next.seq), staleTime: Infinity })
  }, [next, bookId, qc])

  const goSection = (s: number, paragraph?: number) => {
    setPanel(null)
    clearSelection()
    if (s === seq) {
      const node = paragraph !== undefined ? scrollRef.current?.querySelector<HTMLElement>(`[data-i="${paragraph}"]`) : null
      if (scrollRef.current) scrollRef.current.scrollTop = node ? node.offsetTop - 12 : 0
      return
    }
    target.current = paragraph !== undefined ? { paragraph } : null
    setSeq(s)
  }

  // Kết quả tìm, tra: cùng sách thì cuộn tới đoạn đó; tập khác trong bộ thì mở tập đó đúng đoạn.
  const jumpToHit = (h: SearchHit) => {
    setLookup(null)
    if (h.book_id === bookId) goSection(h.section, h.paragraph)
    else navigate(`/sach/${h.book_id}?phan=${h.section}&doan=${h.paragraph}`)
  }

  const download = async () => {
    try {
      const { url, name } = await getDownload(bookId)
      await Files.open({ url, name: name || 'sach.pdf', mime: 'application/pdf' })
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const updatePrefs = (change: Partial<ReaderPrefs>) =>
    setPrefs((p) => {
      const merged = { ...p, ...change }
      saveReaderPrefs(merged)
      return merged
    })

  const theme = READER_THEMES.find((t) => t.value === prefs.theme) ?? READER_THEMES[1]
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/sach'))

  let status: React.ReactNode = null
  if (bookQuery.isError) status = <Status text="Không tìm thấy sách này." />
  else if (!book) status = <Status spin text="Đang mở sách..." />
  else if (book.status === 'processing')
    status = <Status spin text={book.scanned_pages && book.page_count ? `Đang đọc chữ trong sách: ${book.scanned_pages}/${book.page_count} trang` : 'Đang chuẩn bị sách...'} />
  else if (book.status === 'failed' || !sections.length)
    status = (
      <Status text="Chưa đọc được chữ trong sách này.">
        {book.can_edit && (
          <Button size="sm" onClick={() => retryBook(book.id).then(() => bookQuery.refetch())}>
            Thử lại
          </Button>
        )}
      </Status>
    )
  else if (sectionQuery.isError) status = <Status text="Không tải được phần này, kiểm tra mạng rồi thử lại." />
  else if (!blocks.length) status = <Status spin text="Đang tải..." />

  const current = sections[sectionIdx]
  return (
    <div className="flex h-dvh flex-col" style={{ background: theme.bg, color: theme.fg }}>
      <header className="z-20 flex shrink-0 flex-wrap items-center gap-1 border-b bg-background px-2 pt-[max(env(safe-area-inset-top),0.5rem)] pb-2 text-foreground">
        <Button size="icon" variant="ghost" aria-label="Quay lại" onClick={goBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{book?.title ?? 'Sách'}</p>
          <p className="truncate text-xs text-muted-foreground">{current?.title ?? book?.authors.map((a) => a.name).join(', ')}</p>
        </div>
        {book?.status === 'ready' && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={currentBookmark ? 'Bỏ đánh dấu' : 'Đánh dấu chỗ này'}
              onClick={() => (currentBookmark ? deleteMutation.mutate(currentBookmark) : position && addMutation.mutate({ kind: 'bookmark', section: position.section, start_p: position.paragraph, page: position.page }))}
            >
              {currentBookmark ? <BookmarkCheck className="text-red-500" /> : <Bookmark />}
            </Button>
            <Button size="icon" variant="ghost" aria-label="Tìm trong sách" onClick={() => setPanel('search')}>
              <Search />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Mục lục" onClick={() => setPanel('toc')}>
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
        {book?.status === 'ready' && (
          <div className="basis-full pt-1">
            <ModeSwitch bookId={bookId} mode="read" />
          </div>
        )}
      </header>
      {status ?? (
        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" onScroll={onScroll}>
          <article
            className="mx-auto max-w-[40rem] px-6 pt-6 pb-28"
            style={{ fontSize: prefs.fontSize, lineHeight: 1.7, fontFamily: prefs.serif ? "'Noto Serif', 'Times New Roman', 'Liberation Serif', serif" : undefined }}
          >
            {prev && (
              <button type="button" className="mb-6 flex w-full items-center gap-1 text-left text-sm" style={{ color: theme.muted }} onClick={() => goSection(prev.seq)}>
                <ChevronLeft className="size-4 shrink-0" /> <span className="truncate">{prev.title}</span>
              </button>
            )}
            {blocks.map((b) => (
              <Paragraph key={b.i} block={b} highlights={byParagraph.get(b.i) ?? EMPTY} noted={notedParagraphs.has(b.i)} marked={marked.has(b.i)} onMark={(a) => setDraft(a)} />
            ))}
            {next ? (
              <Button variant="outline" className="mt-8 h-auto w-full justify-between py-3 whitespace-normal" onClick={() => goSection(next.seq)}>
                <span className="text-left">Phần sau: {next.title}</span>
                <ChevronRight />
              </Button>
            ) : (
              <p className="mt-10 text-center text-sm" style={{ color: theme.muted }}>
                Hết sách
              </p>
            )}
          </article>
        </div>
      )}
      {position && !selection && book?.page_count && (
        <button
          type="button"
          onClick={() => setPanel('toc')}
          className="fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-xs text-white"
        >
          Trang {position.page} / {book.page_count}
        </button>
      )}
      {selection && (
        <SelectionBar
          onHighlight={highlight}
          onNote={() => {
            setDraft({ kind: 'highlight', page: selection.anchor.page, quote: selection.quote, note: '', color: 'yellow', anchor: selection.anchor })
            clearSelection()
          }}
          onLookup={() => {
            setLookup({ term: selection.quote.slice(0, 120), anchor: selection.anchor })
            clearSelection()
          }}
          onCancel={clearSelection}
        />
      )}
      {draft && (
        <AnnotationDialog
          key={draft.id ?? 'new'}
          draft={draft}
          title={draft.id ? (draft.kind === 'note' ? 'Ghi chú' : 'Đoạn đã tô') : 'Tô và ghi chú'}
          onClose={() => setDraft(null)}
          onSave={(note, color) => {
            if (draft.id) updateMutation.mutate({ id: draft.id, note, color })
            else if (draft.anchor) addMutation.mutate({ kind: draft.kind, ...draft.anchor, quote: draft.quote, note: note || null, color })
            setDraft(null)
          }}
          onDelete={
            draft.id
              ? () => {
                  const found = notes.find((a) => a.id === draft.id)
                  if (found) deleteMutation.mutate(found)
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
        onJump={(a) => goSection(a.section, a.start_p)}
        onEdit={(a) => {
          setPanel(null)
          setDraft(a)
        }}
        onDelete={(a) => deleteMutation.mutate(a)}
      />
      {book && panel === 'toc' && (
        <TocDialog
          open
          onClose={() => setPanel(null)}
          book={book}
          current={seq ?? 0}
          onSection={(s) => goSection(s)}
          onVolume={(id) => {
            setPanel(null)
            navigate(`/sach/${id}`, { replace: true })
          }}
          onDownload={() => void download()}
        />
      )}
      {panel === 'search' && book && (
        <SearchPanel bookId={bookId} isSeries={Boolean(book.series)} initial="" onClose={() => setPanel(null)} onJump={jumpToHit} />
      )}
      {lookup && (
        <LookupPanel
          bookId={bookId}
          term={lookup.term}
          paragraph={lookup.anchor.start_p}
          onClose={() => setLookup(null)}
          onJump={jumpToHit}
          onSaveNote={(note) =>
            addMutation.mutate({
              kind: 'note',
              section: lookup.anchor.section,
              start_p: lookup.anchor.start_p,
              end_p: lookup.anchor.start_p,
              page: lookup.anchor.page,
              quote: lookup.term,
              note: `${lookup.term}: ${note}`,
            })
          }
        />
      )}
      <SettingsDialog open={panel === 'settings'} onClose={() => setPanel(null)} prefs={prefs} onChange={updatePrefs} />
    </div>
  )
}

function Status({ text, spin, children }: { text: string; spin?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm opacity-80">
      {spin && <Loader2 className="size-6 animate-spin" />}
      <p>{text}</p>
      {children}
    </div>
  )
}
