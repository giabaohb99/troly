import { RefreshCw } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { BoardTab } from '@/modules/stock/components/board-tab'
import { BotsTab } from '@/modules/stock/components/bots-tab'
import { MarketSwitch } from '@/modules/stock/components/market-switch'
import { OverviewTab } from '@/modules/stock/components/overview-tab'
import { PortfolioTab } from '@/modules/stock/components/portfolio-tab'
import { SignalsTab } from '@/modules/stock/components/signals-tab'
import { StatusNote, TabBar, type TabItem } from '@/modules/stock/components/stock-ui'
import { useStockOverview } from '@/modules/stock/hooks/use-stock'
import type { Overview } from '@/modules/stock/types/stock'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDateTime, formatRatio } from '@/modules/stock/utils/stock-format'
import { ErrorState } from '@/shared/components/error-state'
import { OfflineBanner } from '@/shared/components/offline-banner'
import { PageHeader } from '@/shared/components/page-header'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { cn } from '@/shared/utils/cn'

type TabKey = 'tong-quan' | 'tin-hieu' | 'bang-gia' | 'danh-muc' | 'bot'
const TAB_KEYS: TabKey[] = ['tong-quan', 'tin-hieu', 'bang-gia', 'danh-muc', 'bot']
// Thẻ mở đầu: không có ?the= thì vào Tổng quan.
const DEFAULT_TAB: TabKey = 'tong-quan'

// Dải đầu trang: VN-Index, mức tăng giảm, trạng thái phiên.
function MarketStrip({ data, refreshing }: { data: Overview; refreshing: boolean }) {
  const change = data.index?.change_pct ?? null
  const tone = TONE_TEXT[signTone(change)] || (change === 0 ? 'text-stock-ref' : '')
  const label = data.session?.label ?? ''
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border bg-card px-4 py-3" aria-label="Thị trường">
      <div className="flex items-baseline gap-2">
        <span className="text-sm text-muted-foreground">VN-Index</span>
        <span className={cn('text-xl font-bold tabular-nums', tone)}>{formatRatio(data.index?.value, 2)}</span>
        <span className={cn('text-sm font-semibold tabular-nums', tone)}>{formatChangePct(change)}</span>
      </div>
      <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
        {refreshing && <RefreshCw className="size-3 animate-spin" aria-label="Đang làm mới" />}
        {label && (
          <span className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-foreground">
            <span className={cn('size-1.5 rounded-full', data.session?.live ? 'bg-stock-up' : 'bg-muted-foreground')} />
            {label.charAt(0).toUpperCase() + label.slice(1)}
          </span>
        )}
        {data.session?.last_scan_at ? <span>Quét lúc {formatDateTime(data.session.last_scan_at)}</span> : null}
      </div>
    </section>
  )
}

// Màn Chứng khoán: số liệu rổ VN100 và các bot giả lập (tiền giả lập, giá thật), tín hiệu từ lệnh của bot,
// sổ danh mục thật do chủ tài khoản tự ghi. Trợ lý không đặt lệnh.
export function StockPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('the') as TabKey | null
  const tab: TabKey = requested && TAB_KEYS.includes(requested) ? requested : DEFAULT_TAB
  const openTab = (value: TabKey) => setParams(value === DEFAULT_TAB ? {} : { the: value }, { replace: true })
  const overview = useStockOverview()
  const card = overview.data
  const data = card?.status === 'ok' ? card.data : null
  const unavailable = card && card.status !== 'ok' ? { status: card.status, message: card.message } : null

  const tabs: TabItem<TabKey>[] = [
    { value: 'tong-quan', label: 'Tổng quan' },
    { value: 'tin-hieu', label: 'Tín hiệu', badge: data?.new_signals },
    { value: 'bang-gia', label: 'Bảng giá' },
    { value: 'danh-muc', label: 'Danh mục' },
    { value: 'bot', label: 'Bot' },
  ]

  // Tổng quan, Bảng giá và Bot cần số liệu từ dịch vụ bot; dịch vụ hỏng thì hiện câu báo, hai thẻ còn lại vẫn dùng được.
  const marketFallback = overview.isPending ? (
    <SkeletonList rows={6} />
  ) : overview.isError ? (
    <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
  ) : unavailable ? (
    <StatusNote status={unavailable.status} message={unavailable.message} />
  ) : null

  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title="Chứng khoán" subtitle="Bot giả lập và sổ danh mục thật" />
      <MarketSwitch active="stock" />
      <OfflineBanner />
      {overview.isPending && <div className="h-14 animate-pulse rounded-2xl bg-secondary" aria-busy="true" aria-label="Đang tải" />}
      {data && <MarketStrip data={data} refreshing={overview.isFetching && !overview.isPending} />}
      {unavailable && (tab === 'tin-hieu' || tab === 'danh-muc') && <StatusNote status={unavailable.status} message={unavailable.message} />}
      <TabBar tabs={tabs} value={tab} label="Các thẻ của màn Chứng khoán" onChange={openTab} />
      {tab === 'tong-quan' && (data ? <OverviewTab data={data} onOpen={openTab} /> : marketFallback)}
      {tab === 'tin-hieu' && <SignalsTab />}
      {tab === 'bang-gia' && (data ? <BoardTab rows={data.board} /> : marketFallback)}
      {tab === 'danh-muc' && <PortfolioTab />}
      {tab === 'bot' && (data ? <BotsTab bots={data.bots} /> : marketFallback)}
    </div>
  )
}
