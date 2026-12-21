import { Suspense, useState } from 'react'
import { BookOpen, CalendarDays, CandlestickChart, ChartColumn, Coins, Dumbbell, Inbox, LayoutGrid, Loader2, MessageCircle, Route, Settings, Wallet, type LucideIcon } from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ErrorBoundary } from '@/app/error-boundary'
import { useDeviceStartup } from '@/app/use-device-startup'
import { AppMark } from '@/shared/components/app-mark'
import { useFeatures, type Features } from '@/shared/hooks/use-features'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { cn } from '@/shared/utils/cn'

// Thanh dưới 5 ô (31 mục 3.2): Trợ lý, Hộp tin, Lịch, Chi tiêu, Thêm.
const NAV_ITEMS: { to: string; label: string; icon: LucideIcon; flag?: keyof Features }[] = [
  { to: '/', label: 'Trợ lý', icon: MessageCircle },
  { to: '/hop-tin', label: 'Hộp tin', icon: Inbox },
  { to: '/lich', label: 'Lịch', icon: CalendarDays },
  { to: '/chi-tieu', label: 'Chi tiêu', icon: Wallet, flag: 'expense' },
]

// flag: mục chỉ hiện khi máy chủ bật cờ tính năng đó.
const MORE_ITEMS: { to: string; label: string; icon: LucideIcon; flag?: keyof Features }[] = [
  { to: '/lich-trinh', label: 'Lịch trình', icon: Route },
  { to: '/sach', label: 'Kho sách', icon: BookOpen },
  { to: '/bao-cao', label: 'Báo cáo', icon: ChartColumn },
  { to: '/chung-khoan', label: 'Chứng khoán', icon: CandlestickChart, flag: 'stock' },
  { to: '/tien-ao', label: 'Tiền ảo', icon: Coins, flag: 'stock' },
  { to: '/tap-gym', label: 'Tập gym', icon: Dumbbell },
  { to: '/cai-dat', label: 'Cài đặt', icon: Settings },
]

const sideClass = ({ isActive }: { isActive: boolean }) =>
  cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary', isActive && 'bg-secondary text-primary')

const navClass = (active: boolean) => cn('flex w-full flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground transition-colors', active && 'text-primary')

export function AppLayout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [moreOpen, setMoreOpen] = useState(false)
  useDeviceStartup()
  const features = useFeatures()
  const navItems = NAV_ITEMS.filter((item) => !item.flag || features[item.flag])
  const moreItems = MORE_ITEMS.filter((item) => !item.flag || features[item.flag])
  // Màn rộng (máy tính, QĐ-61): thanh bên trái thay cho thanh dưới, đủ mọi mục.
  const sideItems = [...navItems, ...moreItems]
  const moreActive = moreItems.some((item) => pathname.startsWith(item.to))

  // Màn chat tự chia khung: tiêu đề và ô nhập đứng yên, chỉ danh sách tin cuộn.
  // Khung chat Zalo (QĐ-52) cũng tự chia khung như chat.
  const isChat = pathname === '/' || /^\/zalo\/(?!moi$)[^/]+$/.test(pathname)
  // Khung nhúng app gym chiếm hết chỗ, tự cuộn bên trong.
  const isFrame = pathname === '/tap-gym'
  // Màn Chứng khoán nhiều bảng số: màn rộng cho cột giữa rộng hơn để chia hai, ba cột.
  const isWide = pathname.startsWith('/chung-khoan') || pathname === '/tien-ao'

  return (
    <div className="flex h-dvh flex-col overflow-hidden lg:flex-row">
      <aside className="hidden w-56 shrink-0 flex-col gap-1 border-r bg-background p-3 lg:flex">
        <div className="mb-3 flex items-center gap-2 px-2 pt-1">
          <AppMark className="size-8 rounded-lg" />
          <span className="font-semibold">Trợ lý</span>
        </div>
        {sideItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={sideClass}>
            <Icon className="size-4" />
            {label}
          </NavLink>
        ))}
      </aside>
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <div
          className={cn(
            'mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-[max(env(safe-area-inset-top),1rem)] lg:max-w-3xl lg:pb-6',
            isChat || isFrame ? 'min-h-0' : 'pb-24',
            isFrame && 'lg:max-w-none',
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
      <nav className="z-40 shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden">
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
