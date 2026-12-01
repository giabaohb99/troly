import { useEffect, useRef, useState } from 'react'
import { Dumbbell, ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiGet } from '@/core/api/http-client'
import { getErrorMessage } from '@/core/api/api-error'
import { isNative } from '@/core/config'
import { openExternal } from '@/core/native/open-external'
import { PageHeader } from '@/shared/components/page-header'
import { Button } from '@/shared/ui/button'

export const GYM_URL = 'https://gym.baohuynh.io.vn'

interface GymLink {
  url: string
  linked: boolean
}

// Link mở app gym kèm vé đăng nhập một lần (QĐ-64). Vé dùng một lần, sống 2 phút: mỗi lần mở xin vé mới.
const fetchGymLink = () => apiGet<GymLink>('/gym-link')

// Mục Tập gym (QĐ-61, QĐ-64): app gym chạy riêng (máy chủ, tài khoản riêng).
// Web: nhúng vào khung, tự đăng nhập bằng vé (cùng tên miền gốc nên cookie của gym giữ được trong khung).
// Điện thoại: khung trong app không giữ được cookie của gym, nên mở bằng trình duyệt trong app, cũng tự đăng nhập.
export function GymPage() {
  const [frame, setFrame] = useState<GymLink | null>(null)
  const [opening, setOpening] = useState(false)
  const openingRef = useRef(false)

  useEffect(() => {
    if (isNative) return
    let alive = true
    fetchGymLink()
      .then((link) => alive && setFrame(link))
      .catch(() => alive && setFrame({ url: GYM_URL, linked: false }))
    return () => {
      alive = false
    }
  }, [])

  const openSeparately = async () => {
    if (openingRef.current) return
    openingRef.current = true
    setOpening(true)
    try {
      const link = await fetchGymLink()
      await openExternal(link.url)
    } catch (error) {
      toast.error(getErrorMessage(error))
      await openExternal(GYM_URL)
    } finally {
      openingRef.current = false
      setOpening(false)
    }
  }

  const notLinkedHint = <p className="text-xs text-muted-foreground">Chưa liên kết tài khoản gym nên phải đăng nhập tay; chủ tài khoản liên kết trong Cài đặt, mục Tài khoản.</p>

  if (isNative) {
    return (
      <div className="flex flex-col gap-4 pb-6">
        <PageHeader title="Tập gym" />
        <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-6 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <Dumbbell className="size-7" />
          </div>
          <p className="text-sm text-muted-foreground">Lịch tập, ghi hiệp, thư viện bài tập và trợ lý gym. Mở là tự đăng nhập.</p>
          <Button size="lg" className="w-full" disabled={opening} onClick={() => void openSeparately()}>
            {opening ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />}
            Mở app gym
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-3">
      <PageHeader
        title="Tập gym"
        actions={
          <Button variant="ghost" size="sm" disabled={opening} onClick={() => void openSeparately()}>
            <ExternalLink className="size-4" />
            Mở riêng
          </Button>
        }
      />
      {frame && !frame.linked && notLinkedHint}
      {frame ? (
        <iframe
          src={frame.url}
          title="App tập gym"
          allow="microphone; autoplay; fullscreen; screen-wake-lock"
          className="min-h-0 w-full flex-1 rounded-xl border bg-background"
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
    </div>
  )
}
