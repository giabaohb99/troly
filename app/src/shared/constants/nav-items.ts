import { Bot, BookOpen, CalendarDays, CandlestickChart, ChartColumn, Coins, Dumbbell, Inbox, MessageCircle, Route, Settings, Target, Wallet, type LucideIcon } from 'lucide-react'
import type { Features } from '@/shared/hooks/use-features'

// flag: mục chỉ hiện khi máy chủ bật cờ tính năng đó.
export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  flag?: keyof Features
}

// Thanh dưới (31 mục 3.2): Trợ lý, Hộp tin, Lịch, Chi tiêu, rồi ô Thêm.
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Trợ lý', icon: MessageCircle },
  { to: '/hop-tin', label: 'Hộp tin', icon: Inbox },
  { to: '/lich', label: 'Lịch', icon: CalendarDays },
  { to: '/chi-tieu', label: 'Chi tiêu', icon: Wallet, flag: 'expense' },
]

export const MORE_ITEMS: NavItem[] = [
  { to: '/ke-hoach', label: 'Kế hoạch', icon: Target },
  { to: '/agent', label: 'Agent', icon: Bot },
  { to: '/lich-trinh', label: 'Lịch trình', icon: Route },
  { to: '/sach', label: 'Kho sách', icon: BookOpen },
  { to: '/bao-cao', label: 'Báo cáo', icon: ChartColumn },
  { to: '/chung-khoan', label: 'Chứng khoán', icon: CandlestickChart, flag: 'stock' },
  { to: '/tien-ao', label: 'Tiền ảo', icon: Coins, flag: 'stock' },
  { to: '/tap-gym', label: 'Tập gym', icon: Dumbbell, flag: 'gym' },
  { to: '/cai-dat', label: 'Cài đặt', icon: Settings },
]

export function visibleItems(items: NavItem[], features: Features): NavItem[] {
  return items.filter((item) => !item.flag || features[item.flag])
}
