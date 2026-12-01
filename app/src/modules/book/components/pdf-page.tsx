import { memo, useEffect, useRef } from 'react'
import { TextLayer, type PDFDocumentProxy } from 'pdfjs-dist'
import type { Annotation } from '@/modules/book/types/book'
import { colorCss } from '@/modules/book/utils/reader'

// Một trang PDF: canvas (nét in), lớp chữ trong suốt để chọn chữ, các ô highlight. Chỉ vẽ khi gần màn hình.
// Kích thước khung đặt trước theo khổ trang nên cuộn không giật khi trang vẽ xong.

// Canvas quá lớn làm WebView trên điện thoại hết bộ nhớ: giới hạn số điểm ảnh mỗi trang.
const MAX_PIXELS = 12_000_000

interface Props {
  doc: PDFDocumentProxy
  pageNumber: number
  width: number
  height: number
  active: boolean
  highlights: Annotation[]
  bookmarked: boolean
  onSize?: (pageNumber: number, ratio: number) => void
}

export const PdfPage = memo(function PdfPage({ doc, pageNumber, width, height, active, highlights, bookmarked, onSize }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!active) return
    let cancelled = false
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null
    let textLayer: TextLayer | null = null
    void (async () => {
      const page = await doc.getPage(pageNumber)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      onSize?.(pageNumber, base.height / base.width)
      const scale = width / base.width
      const viewport = page.getViewport({ scale })
      const canvas = canvasRef.current
      const textDiv = textRef.current
      if (!canvas || !textDiv) return
      const dpr = window.devicePixelRatio || 1
      const ratio = Math.min(dpr, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)))
      const output = page.getViewport({ scale: scale * ratio })
      canvas.width = Math.floor(output.width)
      canvas.height = Math.floor(output.height)
      renderTask = page.render({ canvas, viewport: output })
      try {
        await renderTask.promise
      } catch {
        return
      }
      if (cancelled) return
      textDiv.replaceChildren()
      textDiv.style.setProperty('--total-scale-factor', String(scale))
      textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport })
      await textLayer.render().catch(() => undefined)
      const end = document.createElement('div')
      end.className = 'endOfContent'
      textDiv.append(end)
    })()
    return () => {
      cancelled = true
      renderTask?.cancel()
      textLayer?.cancel()
    }
  }, [doc, pageNumber, width, active, onSize])

  // Trang ra xa màn hình: thu canvas về 0 để trả bộ nhớ.
  useEffect(() => {
    if (active) return
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    textRef.current?.replaceChildren()
  }, [active])

  return (
    <div className="book-page bg-[var(--page-bg)]" data-page={pageNumber} style={{ width, height }}>
      <canvas ref={canvasRef} />
      {highlights.map((h) =>
        h.rects.map(([x, y, w, hh], i) => (
          <div
            key={`${h.id}-${i}`}
            className="book-highlight"
            style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${hh * 100}%`, background: colorCss(h.color), pointerEvents: 'none' }}
          />
        )),
      )}
      <div ref={textRef} className="textLayer" />
      {bookmarked && <div className="absolute top-0 right-4 z-10 h-8 w-5 bg-red-500 [clip-path:polygon(0_0,100%_0,100%_100%,50%_75%,0_100%)]" aria-label="Trang đã đánh dấu" />}
      {!active && <div className="absolute inset-0 flex items-center justify-center text-sm opacity-40">{pageNumber}</div>}
    </div>
  )
})
