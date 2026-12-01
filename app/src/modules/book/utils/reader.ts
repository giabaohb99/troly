import type { BookProgress, HighlightColor, Rect } from '@/modules/book/types/book'

// Tiện ích màn đọc sách (QĐ-65): ô highlight theo tỉ lệ trang, chọn vị trí đọc mới nhất, cài đặt đọc trên máy.

export type ReaderTheme = 'white' | 'ivory' | 'sepia' | 'dark'

export const READER_THEMES: { value: ReaderTheme; label: string; page: string; app: string }[] = [
  { value: 'white', label: 'Trắng', page: '#ffffff', app: '#e9eaee' },
  { value: 'ivory', label: 'Giấy ngà', page: '#f8f1e3', app: '#e8dfcc' },
  { value: 'sepia', label: 'Sepia', page: '#eedfc0', app: '#d9c7a2' },
  { value: 'dark', label: 'Tối', page: '#1d1d1f', app: '#0f0f10' },
]

export const HIGHLIGHT_COLORS: { value: HighlightColor; label: string; css: string }[] = [
  { value: 'yellow', label: 'Vàng', css: '#facc15' },
  { value: 'green', label: 'Xanh lá', css: '#4ade80' },
  { value: 'blue', label: 'Xanh dương', css: '#60a5fa' },
  { value: 'pink', label: 'Hồng', css: '#f472b6' },
  { value: 'purple', label: 'Tím', css: '#c084fc' },
]

export const colorCss = (color: HighlightColor | null) => HIGHLIGHT_COLORS.find((c) => c.value === color)?.css ?? HIGHLIGHT_COLORS[0].css

export const ZOOM_STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3]

export function stepZoom(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > current + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? ZOOM_STEPS[0]
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

// Ô chữ của vùng chọn (getClientRects) ra tỉ lệ 0..1 theo khung trang; gộp các ô cùng dòng nằm sát nhau.
export function toPageRects(rects: Box[], page: Box): Rect[] {
  const inside = rects
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .map((r) => {
      const left = Math.max(r.left, page.left)
      const top = Math.max(r.top, page.top)
      const right = Math.min(r.left + r.width, page.left + page.width)
      const bottom = Math.min(r.top + r.height, page.top + page.height)
      return { left, top, right, bottom }
    })
    .filter((r) => r.right > r.left && r.bottom > r.top)
    .sort((a, b) => a.top - b.top || a.left - b.left)
  const merged: typeof inside = []
  for (const r of inside) {
    const last = merged[merged.length - 1]
    const sameLine = last && Math.abs(last.top - r.top) < (r.bottom - r.top) * 0.5 && Math.abs(last.bottom - r.bottom) < (r.bottom - r.top) * 0.5
    if (last && sameLine && r.left <= last.right + 4) {
      last.right = Math.max(last.right, r.right)
      last.top = Math.min(last.top, r.top)
      last.bottom = Math.max(last.bottom, r.bottom)
    } else {
      merged.push({ ...r })
    }
  }
  const round = (v: number) => Math.round(v * 100000) / 100000
  return merged.slice(0, 200).map((r) => [
    round((r.left - page.left) / page.width),
    round((r.top - page.top) / page.height),
    round(Math.min((r.right - r.left) / page.width, 1)),
    round(Math.min((r.bottom - r.top) / page.height, 1)),
  ])
}

export interface LocalProgress {
  page: number
  offset: number
  at: number // ms
}

// Vị trí đọc: máy chủ (đồng bộ điện thoại và web) hay bản trên máy (chưa kịp gửi khi mất mạng), lấy cái mới hơn.
export function pickProgress(server: BookProgress, local: LocalProgress | null): { page: number; offset: number } {
  const serverAt = server.at ? Date.parse(server.at) : 0
  if (local && local.at > serverAt + 1000) return { page: local.page, offset: local.offset }
  return { page: server.page, offset: server.offset }
}

const progressKey = (bookId: number) => `troly.book.${bookId}.progress`

export function loadLocalProgress(bookId: number): LocalProgress | null {
  try {
    const raw = JSON.parse(localStorage.getItem(progressKey(bookId)) ?? 'null') as LocalProgress | null
    return raw && typeof raw.page === 'number' ? raw : null
  } catch {
    return null
  }
}

export function saveLocalProgress(bookId: number, page: number, offset: number): void {
  localStorage.setItem(progressKey(bookId), JSON.stringify({ page, offset, at: Date.now() }))
}

const PREFS_KEY = 'troly.reader'

export interface ReaderPrefs {
  theme: ReaderTheme
  zoom: number
}

export function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<ReaderPrefs>
    const theme = READER_THEMES.some((t) => t.value === raw.theme) ? (raw.theme as ReaderTheme) : 'ivory'
    const zoom = typeof raw.zoom === 'number' && raw.zoom >= ZOOM_STEPS[0] && raw.zoom <= ZOOM_STEPS[ZOOM_STEPS.length - 1] ? raw.zoom : 1
    return { theme, zoom }
  } catch {
    return { theme: 'ivory', zoom: 1 }
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

// Trang đang đọc trong khung cuộn: trang chứa đường ngang ở 1/3 trên màn hình, kèm tỉ lệ đã cuộn trong trang đó.
export function locatePage(tops: number[], heights: number[], scrollTop: number, viewport: number): { page: number; offset: number } {
  const probe = scrollTop + viewport / 3
  let lo = 0
  let hi = tops.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tops[mid] <= probe) lo = mid
    else hi = mid - 1
  }
  const height = heights[lo] || 1
  const offset = Math.min(Math.max((scrollTop - tops[lo]) / height, 0), 1)
  return { page: lo + 1, offset: Math.round(offset * 1000) / 1000 }
}
