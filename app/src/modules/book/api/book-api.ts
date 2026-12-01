import { apiDelete, apiGet, apiGetBytes, apiPatch, apiPost, apiPut, toQuery } from '@/core/api/http-client'
import type { Annotation, AnnotationInput, Book, BookDetail, BookList, BookProgress } from '@/modules/book/types/book'
import { uploadFile } from '@/shared/api/upload-api'

// Kho sách (QĐ-65): /books.
export const listBooks = (q: string, genre: string) => apiGet<BookList>(`/books${toQuery({ q: q || undefined, genre: genre || undefined })}`)
export const getBook = (id: number) => apiGet<BookDetail>(`/books/${id}`)
export const updateBook = (id: number, body: Partial<Pick<Book, 'title' | 'author' | 'genre' | 'description'>>) => apiPatch<BookDetail>(`/books/${id}`, body)
export const deleteBook = (id: number) => apiDelete<null>(`/books/${id}`)
export const retryBook = (id: number) => apiPost<Book>(`/books/${id}/retry`)
export const saveProgress = (id: number, page: number, offset: number) => apiPut<BookProgress>(`/books/${id}/progress`, { page, offset })
export const listAnnotations = (id: number) => apiGet<{ items: Annotation[] }>(`/books/${id}/annotations`).then((r) => r.items)
export const addAnnotation = (id: number, body: AnnotationInput) => apiPost<Annotation>(`/books/${id}/annotations`, body)
export const updateAnnotation = (id: number, annotationId: number, body: { note?: string | null; color?: string | null }) =>
  apiPatch<Annotation>(`/books/${id}/annotations/${annotationId}`, body)
export const deleteAnnotation = (id: number, annotationId: number) => apiDelete<null>(`/books/${id}/annotations/${annotationId}`)

// Tải tệp PDF lên R2 (mục đích book) rồi tạo sách; máy chủ đọc chữ, điền tên, tác giả, thể loại trong nền.
export async function uploadBook(file: File): Promise<Book> {
  const uploaded = await uploadFile(file, 'book')
  return apiPost<Book>('/books', { file_id: uploaded.id })
}

const CACHE_NAME = 'troly-books'

// Tệp PDF qua api, giữ bản sao trong Cache Storage theo mã tệp: mở lại không tải lại, đọc được khi mất mạng.
export async function fetchBookPdf(book: Book, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  const key = `/book-cache/${book.id}/${book.file_id ?? 0}`
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME).catch(() => null)
  const hit = await cache?.match(key)
  if (hit) return hit.arrayBuffer()
  const data = await apiGetBytes(`/books/${book.id}/pdf`, onProgress)
  await cache?.put(key, new Response(data.slice(0), { headers: { 'Content-Type': 'application/pdf' } })).catch(() => undefined)
  return data
}

export async function dropBookCache(bookId: number): Promise<void> {
  if (typeof caches === 'undefined') return
  const cache = await caches.open(CACHE_NAME).catch(() => null)
  if (!cache) return
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith(`/book-cache/${bookId}/`)) await cache.delete(req)
  }
}
