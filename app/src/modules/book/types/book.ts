// Kho sách (QĐ-65), khớp backend/app/modules/book/service.py.

export interface BookProgress {
  page: number
  offset: number
  at: string | null
}

export interface Book {
  id: number
  title: string
  author: string | null
  genre: string | null
  description: string | null
  language: string | null
  source: 'upload' | 'chat' | 'gutenberg' | 'archive'
  source_url: string | null
  status: 'processing' | 'ready' | 'failed'
  page_count: number | null
  has_text: boolean
  has_summary: boolean
  file_id: number | null
  progress: BookProgress
  notes_count: number | null
  created_at: string
  updated_at: string
}

export interface OutlineItem {
  title: string
  page: number
  level: number
}

export interface BookDetail extends Book {
  outline: OutlineItem[]
  summary: string | null
}

export interface GenreCount {
  genre: string
  value: string | null
  count: number
}

export interface BookList {
  items: Book[]
  genres: GenreCount[]
  suggested_genres: string[]
}

export type AnnotationKind = 'bookmark' | 'highlight' | 'note'
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple'
// Ô tô trên trang, tỉ lệ 0..1: [x, y, rộng, cao].
export type Rect = [number, number, number, number]

export interface Annotation {
  id: number
  book_id: number
  kind: AnnotationKind
  page: number
  color: HighlightColor | null
  quote: string | null
  note: string | null
  rects: Rect[]
  created_at: string
  updated_at: string
}

export interface AnnotationInput {
  kind: AnnotationKind
  page: number
  color?: HighlightColor | null
  quote?: string | null
  note?: string | null
  rects?: Rect[] | null
}
