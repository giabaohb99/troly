import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BookOpen, CircleCheck, Eye, Flag, Loader2, MessageCircle, NotebookPen, RefreshCw, Sparkles, X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ModeSwitch } from '@/modules/book/components/mode-switch'
import { addAnnotation, getBook, getDigest, getParagraphs, reportDigestSentence, startDigest } from '@/modules/book/api/book-api'
import type { CardType, Digest, DigestCard, DigestPart, DigestSentence } from '@/modules/book/types/book'
import { loadReaderPrefs, READER_THEMES } from '@/modules/book/utils/reader'
import { openSessionPath } from '@/modules/chat/utils/sessions'
import { queryKeys } from '@/shared/constants/query-keys'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Textarea } from '@/shared/ui/textarea'
import { cn } from '@/shared/utils/cn'

// Cốt lõi (QĐ-69): bài luận cô đọng của một cuốn, mỗi câu có số trang dẫn về đoạn gốc đã soát. Điện thoại: bấm số
// trang mở tấm đoạn gốc; máy tính: đoạn gốc hiện ở cột bên phải.

const CARD_LABEL: Record<CardType, string> = {
  number: 'Con số',
  concept: 'Khái niệm',
  principle: 'Nguyên tắc',
  story: 'Câu chuyện',
  warning: 'Cảnh báo',
  character: 'Nhân vật',
  event: 'Sự kiện',
  quote: 'Câu nói',
}

const STAGE_TEXT = {
  notes: 'Đang ghi chép từng chương',
  essay: 'Đang viết bài Cốt lõi',
  verify: 'Đang soát từng câu với đoạn gốc',
}

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

function pagesOf(s: DigestSentence) {
  return [...new Set(s.refs.map((r) => r.page))].sort((a, b) => a - b)
}

function Sentence({ s, active, onSource }: { s: DigestSentence; active: boolean; onSource: (s: DigestSentence) => void }) {
  const pages = pagesOf(s)
  return (
    <span className={cn(active && 'rounded bg-amber-200/50 dark:bg-amber-500/20')}>
      {s.text}
      {pages.length > 0 && (
        <button
          type="button"
          onClick={() => onSource(s)}
          className="mx-1 inline-block rounded border border-sky-500/40 px-1 align-[2px] font-sans text-[11px] leading-4 text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
          aria-label={`Xem đoạn gốc trang ${pages.join(', ')}`}
        >
          tr. {pages.join(', ')}
        </button>
      )}{' '}
    </span>
  )
}

function Part({ part, guarded, activeId, onSource }: { part: DigestPart; guarded: boolean; activeId: string | null; onSource: (s: DigestSentence) => void }) {
  const [show, setShow] = useState(false)
  return (
    <section id={part.id} className="scroll-mt-4">
      <h2 className="mt-8 mb-3 font-sans text-[1.15em] font-semibold">{part.title}</h2>
      {guarded && !show ? (
        <div className="rounded-lg border border-dashed p-4 text-center font-sans text-sm opacity-80">
          <p>Phần này kể chuyện sau chỗ đang đọc.</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setShow(true)}>
            <Eye /> Vẫn xem (lộ truyện)
          </Button>
        </div>
      ) : (
        part.paragraphs.map((para, k) => (
          <p key={k} className="mb-[0.9em] text-justify">
            {para.map((s) => (
              <Sentence key={s.id} s={s} active={activeId === s.id} onSource={onSource} />
            ))}
          </p>
        ))
      )}
    </section>
  )
}

