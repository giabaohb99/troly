import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

// Vẽ tệp Word (.docx) thành trang đọc ngay trong app (QĐ-69) bằng docx-preview, chạy trong trình duyệt, không qua máy chủ.
// ignoreWidth: chữ tự xuống dòng theo khung (điện thoại không phải kéo ngang theo khổ A4).
export function DocxView({ data }: { data: ArrayBuffer }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')

  useEffect(() => {
    let alive = true
    const container = ref.current
    if (!container) return
    import('docx-preview')
      .then(({ renderAsync }) =>
        renderAsync(data, container, undefined, {
          className: 'docx',
          inWrapper: false,
          ignoreWidth: true,
          ignoreHeight: true,
          breakPages: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          experimental: true,
        }),
      )
      .then(() => alive && setState('ok'))
      .catch(() => alive && setState('error'))
    return () => {
      alive = false
      container.replaceChildren()
    }
  }, [data])

  return (
    <div className="rounded-2xl border bg-white p-4 text-black">
      {state === 'loading' && (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
      {state === 'error' && <p className="text-sm text-destructive">Không đọc được tệp Word này, bấm tải về để mở bằng Word.</p>}
      <div ref={ref} className="docx-view max-w-none overflow-x-auto break-words" />
    </div>
  )
}
