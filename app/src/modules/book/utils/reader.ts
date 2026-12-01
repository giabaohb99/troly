import type { Annotation, BookProgress, HighlightColor } from '@/modules/book/types/book'

// Tiện ích màn đọc sách HTML (QĐ-65): đọc HTML từng phần thành khối, chia đoạn theo highlight, tính vị trí chữ
// được chọn, chọn vị trí đọc mới nhất, cài đặt đọc trên máy.

export interface Block {
  tag: 'h2' | 'h3' | 'p'
  i: number
  page: number
  text: string
}

// Máy chủ chỉ dựng h2, h3, p có data-i, data-page; ở đây vẫn chỉ lấy chữ (textContent), không chèn HTML vào trang.
export function parseSection(html: string): Block[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out: Block[] = []
  for (const el of Array.from(doc.body.children)) {
    const tag = el.tagName.toLowerCase()
    if (tag !== 'h2' && tag !== 'h3' && tag !== 'p') continue
    const i = Number(el.getAttribute('data-i'))
    if (!Number.isInteger(i)) continue
    out.push({ tag, i, page: Number(el.getAttribute('data-page')) || 1, text: el.textContent ?? '' })
  }
  return out
}

export interface Segment {
  text: string
  marks: Annotation[]
}

// Cắt chữ một đoạn theo các highlight phủ lên nó; đoạn chồng nhau thì một khúc có nhiều highlight.
export function segmentsFor(block: Block, highlights: Annotation[]): Segment[] {
  const len = block.text.length
  const ranges = highlights
    .filter((a) => a.start_p <= block.i && block.i <= a.end_p)
    .map((a) => ({ a, from: a.start_p === block.i ? Math.min(a.start_off, len) : 0, to: a.end_p === block.i ? Math.min(a.end_off, len) : len }))
    .filter((r) => r.to > r.from)
  if (!ranges.length) return [{ text: block.text, marks: [] }]
  const cuts = new Set([0, len])
  for (const r of ranges) {
    cuts.add(r.from)
    cuts.add(r.to)
  }
  const points = [...cuts].sort((x, y) => x - y)
  const out: Segment[] = []
  for (let k = 0; k < points.length - 1; k++) {
    const [from, to] = [points[k], points[k + 1]]
    if (to <= from) continue
    out.push({ text: block.text.slice(from, to), marks: ranges.filter((r) => r.from <= from && r.to >= to).map((r) => r.a) })
  }
  return out
}

export type ReaderTheme = 'white' | 'ivory' | 'sepia' | 'dark'

export const READER_THEMES: { value: ReaderTheme; label: string; bg: string; fg: string; muted: string }[] = [
  { value: 'white', label: 'Trắng', bg: '#ffffff', fg: '#1f2328', muted: '#6b7280' },
  { value: 'ivory', label: 'Giấy ngà', bg: '#f8f1e3', fg: '#2b2118', muted: '#7a6a55' },
  { value: 'sepia', label: 'Sepia', bg: '#eedfc0', fg: '#3b2a17', muted: '#7d6545' },
  { value: 'dark', label: 'Tối', bg: '#17181a', fg: '#d8d4cc', muted: '#8b8780' },
]

export const HIGHLIGHT_COLORS: { value: HighlightColor; label: string; css: string }[] = [
  { value: 'yellow', label: 'Vàng', css: '#facc15' },
  { value: 'green', label: 'Xanh lá', css: '#4ade80' },
  { value: 'blue', label: 'Xanh dương', css: '#60a5fa' },
  { value: 'pink', label: 'Hồng', css: '#f472b6' },
  { value: 'purple', label: 'Tím', css: '#c084fc' },
]

export const colorCss = (color: HighlightColor | null) => HIGHLIGHT_COLORS.find((c) => c.value === color)?.css ?? HIGHLIGHT_COLORS[0].css

export const FONT_SIZES = [14, 16, 18, 20, 22, 24, 28, 32]

export function stepFont(current: number, dir: 1 | -1): number {
  if (dir > 0) return FONT_SIZES.find((s) => s > current) ?? FONT_SIZES[FONT_SIZES.length - 1]
  return [...FONT_SIZES].reverse().find((s) => s < current) ?? FONT_SIZES[0]
}

export interface ReaderPrefs {
  theme: ReaderTheme
  fontSize: number
  serif: boolean
}

const PREFS_KEY = 'troly.reader.v2'
const DEFAULT_PREFS: ReaderPrefs = { theme: 'ivory', fontSize: 18, serif: true }

export function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<ReaderPrefs>
    return {
      theme: READER_THEMES.some((t) => t.value === raw.theme) ? (raw.theme as ReaderTheme) : DEFAULT_PREFS.theme,
      fontSize: FONT_SIZES.includes(raw.fontSize ?? 0) ? (raw.fontSize as number) : DEFAULT_PREFS.fontSize,
      serif: typeof raw.serif === 'boolean' ? raw.serif : DEFAULT_PREFS.serif,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

export interface Position {
  section: number
  paragraph: number
  page: number
}

interface LocalPosition extends Position {
  at: number
}

const positionKey = (bookId: number) => `troly.book.${bookId}.position`

export function loadLocalPosition(bookId: number): LocalPosition | null {
  try {
    const raw = JSON.parse(localStorage.getItem(positionKey(bookId)) ?? 'null') as LocalPosition | null
    return raw && typeof raw.section === 'number' ? raw : null
  } catch {
    return null
  }
}

export function saveLocalPosition(bookId: number, pos: Position): void {
  localStorage.setItem(positionKey(bookId), JSON.stringify({ ...pos, at: Date.now() }))
}

// Vị trí đọc: máy chủ (đồng bộ điện thoại và web) hay bản trên máy (chưa kịp gửi khi mất mạng), lấy cái mới hơn.
export function pickPosition(server: BookProgress | null, local: LocalPosition | null): Position | null {
  const serverAt = server ? Date.parse(server.at) : 0
  if (local && (!server || local.at > serverAt + 1000)) return { section: local.section, paragraph: local.paragraph, page: local.page }
  return server ? { section: server.section, paragraph: server.paragraph, page: server.page } : null
}

// Vị trí ký tự của (node, offset) tính từ đầu một đoạn: đoạn có thể đã chia thành nhiều thẻ mark.
export function offsetWithin(container: Node, node: Node, offset: number): number {
  const range = document.createRange()
  range.selectNodeContents(container)
  try {
    range.setEnd(node, offset)
  } catch {
    return 0
  }
  return range.toString().length
}