function SourcePanel({
  bookId,
  sentence,
  onClose,
}: {
  bookId: number
  sentence: DigestSentence
  // Cột bên phải trên máy tính có nút đóng riêng; trong tấm trên điện thoại thì tấm tự có nút đóng.
  onClose?: () => void
}) {
  const navigate = useNavigate()
  const ids = sentence.refs.map((r) => r.i)
  const query = useQuery({ queryKey: ['book', 'paragraphs', bookId, ids.join(',')], queryFn: () => getParagraphs(bookId, ids), staleTime: Infinity })
  const [reporting, setReporting] = useState(false)
  const [note, setNote] = useState('')
  const report = useMutation({
    mutationFn: () => reportDigestSentence(bookId, sentence.id, note.trim() || null),
    onSuccess: () => {
      toast.success('Đã ghi nhận, câu này sẽ được xem lại.')
      setReporting(false)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const save = useMutation({
    mutationFn: () => {
      const r = sentence.refs[0]
      return addAnnotation(bookId, { kind: 'note', section: r.section, start_p: r.i, end_p: r.i, page: r.page, quote: null, note: sentence.text })
    },
    onSuccess: () => toast.success('Đã lưu vào ghi chú ở đoạn gốc.'),
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <div className="flex flex-col gap-3 font-sans">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {sentence.check === 'fixed' ? 'Câu đã được sửa cho đúng đoạn gốc' : 'Câu đã soát khớp đoạn gốc'}
        </p>
        {onClose && (
          <Button size="icon-sm" variant="ghost" aria-label="Đóng" onClick={onClose}>
            <X />
          </Button>
        )}
      </div>
      {query.isLoading && <Loader2 className="size-5 animate-spin" />}
      {query.data?.map((p) => (
        <div key={p.i} className="rounded-lg border p-3">
          <p className="mb-1 text-xs text-muted-foreground">
            {p.section_title} · trang {p.page}
          </p>
          <p className="font-serif text-[15px] leading-relaxed">{p.text}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => navigate(`/sach/${bookId}?phan=${p.section}&doan=${p.i}`)}>
              <BookOpen /> Đọc tại chỗ này
            </Button>
            <Button size="sm" variant="outline" onClick={() => navigate(`/sach/${bookId}?phan=${p.section}`)}>
              Đọc cả chương
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={() => save.mutate()} disabled={save.isPending || save.isSuccess}>
          <NotebookPen /> {save.isSuccess ? 'Đã lưu' : 'Lưu câu này vào ghi chú'}
        </Button>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setReporting((v) => !v)}>
          <Flag /> Báo câu này sai
        </Button>
      </div>
      {reporting && (
        <div className="flex flex-col gap-2">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sai ở đâu (không bắt buộc)" rows={2} maxLength={1000} />
          <Button size="sm" className="self-end" onClick={() => report.mutate()} disabled={report.isPending}>
            Gửi
          </Button>
        </div>
      )}
    </div>
  )
}

function Cards({ cards, type, onPage }: { cards: DigestCard[]; type: CardType; onPage: (c: DigestCard) => void }) {
  return (
    <ul className="grid gap-2 font-sans sm:grid-cols-2">
      {cards
        .filter((c) => c.type === type)
        .map((c) => (
          <li key={c.id} className="rounded-lg border bg-background/60 p-3 text-sm">
            <p className="font-semibold">{c.title}</p>
            <p className="mt-0.5">{c.text}</p>
            <p className="mt-1 font-serif text-[13px] italic opacity-80">“{c.quote}”</p>
            <button type="button" className="mt-1 text-xs text-sky-700 hover:underline dark:text-sky-300" onClick={() => onPage(c)}>
              Đoạn gốc trang {c.page}
            </button>
          </li>
        ))}
    </ul>
  )
}

export function DigestPage() {
  const bookId = Number(useParams().bookId)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const wide = useWide()
  const [prefs] = useState(loadReaderPrefs)
  const theme = READER_THEMES.find((t) => t.value === prefs.theme) ?? READER_THEMES[1]
  const bookQuery = useQuery({ queryKey: queryKeys.book.detail(bookId), queryFn: () => getBook(bookId) })
  const digestQuery = useQuery({
    queryKey: [...queryKeys.book.detail(bookId), 'digest'],
    queryFn: () => getDigest(bookId),
    refetchInterval: (q) => (q.state.data?.status === 'processing' ? 4000 : false),
  })
  const start = useMutation({
    mutationFn: (force: boolean) => startDigest(bookId, force),
    onSuccess: (d) => qc.setQueryData<Digest>([...queryKeys.book.detail(bookId), 'digest'], d),
    onError: (e: Error) => toast.error(e.message),
  })
  const [source, setSource] = useState<DigestSentence | null>(null)
  const [cardType, setCardType] = useState<CardType | null>(null)
  const [toc, setToc] = useState(false)
  const book = bookQuery.data
  const d = digestQuery.data

  const openCard = (c: DigestCard) => setSource({ id: c.id, text: c.title, refs: [{ i: c.ref, page: c.page, section: c.section }], check: 'ok' })
  const askChat = () =>
    navigate(openSessionPath(), { state: { shared: { text: `Về sách ${book?.title ?? ''}: `, files: [], skipped: 0 } } })

  const content = d?.status === 'ready' ? d.content : null
  const stats = d?.stats
  const reading = d?.reading_section ?? 0
  const guardOf = (part: DigestPart) => d?.kind === 'fiction' && part.role === 'plot' && part.chapters.length > 0 && Math.min(...part.chapters) > reading

  let body: React.ReactNode
  if (!d || !book) body = <Center spin text="Đang mở..." />
  else if (d.status === 'none' || d.status === 'failed')
    body = (
      <Center text={d.status === 'failed' ? d.error ?? 'Dựng Cốt lõi bị lỗi.' : 'Cuốn này chưa có bài Cốt lõi.'}>
        <p className="max-w-sm text-sm opacity-80">
          Bài luận cô đọng đọc khoảng 10 tới 20 phút; mỗi câu có số trang dẫn về đoạn gốc và đã được soát. Dựng một lần, cả nhà dùng chung; mất vài phút.
        </p>
        <Button onClick={() => start.mutate(false)} disabled={start.isPending || book.status !== 'ready'}>
          <Sparkles /> {d.status === 'failed' ? 'Tạo lại Cốt lõi' : 'Tạo Cốt lõi'}
        </Button>
      </Center>
    )
  else if (d.status === 'processing') {
    const p = d.progress
    body = <Center spin text={`${p ? STAGE_TEXT[p.stage] : 'Đang chuẩn bị'}${p && p.total ? ` (${p.done}/${p.total})` : ''}...`}>Có thể rời màn này, xong máy tự lưu.</Center>
  } else if (content && stats)
    body = (
      <div className={cn('flex min-h-0 flex-1', wide && source && 'gap-0')}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <article className="mx-auto max-w-[42rem] px-5 pt-4 pb-24" style={{ fontSize: prefs.fontSize, lineHeight: 1.75, fontFamily: prefs.serif ? "'Noto Serif', 'Times New Roman', serif" : undefined }}>
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-500/12 px-3 py-2 font-sans text-xs text-emerald-800 dark:text-emerald-300">
              <CircleCheck className="size-4 shrink-0" />
              <span>
                {stats.verified}/{stats.sentences} câu khớp nguồn{stats.general ? `, ${stats.general} câu diễn giải chung` : ''} · phủ {stats.chapters_covered}/{stats.chapters_total} chương · {stats.minutes} phút đọc
              </span>
            </div>
            <div className="mb-4 flex flex-wrap gap-1.5 font-sans">
              <Chip active={toc} onClick={() => setToc((v) => !v)} label="Mục lục" />
              {Object.entries(stats.cards).map(([t, n]) => (
                <Chip key={t} active={cardType === t} onClick={() => setCardType(cardType === t ? null : (t as CardType))} label={`${CARD_LABEL[t as CardType]} ${n}`} />
              ))}
            </div>
            {toc && (
              <ol className="mb-4 list-decimal pl-5 font-sans text-sm">
                {content.parts.map((p) => (
                  <li key={p.id}>
                    <a href={`#${p.id}`} className="hover:underline" onClick={() => setToc(false)}>
                      {p.title}
                    </a>
                  </li>
                ))}
              </ol>
            )}
            {cardType && (
              <div className="mb-6">
                <Cards cards={content.cards} type={cardType} onPage={openCard} />
              </div>
            )}
            <p className="mb-[0.9em] text-[1.05em]">
              {content.overview.map((s) => (
                <Sentence key={s.id} s={s} active={source?.id === s.id} onSource={setSource} />
              ))}
            </p>
            {content.parts.map((part) => (
              <Part key={part.id} part={part} guarded={guardOf(part)} activeId={source?.id ?? null} onSource={setSource} />
            ))}
            <div className="mt-10 flex flex-wrap justify-center gap-2 font-sans">
              <Button variant="outline" onClick={askChat}>
                <MessageCircle /> Hỏi về cuốn này
              </Button>
              <Button variant="outline" onClick={() => navigate(`/sach/${bookId}`)}>
                <BookOpen /> Đọc sách
              </Button>
              {book.can_edit && (
                <Button variant="ghost" className="text-muted-foreground" onClick={() => start.mutate(true)}>
                  <RefreshCw /> Dựng lại
                </Button>
              )}
            </div>
          </article>
        </div>
        {wide && source && (
          <aside className="w-[26rem] shrink-0 overflow-y-auto border-l bg-background p-4 text-foreground">
            <SourcePanel bookId={bookId} sentence={source} onClose={() => setSource(null)} />
          </aside>
        )}
      </div>
    )
  else body = <Center text="Bài Cốt lõi trống." />

  return (
    <div className="flex h-dvh flex-col" style={{ background: theme.bg, color: theme.fg }}>
      <header className="z-20 flex shrink-0 flex-col gap-2 border-b bg-background px-2 pt-[max(env(safe-area-inset-top),0.5rem)] pb-2 text-foreground">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Quay lại" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/sach'))}>
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{book?.title ?? 'Sách'}</p>
            <p className="truncate text-xs text-muted-foreground">{book?.authors.map((a) => a.name).join(', ')}</p>
          </div>
        </div>
        <ModeSwitch bookId={bookId} mode="digest" />
      </header>
      {body}
      {!wide && source && (
        <Dialog open onOpenChange={(v) => !v && setSource(null)}>
          <DialogContent className="top-auto bottom-0 max-h-[80dvh] translate-y-0 overflow-y-auto rounded-b-none">
            <DialogHeader className="sr-only">
              <DialogTitle>Đoạn gốc</DialogTitle>
              <DialogDescription>Đoạn sách làm nguồn cho câu này</DialogDescription>
            </DialogHeader>
            <SourcePanel bookId={bookId} sentence={source} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('rounded-full border px-3 py-1 text-xs', active ? 'border-primary bg-primary text-primary-foreground' : 'border-current/30 bg-transparent')}>
      {label}
    </button>
  )
}

function Center({ text, spin, children }: { text: string; spin?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center font-sans">
      {spin && <Loader2 className="size-6 animate-spin" />}
      <p className="font-medium">{text}</p>
      {children}
    </div>
  )
}
