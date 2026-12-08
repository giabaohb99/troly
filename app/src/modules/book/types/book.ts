// Kho sách chung (QĐ-65), khớp backend/app/modules/book/service.py.

export interface BookProgress {
  section: number
  paragraph: number
  page: number
  at: string
}

export interface Author {
  id: number
  name: string
}

export interface Book {
  id: number
  cover_url: string | null
  // Bài Cốt lõi (QĐ-69): null là chưa có.
  digest: { status: DigestStatus; minutes: number | null } | null
  title: string
  authors: Author[]
  translator: string | null
  genre: string | null
  genre_pending: boolean
  description: string | null
  language: string | null
  meta_source: 'file' | 'ai' | 'user'
  series_id: number | null
  volume_no: number | null
  source: 'upload' | 'chat' | 'gutenberg' | 'archive' | 'import'
  status: 'processing' | 'ready' | 'failed'
  page_count: number | null
  scanned_pages: number | null
  has_text: boolean
  has_pdf: boolean
  can_edit: boolean
  progress: BookProgress | null
  notes_count: number
  created_at: string
}

export interface SectionInfo {
  seq: number
  title: string
  page_from: number
  page_to: number
  p_from: number
  p_to: number
}

export interface BookDetail extends Book {
  summary: string | null
  sections: SectionInfo[]
  series: { id: number; title: string; volumes: { id: number; volume_no: number; title: string; status: Book['status'] }[] } | null
}

export interface Section extends SectionInfo {
  html: string
}

export interface SeriesEntry {
  id: number
  title: string
  volumes: Book[]
  authors: Author[]
  genre: string | null
  genre_pending: boolean
  meta_source: Book['meta_source']
  translator: string | null
  description: string | null
  cover_url: string | null
  can_edit: boolean
  reading: { book_id: number; volume_no: number } | null
  status: Book['status']
}

export type LibraryEntry = { type: 'book'; book: Book } | { type: 'series'; series: SeriesEntry }

export interface GenreCount {
  genre: string
  value: string | null
  count: number
}

export interface BookList {
  entries: LibraryEntry[]
  genres: GenreCount[]
  suggested_genres: string[]
}

export type AnnotationKind = 'bookmark' | 'highlight' | 'note'
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple'

// Neo theo đoạn (data-i trong HTML) và vị trí ký tự trong đoạn.
export interface Anchor {
  section: number
  start_p: number
  start_off: number
  end_p: number
  end_off: number
  page: number
}

export interface Annotation extends Anchor {
  id: number
  book_id: number
  kind: AnnotationKind
  color: HighlightColor | null
  quote: string | null
  note: string | null
  created_at: string
  updated_at: string
}

export interface AnnotationInput extends Partial<Anchor> {
  kind: AnnotationKind
  section: number
  start_p: number
  color?: HighlightColor | null
  quote?: string | null
  note?: string | null
}

// Tìm trong sách và tra từ (QĐ-67). Đoạn trích đánh dấu chữ khớp bằng **...**.
export interface SearchHit {
  book_id: number
  volume_no: number | null
  section: number
  section_title: string
  paragraph: number
  page: number
  snippet: string
  definition: boolean
  first?: boolean
}

export interface LibraryHit {
  book_id: number
  title: string
  volume_no: number | null
  count: number
  hits: { section: number; paragraph: number; page: number; snippet: string }[]
}

export interface LookupResult {
  term: string
  occurrences: SearchHit[]
  explanation: string | null
  enough: boolean
  sources: { section?: string; title?: string; url?: string }[]
  cached: boolean
}

// Cốt lõi (QĐ-69): bài luận cô đọng, mỗi câu dẫn về đoạn gốc và đã soát.
export type DigestStatus = 'none' | 'processing' | 'ready' | 'failed'
export type DigestKind = 'knowledge' | 'history' | 'fiction' | 'biography' | 'collection'

export interface DigestRef {
  i: number
  page: number
  section: number
}

export interface DigestSentence {
  id: string
  text: string
  refs: DigestRef[]
  // ok: khớp nguồn; fixed: đã sửa theo nguồn; general: câu nối, diễn giải chung.
  check: 'ok' | 'fixed' | 'general'
}

export interface DigestPart {
  id: string
  title: string
  role: 'main' | 'author_view' | 'details' | 'limits' | 'plot' | 'characters'
  chapters: number[]
  paragraphs: DigestSentence[][]
}

export type CardType = 'number' | 'concept' | 'principle' | 'story' | 'warning' | 'character' | 'event' | 'quote'

export interface DigestCard {
  id: string
  type: CardType
  title: string
  text: string
  quote: string
  ref: number
  page: number
  section: number
}

export interface DigestStats {
  sentences: number
  verified: number
  fixed: number
  general: number
  dropped: number
  chapters_total: number
  chapters_covered: number
  words: number
  minutes: number
  cards: Partial<Record<CardType, number>>
}

export interface Digest {
  book_id: number
  status: DigestStatus
  kind: DigestKind
  reading_section: number | null
  progress?: { stage: 'notes' | 'essay' | 'verify'; done: number; total: number } | null
  content?: { overview: DigestSentence[]; parts: DigestPart[]; cards: DigestCard[] } | null
  stats?: DigestStats | null
  error?: string | null
}

export interface SourceParagraph {
  i: number
  page: number
  section: number
  section_title: string
  text: string
}
