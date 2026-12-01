import { apiDelete, apiGet, apiPatch, apiPost, apiPut, toQuery } from '@/core/api/http-client'
import type { Annotation, AnnotationInput, Author, BookDetail, BookList, BookProgress, Section } from '@/modules/book/types/book'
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
