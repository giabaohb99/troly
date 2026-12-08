import { apiDelete, apiGet, apiPatch, apiPost, apiPut, toQuery } from '@/core/api/http-client'
import type { Annotation, AnnotationInput, Author, BookDetail, BookList, BookProgress, Digest, LibraryHit, LookupResult, SearchHit, Section, SourceParagraph } from '@/modules/book/types/book'
import { uploadFile } from '@/shared/api/upload-api'

// Kho sách chung (QĐ-65): /books.
export const listBooks = (q: string, genre: string, authorId: number | null) =>
  apiGet<BookList>(`/books${toQuery({ q: q || undefined, genre: genre || undefined, author_id: authorId ?? undefined })}`)
export const listAuthors = () => apiGet<{ items: (Author & { books: number })[] }>('/books/authors').then((r) => r.items)
export const getBook = (id: number) => apiGet<BookDetail>(`/books/${id}`)
export const getSection = (id: number, seq: number) => apiGet<Section>(`/books/${id}/sections/${seq}`)

export interface BookPatch {
  title?: string
  authors?: string[]
  translator?: string | null
  genre?: string | null
  description?: string | null
  series_title?: string
  approve_genre?: boolean
}
// Tìm trong sách, tra từ (QĐ-67).
export const searchBook = (id: number, q: string, series: boolean) =>
  apiGet<{ q: string; total: number; hits: SearchHit[] }>(`/books/${id}/search${toQuery({ q, series: series || undefined })}`)
export const searchLibrary = (q: string) => apiGet<{ items: LibraryHit[] }>(`/books/search${toQuery({ q })}`).then((r) => r.items)
export const lookupTerm = (id: number, term: string, paragraph: number | null) => apiPost<LookupResult>(`/books/${id}/lookup`, { term, paragraph })
export const lookupWeb = (id: number, term: string) =>
  apiPost<{ term: string; explanation: string; sources: { title: string; url: string }[]; cached: boolean }>(`/books/${id}/lookup/web`, { term })

// Cốt lõi (QĐ-69).
export const getDigest = (id: number) => apiGet<Digest>(`/books/${id}/digest`)
export const startDigest = (id: number, force = false) => apiPost<Digest>(`/books/${id}/digest`, { force })
export const reportDigestSentence = (id: number, sentenceId: string, note: string | null) => apiPost<null>(`/books/${id}/digest/report`, { sentence_id: sentenceId, note })
export const getParagraphs = (id: number, ids: number[]) => apiGet<{ items: SourceParagraph[] }>(`/books/${id}/paragraphs${toQuery({ ids: ids.join(',') })}`).then((r) => r.items)

export const updateBook = (id: number, body: BookPatch) => apiPatch<BookDetail>(`/books/${id}`, body)
export const deleteBook = (id: number) => apiDelete<{ deleted: number }>(`/books/${id}`)
export const retryBook = (id: number) => apiPost<BookDetail>(`/books/${id}/retry`)
export const getDownload = (id: number) => apiGet<{ url: string; name: string }>(`/books/${id}/download`)
export const saveProgress = (id: number, section: number, paragraph: number, page: number) =>
  apiPut<BookProgress>(`/books/${id}/progress`, { section, paragraph, page })
export const listAnnotations = (id: number) => apiGet<{ items: Annotation[] }>(`/books/${id}/annotations`).then((r) => r.items)
export const addAnnotation = (id: number, body: AnnotationInput) => apiPost<Annotation>(`/books/${id}/annotations`, body)
export const updateAnnotation = (id: number, annotationId: number, body: { note?: string | null; color?: string | null }) =>
  apiPatch<Annotation>(`/books/${id}/annotations/${annotationId}`, body)
export const deleteAnnotation = (id: number, annotationId: number) => apiDelete<null>(`/books/${id}/annotations/${annotationId}`)

// Tệp PDF lên R2 nguyên vẹn (mục đích book), rồi tạo sách; máy chủ đọc chữ, dựng HTML, AI điền thông tin trong nền.
export async function uploadBook(file: File): Promise<BookDetail> {
  const uploaded = await uploadFile(file, 'book')
  return apiPost<BookDetail>('/books', { file_id: uploaded.id })
}
