import { ExternalLink } from 'lucide-react'
import { openExternal } from '@/core/native/open-external'
import { PageHeader } from '@/shared/components/page-header'
import { Button } from '@/shared/ui/button'

export const GYM_URL = 'https://gym.baohuynh.io.vn'

// Mục Tập gym (QĐ-61): app gym chạy riêng (máy chủ, tài khoản riêng), nhúng vào khung để dùng như một app.
// Cùng tên miền gốc baohuynh.io.vn nên phiên đăng nhập của app gym trong khung vẫn được giữ.
export function GymPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-3">
      <PageHeader
        title="Tập gym"
        actions={
          <Button variant="ghost" size="sm" onClick={() => void openExternal(GYM_URL)}>
            <ExternalLink className="size-4" />
            Mở riêng
          </Button>
        }
      />
      <iframe
        src={GYM_URL}
        title="App tập gym"
        allow="microphone; autoplay; fullscreen; screen-wake-lock"
        className="min-h-0 w-full flex-1 rounded-xl border bg-background"
      />
    </div>
  )
}
