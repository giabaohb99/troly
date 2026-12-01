import { useState } from 'react'
import { Bookmark, Highlighter, StickyNote, Trash2 } from 'lucide-react'
import type { Annotation, AnnotationKind, HighlightColor, OutlineItem } from '@/modules/book/types/book'
import { HIGHLIGHT_COLORS, READER_THEMES, type ReaderTheme } from '@/modules/book/utils/reader'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Textarea } from '@/shared/ui/textarea'
import { cn } from '@/shared/utils/cn'

// Các bảng phụ của màn đọc sách (QĐ-65): chọn màu tô, sửa ghi chú, danh sách ghi chú, đi tới trang, cài đặt đọc.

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
export function SelectionBar({ onHighlight, onNote, onCancel }: { onHighlight: (c: HighlightColor) => void; onNote: () => void; onCancel: () => void }) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-3 border-t bg-background/95 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] shadow-lg backdrop-blur"
      onMouseDown={(e) => e.preventDefault()}
    >
      <ColorDots onPick={onHighlight} />
      <Button size="sm" variant="secondary" onClick={onNote}>
        <StickyNote /> Ghi chú
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Bỏ
      </Button>
    </div>
  )
}

export function AnnotationDialog({
  annotation,
  open,
  title,
  onClose,
  onSave,
  onDelete,
}: {
  annotation: Pick<Annotation, 'kind' | 'quote' | 'note' | 'color' | 'page'> | null
  open: boolean
  title: string
  onClose: () => void
  onSave: (note: string, color: HighlightColor | null) => void
  onDelete?: () => void
}) {
  const [note, setNote] = useState(annotation?.note ?? '')
  const [color, setColor] = useState<HighlightColor | null>(annotation?.color ?? null)
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Trang {annotation?.page}</DialogDescription>
        </DialogHeader>
        {annotation?.quote && <blockquote className="max-h-40 overflow-y-auto border-l-4 pl-3 text-sm text-muted-foreground" style={{ borderColor: HIGHLIGHT_COLORS.find((c) => c.value === color)?.css }}>{annotation.quote}</blockquote>}
        {annotation?.kind === 'highlight' && <ColorDots value={color} onPick={setColor} />}
        <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Viết ghi chú..." rows={4} maxLength={5000} />
        <div className="flex justify-between gap-2">
          {onDelete ? (
            <Button variant="ghost" className="text-destructive" onClick={onDelete}>
              <Trash2 /> Xóa
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={() => onSave(note.trim(), color)} disabled={annotation?.kind === 'note' && !note.trim()}>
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
  onAddNote,
}: {
  open: boolean
  onClose: () => void
  items: Annotation[]
  onJump: (page: number) => void
  onEdit: (a: Annotation) => void
  onDelete: (a: Annotation) => void
  onAddNote: () => void
}) {
  const [kind, setKind] = useState<AnnotationKind | 'all'>('all')
  const shown = items.filter((a) => kind === 'all' || a.kind === kind)
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Ghi chú và highlight</DialogTitle>
          <DialogDescription>{items.length ? `${items.length} mục, bấm để tới trang` : 'Chưa có mục nào. Chọn chữ trên trang để tô màu hoặc ghi chú.'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'highlight', 'note', 'bookmark'] as const).map((k) => (
            <Button key={k} size="xs" variant={kind === k ? 'default' : 'secondary'} onClick={() => setKind(k)}>
              {k === 'all' ? 'Tất cả' : KIND_LABEL[k]}
            </Button>
          ))}
          <Button size="xs" variant="outline" className="ml-auto" onClick={onAddNote}>
            <StickyNote /> Ghi chú trang này
          </Button>
        </div>
        <ul className="-mx-2 flex min-h-0 flex-col gap-1 overflow-y-auto">
          {shown.map((a) => {
            const Icon = KIND_ICON[a.kind]
            return (
              <li key={a.id} className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-secondary">
                <button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={() => onJump(a.page)}>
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

export function GotoDialog({
  open,
  onClose,
  pageCount,
  current,
  outline,
  onJump,
}: {
  open: boolean
  onClose: () => void
  pageCount: number
  current: number
  outline: OutlineItem[]
  onJump: (page: number) => void
}) {
  const [value, setValue] = useState(String(current))
  const page = Number(value)
  const valid = Number.isInteger(page) && page >= 1 && page <= pageCount
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Đi tới trang</DialogTitle>
          <DialogDescription>Sách có {pageCount} trang</DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) onJump(page)
          }}
        >
          <Input type="number" inputMode="numeric" min={1} max={pageCount} value={value} onChange={(e) => setValue(e.target.value)} />
          <Button type="submit" disabled={!valid}>
            Đi
          </Button>
        </form>
        {outline.length > 0 && (
          <>
            <p className="text-sm font-medium">Mục lục</p>
            <ul className="-mx-2 min-h-0 overflow-y-auto">
              {outline.map((o, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="flex w-full justify-between gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-secondary"
                    style={{ paddingLeft: `${0.5 + o.level * 1}rem` }}
                    onClick={() => onJump(o.page)}
                  >
                    <span className="min-w-0">{o.title}</span>
                    <span className="shrink-0 text-muted-foreground">{o.page}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function SettingsDialog({
  open,
  onClose,
  theme,
  zoom,
  onTheme,
  onZoom,
}: {
  open: boolean
  onClose: () => void
  theme: ReaderTheme
  zoom: number
  onTheme: (t: ReaderTheme) => void
  onZoom: (dir: 1 | -1 | 0) => void
}) {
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
              onClick={() => onTheme(t.value)}
              className={cn('flex flex-col items-center gap-1 rounded-lg border-2 p-2 text-xs', theme === t.value ? 'border-primary' : 'border-transparent')}
            >
              <span className="flex size-10 items-center justify-center rounded-md border text-base font-serif" style={{ background: t.page, color: t.value === 'dark' ? '#d6d6d6' : '#2b2118' }}>
                Aa
              </span>
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-sm font-medium">Cỡ chữ (thu phóng trang)</p>
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => onZoom(-1)} aria-label="Thu nhỏ">
            A-
          </Button>
          <button type="button" className="min-w-16 text-center text-sm" onClick={() => onZoom(0)}>
            {Math.round(zoom * 100)}%
          </button>
          <Button variant="outline" onClick={() => onZoom(1)} aria-label="Phóng to">
            A+
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
