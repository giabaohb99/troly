import { CandlestickChart, Coins } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/shared/utils/cn'

const MARKETS = [
  { key: 'stock', to: '/chung-khoan', label: 'Chứng khoán', icon: CandlestickChart },
  { key: 'crypto', to: '/tien-ao', label: 'Tiền ảo', icon: Coins },
] as const

// Cặp nút chuyển qua lại giữa hai thị trường của cùng hệ thống bot giả lập: Chứng khoán và Tiền ảo.
export function MarketSwitch({ active }: { active: 'stock' | 'crypto' }) {
  return (
    <nav aria-label="Thị trường của bot giả lập" className="flex gap-1 self-start rounded-full bg-secondary p-1">
      {MARKETS.map(({ key, to, label, icon: Icon }) => (
        <Link
          key={key}
          to={to}
          aria-current={active === key ? 'page' : undefined}
          className={cn('flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-muted-foreground transition-colors', active === key && 'bg-background text-foreground shadow-xs')}
        >
          <Icon className="size-4" />
          {label}
        </Link>
      ))}
    </nav>
  )
}
