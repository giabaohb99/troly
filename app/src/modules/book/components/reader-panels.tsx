import { useState } from 'react'
import { Bookmark, BookSearch, Download, Highlighter, StickyNote, Trash2 } from 'lucide-react'
import type { Annotation, AnnotationKind, BookDetail, HighlightColor } from '@/modules/book/types/book'
import { FONT_SIZES, HIGHLIGHT_COLORS, READER_THEMES, type ReaderPrefs } from '@/modules/book/utils/reader'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Switch } from '@/shared/ui/switch'
import { Textarea } from '@/shared/ui/textarea'
import { cn } from '@/shared/utils/cn'

// Các bảng phụ của màn đọc sách (QĐ-65): chọn màu tô, sửa ghi chú, danh sách ghi chú, mục lục, cài đặt đọc.

export function ColorDots({ value, onPick }: { value?: HighlightColor | null; onPick: (c: HighlightColor) => void }) {
  return (
    <div className="flex gap-2">
      {HIGHLIGHT_COLORS.map((c) => (
        <button
          key={c.value}
          type="button"
          aria-label={`Tô ${c.label.toLowerCase()}`}
          onClick={() => onPick(c.value)}
          className={cn('size-8 rounded-full border-2 border-transparent', value === c.value && 'border-foreground')}
          style={{ background: c.css }}
        />
      ))}
    </div>
  )
}

// Thanh hiện khi đang chọn chữ: tô màu, tô kèm ghi chú.
export function SelectionBar({
  onHighlight,
  onNote,
  onLookup,
  onCancel,
}: {
  onHighlight: (c: HighlightColor) => void
  onNote: () => void
  onLookup: () => void
  onCancel: () => void
}) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t bg-background/95 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] text-foreground shadow-lg backdrop-blur"
      onMouseDown={(e) => e.preventDefault()}
    >
      <ColorDots onPick={onHighlight} />
      <div className="flex gap-1">
        <Button size="sm" variant="default" onClick={onLookup}>
          <BookSearch /> Tra
        </Button>
        <Button size="sm" variant="secondary" onClick={onNote}>
          <StickyNote /> Ghi chú
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Bỏ
        </Button>
      </div>
    </div>
  )
}

export interface Draft {
  id?: number
  kind: AnnotationKind
  page: number
  quote: string | null
  note: string | null
  color: HighlightColor | null
}

