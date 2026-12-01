import { useEffect, useMemo } from 'react'
import { ChevronLeft, Download, ExternalLink } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { apiGet } from '@/core/api/http-client'
import { isNative } from '@/core/config'
import { DocxView } from '@/modules/file/components/docx-view'
import { SheetView } from '@/modules/file/components/sheet-view'
import { ErrorState } from '@/shared/components/error-state'
import { MarkdownView } from '@/shared/components/markdown-view'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Button } from '@/shared/ui/button'
import { previewKind, type PreviewKind } from '@/shared/utils/mime'
import { openFileById } from '@/shared/utils/open-file'

const MAX_TEXT_CHARS = 500_000
const MAX_BYTES = 30 * 1024 * 1024

interface FileInfo {
  original_name: string | null
  mime: string
  size_bytes?: number | null
  download_url: string
}

interface Loaded {
  name: string
  kind: PreviewKind | null
  text?: string
  bytes?: ArrayBuffer
  blob?: Blob
}

async function loadFile(fileId: number, fallbackName: string | null): Promise<Loaded> {
  const info = await apiGet<FileInfo>(`/files/${fileId}`)
  const name = info.original_name ?? fallbackName ?? 'Tệp'
  const kind = previewKind(name, info.mime)
  if (!kind || (info.size_bytes ?? 0) > MAX_BYTES) return { name, kind: null }
  const res = await fetch(info.download_url)
  if (!res.ok) throw new Error('Không tải được tệp.')
  if (kind === 'markdown' || kind === 'text') {
    const text = await res.text()
    return { name, kind, text: text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n…` : text }
  }
  if (kind === 'docx' || kind === 'xlsx') return { name, kind, bytes: await res.arrayBuffer() }
  return { name, kind, blob: new Blob([await res.arrayBuffer()], { type: kind === 'pdf' ? 'application/pdf' : info.mime }) }
}

// Xem tệp ngay trong app (QĐ-44 cho Markdown, QĐ-69 thêm Word, Excel, PDF, ảnh, chữ thường): tải bằng link tạm
// rồi vẽ trong trình duyệt, không đổi định dạng ở máy chủ. Nút tải về để mở bằng app khác (Word, Excel...).
export function FileViewPage() {
  const navigate = useNavigate()
  const fileId = Number(useParams().fileId)
  const name = useSearchParams()[0].get('ten')
  const file = useQuery({ queryKey: ['file', fileId, 'view'], queryFn: () => loadFile(fileId, name), staleTime: 4 * 60_000 })
  const blob = file.data?.blob
  const blobUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  useEffect(() => () => {
    if (blobUrl) URL.revokeObjectURL(blobUrl)
  }, [blobUrl])

  const title = file.data?.name ?? name ?? 'Tệp'
  const openOutside = () => void openFileById(fileId, title)
  const data = file.data

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 pb-8">
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Quay lại" onClick={() => navigate(-1)}>
          <ChevronLeft className="size-5" />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h1>
        <Button size="icon" variant="ghost" aria-label={isNative ? 'Mở bằng app khác' : 'Tải về'} onClick={openOutside}>
          <Download className="size-5" />
        </Button>
      </div>
      {file.isPending && <SkeletonList />}
      {file.isError && <ErrorState error={file.error} onRetry={() => void file.refetch()} />}
      {data && !data.kind && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
          Loại tệp này chưa xem được ngay trong app.
          <Button onClick={openOutside}>
            <ExternalLink className="size-4" />
            {isNative ? 'Mở bằng app khác' : 'Tải về'}
          </Button>
        </div>
      )}
      {data?.kind === 'markdown' && (
        <article className="rounded-2xl border bg-card p-4">
          <MarkdownView source={data.text ?? ''} />
        </article>
      )}
      {data?.kind === 'text' && <pre className="overflow-x-auto rounded-2xl border bg-card p-4 text-sm whitespace-pre-wrap">{data.text}</pre>}
      {data?.kind === 'docx' && data.bytes && <DocxView data={data.bytes} />}
      {data?.kind === 'xlsx' && data.bytes && <SheetView data={data.bytes} />}
      {data?.kind === 'image' && blobUrl && <img src={blobUrl} alt={title} className="mx-auto max-h-[80vh] rounded-2xl border object-contain" />}
      {data?.kind === 'pdf' && blobUrl && (
        // Trình xem PDF có sẵn của trình duyệt. WebView của app Android không có trình xem này nên PDF trên điện thoại
        // vẫn mở bằng app của máy (useOpenFile không đưa vào đây).
        <iframe src={blobUrl} title={title} className="min-h-[75vh] w-full flex-1 rounded-2xl border bg-white" />
      )}
    </div>
  )
}
