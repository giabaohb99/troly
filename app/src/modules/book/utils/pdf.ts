import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// pdf.js chạy trong trình duyệt (QĐ-65). Worker, cmaps, phông chuẩn, wasm đều phục vụ từ cùng tên miền
// (vite.config.ts chép vào /pdfjs/), hợp CSP script-src 'self' của bản web.
GlobalWorkerOptions.workerSrc = workerUrl

const base = `${import.meta.env.BASE_URL}pdfjs/`

export function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  return getDocument({
    data: new Uint8Array(data),
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    enableXfa: false,
  }).promise
}