export function AnnotationDialog({
  draft,
  title,
  onClose,
  onSave,
  onDelete,
}: {
  draft: Draft
  title: string
  onClose: () => void
  onSave: (note: string, color: HighlightColor | null) => void
  onDelete?: () => void
}) {
  const [note, setNote] = useState(draft.note ?? '')
  const [color, setColor] = useState<HighlightColor | null>(draft.color)
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Trang {draft.page}</DialogDescription>
        </DialogHeader>
        {draft.quote && (
          <blockquote className="max-h-40 overflow-y-auto border-l-4 pl-3 text-sm text-muted-foreground" style={{ borderColor: HIGHLIGHT_COLORS.find((c) => c.value === color)?.css }}>
            {draft.quote}
          </blockquote>
        )}
        {draft.kind === 'highlight' && <ColorDots value={color} onPick={setColor} />}
        <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Viết ghi chú..." rows={4} maxLength={5000} />
        <div className="flex justify-between gap-2">
          {onDelete ? (
            <Button variant="ghost" className="text-destructive" onClick={onDelete}>
              <Trash2 /> Xóa
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={() => onSave(note.trim(), color)} disabled={draft.kind === 'note' && !note.trim()}>
            Lưu
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

const KIND_LABEL: Record<AnnotationKind, string> = { highlight: 'Highlight', note: 'Ghi chú', bookmark: 'Đánh dấu' }
const KIND_ICON = { highlight: Highlighter, note: StickyNote, bookmark: Bookmark }

export function NotesPanel({
  open,
  onClose,
  items,
  onJump,
  onEdit,
  onDelete,
}: {
  open: boolean
  onClose: () => void
  items: Annotation[]
  onJump: (a: Annotation) => void
  onEdit: (a: Annotation) => void
  onDelete: (a: Annotation) => void
}) {
  const [kind, setKind] = useState<AnnotationKind | 'all'>('all')
  const shown = items.filter((a) => kind === 'all' || a.kind === kind)
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Ghi chú và highlight</DialogTitle>
          <DialogDescription>
            {items.length ? `${items.length} mục, chỉ tài khoản này thấy; bấm để tới chỗ đó` : 'Chưa có mục nào. Chọn chữ để tô màu hoặc ghi chú.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'highlight', 'note', 'bookmark'] as const).map((k) => (
            <Button key={k} size="xs" variant={kind === k ? 'default' : 'secondary'} onClick={() => setKind(k)}>
              {k === 'all' ? 'Tất cả' : KIND_LABEL[k]}
            </Button>
          ))}
        </div>
        <ul className="-mx-2 flex min-h-0 flex-col gap-1 overflow-y-auto">
          {shown.map((a) => {
            const Icon = KIND_ICON[a.kind]
            return (
              <li key={a.id} className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-secondary">
                <button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={() => onJump(a)}>
                  <Icon className="mt-0.5 size-4 shrink-0" style={a.kind === 'highlight' ? { color: HIGHLIGHT_COLORS.find((c) => c.value === a.color)?.css } : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="text-xs text-muted-foreground">Trang {a.page}</span>
                    {a.quote && <span className="line-clamp-3 block text-sm">{a.quote}</span>}
                    {a.note && <span className="block text-sm text-primary">{a.note}</span>}
                  </span>
                </button>
                {a.kind !== 'bookmark' && (
                  <Button size="icon-sm" variant="ghost" aria-label="Sửa" onClick={() => onEdit(a)}>
                    <StickyNote />
                  </Button>
                )}
                <Button size="icon-sm" variant="ghost" aria-label="Xóa" onClick={() => onDelete(a)}>
                  <Trash2 />
                </Button>
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

export function TocDialog({
  open,
  onClose,
  book,
  current,
  onSection,
  onVolume,
  onDownload,
}: {
  open: boolean
  onClose: () => void
  book: BookDetail
  current: number
  onSection: (seq: number) => void
  onVolume: (bookId: number) => void
  onDownload: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Mục lục</DialogTitle>
          <DialogDescription>
            {book.page_count ? `${book.page_count} trang` : ''}
            {book.series ? ` · ${book.series.title}, tập ${book.volume_no}` : ''}
          </DialogDescription>
        </DialogHeader>
        {book.series && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {book.series.volumes.map((v) => (
              <Button key={v.id} size="xs" variant={v.id === book.id ? 'default' : 'secondary'} disabled={v.status !== 'ready'} onClick={() => onVolume(v.id)}>
                Tập {v.volume_no}
              </Button>
            ))}
          </div>
        )}
        <ul className="-mx-2 min-h-0 overflow-y-auto">
          {book.sections.map((s) => (
            <li key={s.seq}>
              <button
                type="button"
                className={cn('flex w-full justify-between gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-secondary', s.seq === current && 'bg-secondary font-medium text-primary')}
                onClick={() => onSection(s.seq)}
              >
                <span className="min-w-0">{s.title}</span>
                <span className="shrink-0 text-muted-foreground">{s.page_from}</span>
              </button>
            </li>
          ))}
        </ul>
        {book.has_pdf && (
          <Button variant="outline" onClick={onDownload}>
            <Download /> Tải tệp PDF gốc
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function SettingsDialog({ open, onClose, prefs, onChange }: { open: boolean; onClose: () => void; prefs: ReaderPrefs; onChange: (next: Partial<ReaderPrefs>) => void }) {
  const idx = FONT_SIZES.indexOf(prefs.fontSize)
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cài đặt đọc</DialogTitle>
          <DialogDescription>Lưu trên máy này</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium">Màu trang</p>
        <div className="grid grid-cols-4 gap-2">
          {READER_THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => onChange({ theme: t.value })}
              className={cn('flex flex-col items-center gap-1 rounded-lg border-2 p-2 text-xs', prefs.theme === t.value ? 'border-primary' : 'border-transparent')}
            >
              <span className="flex size-10 items-center justify-center rounded-md border font-serif text-base" style={{ background: t.bg, color: t.fg }}>
                Aa
              </span>
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-sm font-medium">Cỡ chữ</p>
        <div className="flex items-center gap-3">
          <Button variant="outline" disabled={idx <= 0} onClick={() => onChange({ fontSize: FONT_SIZES[Math.max(idx - 1, 0)] })} aria-label="Chữ nhỏ hơn">
            A-
          </Button>
          <span className="min-w-12 text-center text-sm">{prefs.fontSize}</span>
          <Button variant="outline" disabled={idx >= FONT_SIZES.length - 1} onClick={() => onChange({ fontSize: FONT_SIZES[Math.min(idx + 1, FONT_SIZES.length - 1)] })} aria-label="Chữ to hơn">
            A+
          </Button>
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          Chữ có chân (kiểu sách in)
          <Switch checked={prefs.serif} onCheckedChange={(v) => onChange({ serif: v })} />
        </label>
      </DialogContent>
    </Dialog>
  )
}
