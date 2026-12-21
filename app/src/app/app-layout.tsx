import { Suspense, useState } from 'react'
import { LayoutGrid, Loader2 } from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ErrorBoundary } from '@/app/error-boundary'
import { useDeviceStartup } from '@/app/use-device-startup'
import { AppMark } from '@/shared/components/app-mark'
import { NewChatButton, RecentChats } from '@/modules/chat/components/sidebar-chats'
import { MORE_ITEMS, NAV_ITEMS, visibleItems } from '@/shared/constants/nav-items'
import { useFeatures } from '@/shared/hooks/use-features'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { cn } from '@/shared/utils/cn'

const sideClass = ({ isActive }: { isActive: boolean }) =>
  cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary', isActive && 'bg-secondary text-primary')

const navClass = (active: boolean) => cn('flex w-full flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground transition-colors', active && 'text-primary')

export function AppLayout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [moreOpen, setMoreOpen] = useState(false)
  useDeviceStartup()
  const features = useFeatures()
  const navItems = visibleItems(NAV_ITEMS, features)
  const moreItems = visibleItems(MORE_ITEMS, features)
  // Màn rộng (máy tính, QĐ-61): thanh bên trái thay cho thanh dưới, đủ mọi mục.
  const sideItems = [...navItems, ...moreItems].filter((item) => item.to !== '/')
  const moreActive = moreItems.some((item) => pathname.startsWith(item.to))

  // Màn chat tự chia khung: tiêu đề và ô nhập đứng yên, chỉ danh sách tin cuộn.
  // Khung chat Zalo (QĐ-52) cũng tự chia khung như chat.
  const isAssistant = pathname === '/'
  const isChat = isAssistant || /^\/zalo\/(?!moi$)[^/]+$/.test(pathname)
  // Khung nhúng app gym chiếm hết chỗ, tự cuộn bên trong.
  const isFrame = pathname === '/tap-gym'
  // Màn Chứng khoán nhiều bảng số: màn rộng cho cột giữa rộng hơn để chia hai, ba cột.
  const isWide = pathname.startsWith('/chung-khoan') || pathname === '/tien-ao'

  return (
    <div className="flex h-dvh flex-col overflow-hidden lg:flex-row">
      {/* Thanh bên màn rộng: Đoạn chat mới và đoạn chat gần đây là chính, các màn khác gom gọn ở giữa. */}
      <aside className="hidden w-64 shrink-0 flex-col gap-0.5 border-r bg-secondary/40 p-3 lg:flex">
        <NavLink to="/" end className="mb-2 flex items-center gap-2 px-2 pt-1">
          <AppMark className="size-8 rounded-lg" />
          <span className="font-semibold">Trợ lý</span>
        </NavLink>
        <NewChatButton />
        <details key={String(isAssistant)} open={!isAssistant} className="group">
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary">
            <LayoutGrid className="size-4" />
            Các mục khác
          </summary>
          <div className="flex flex-col gap-0.5 pl-2">
            {sideItems.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} className={sideClass}>
                <Icon className="size-4" />
                {label}
              </NavLink>
            ))}
          </div>
        </details>
        <RecentChats />
      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <div
          className={cn(
            'mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-[max(env(safe-area-inset-top),1rem)] lg:max-w-3xl lg:pb-6',
            isChat || isFrame ? 'min-h-0' : 'pb-24',
            isFrame && 'lg:max-w-none',
            // Màn Trợ lý trên máy tính kiểu app Claude: tiêu đề và vùng cuộn trải hết bề ngang, màn chat tự canh cột chữ.
            isAssistant && 'lg:max-w-none lg:px-0 lg:pt-0 lg:pb-0',
            isWide && 'lg:max-w-6xl',
          )}
        >
          <Suspense
            fallback={
              <div className="flex justify-center py-16 text-muted-foreground">
                <Loader2 className="size-6 animate-spin" />
              </div>
            }
          >
            <ErrorBoundary key={pathname}>
              <Outlet />
            </ErrorBoundary>
          </Suspense>
        </div>
      </main>
      {/* Màn Trợ lý giống app chat: không có thanh tab dưới, các màn khác mở từ ngăn bên (nút menu). */}
      <nav className={cn('z-40 shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden', isAssistant && 'hidden')}>
        <ul className={cn('mx-auto grid max-w-lg', navItems.length === 4 ? 'grid-cols-5' : 'grid-cols-4')}>
          {navItems.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end={to === '/'} className={({ isActive }) => navClass(isActive)}>
                <Icon className="size-5" />
                {label}
              </NavLink>
            </li>
          ))}
          <li>
            <button type="button" className={navClass(moreActive)} onClick={() => setMoreOpen(true)}>
              <LayoutGrid className="size-5" />
              Thêm
            </button>
          </li>
        </ul>
      </nav>
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="top-auto bottom-[calc(4.5rem+env(safe-area-inset-bottom))] translate-y-0">
          <DialogHeader>
            <DialogTitle>Thêm</DialogTitle>
            <DialogDescription className="sr-only">Các màn ít dùng</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2">
            {moreItems.map(({ to, label, icon: Icon }) => (
              <button
                key={to}
                type="button"
                onClick={() => {
                  setMoreOpen(false)
                  navigate(to)
                }}
                className={cn('flex flex-col items-center gap-2 rounded-xl bg-secondary px-2 py-4 text-sm', pathname.startsWith(to) && 'text-primary')}
              >
                <Icon className="size-6" />
                {label}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
