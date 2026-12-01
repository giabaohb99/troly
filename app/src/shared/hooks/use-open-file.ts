import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { isNative } from '@/core/config'
import { previewKind } from '@/shared/utils/mime'
import { openFileById } from '@/shared/utils/open-file'

// Mở tệp theo id: Markdown, Word, Excel, ảnh, chữ thường xem ngay trong app (QĐ-44, QĐ-69); PDF xem trong app khi
// chạy web (WebView Android không có trình xem PDF nên PDF trên điện thoại mở bằng app của máy); còn lại tải về.
export function useOpenFile() {
  const navigate = useNavigate()
  return useCallback(
    async (fileId: number, name?: string | null, mime?: string | null) => {
      const kind = previewKind(name, mime)
      if (kind && !(kind === 'pdf' && isNative)) {
        navigate(`/xem-tep/${fileId}${name ? `?ten=${encodeURIComponent(name)}` : ''}`)
        return
      }
      await openFileById(fileId, name)
    },
    [navigate],
  )
}
