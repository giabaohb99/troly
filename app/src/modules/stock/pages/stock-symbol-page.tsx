import { lazy, Suspense, useState } from 'react'
import { Bell, BellRing, ChevronLeft, MessageCircle, Plus, RefreshCw } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChartBoundary } from '@/modules/stock/components/chart-boundary'
import { AlertNote, PriceAlertDialog } from '@/modules/stock/components/price-alert-dialog'
import { Chip, Panel, Stat, StatusNote, TabBar, type TabItem } from '@/modules/stock/components/stock-ui'
import { BotsPanel, FinancePanel, NewsPanel, OverviewPanel } from '@/modules/stock/components/symbol-panels'
import { TradeDialog } from '@/modules/stock/components/trade-dialog'
import { useBoardRow, useStockSymbol } from '@/modules/stock/hooks/use-stock'
import type { Alert, BoardRow, Holding, SymbolDetail } from '@/modules/stock/types/stock'
import { activeAlerts, alertSummary } from '@/modules/stock/utils/alerts'
import { askPath, symbolQuestion } from '@/modules/stock/utils/ask'
import { CHART_RANGES, type ChartRangeKey } from '@/modules/stock/utils/moving-average'
import { priceTone, signTone, TONE_LABEL, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatBillion, formatChangePct, formatDateTime, formatDong, formatPct, formatPrice, formatRatio, formatScore, formatShares, formatSignedDong, formatVolume } from '@/modules/stock/utils/stock-format'
import { ErrorState } from '@/shared/components/error-state'
import { OfflineBanner } from '@/shared/components/offline-banner'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

// Thư viện biểu đồ nạp chậm: chỉ tải khi mở trang một mã, không vào gói chính.
const CandleChart = lazy(() => import('@/modules/stock/components/candle-chart').then((m) => ({ default: m.CandleChart })))

type PanelKey = 'tong-quan' | 'tai-chinh' | 'tin-tuc' | 'bot'

// Đầu trang: giá, mức thay đổi so với tham chiếu, giờ cập nhật.
function PriceHeader({ detail, refreshing }: { detail: SymbolDetail; refreshing: boolean }) {
  const tone = priceTone(detail)
  const diff = detail.price && detail.ref ? detail.price - detail.ref : null
  return (
    <section className="flex flex-col gap-1" aria-label="Giá hiện tại">
      <p className="truncate text-sm text-muted-foreground">{[detail.name, detail.exchange, detail.sector].filter(Boolean).join(' · ')}</p>
      <div className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1', TONE_TEXT[tone])}>
        <span className="text-3xl leading-tight font-bold tabular-nums">{formatDong(detail.price)}</span>
        <span className="text-base font-semibold tabular-nums">
          {diff === null ? '' : `${formatSignedDong(diff).replace(' đ', '')} `}({formatChangePct(detail.change_pct)})
        </span>
        {(tone === 'ceiling' || tone === 'floor') && <span className="rounded-md border border-current px-1.5 text-xs font-semibold">{TONE_LABEL[tone]}</span>}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {detail.updated_at ? `Cập nhật ${formatDateTime(detail.updated_at)}` : 'Chưa rõ giờ cập nhật'}
        {refreshing && <RefreshCw className="size-3 animate-spin" aria-label="Đang làm mới" />}
      </p>
    </section>
  )
}

// Khối số chính: tham chiếu, trần, sàn, khối lượng, vốn hóa, định giá, khối ngoại, điểm cơ bản.
function KeyStats({ detail, row }: { detail: SymbolDetail; row: BoardRow | null }) {
  const f = detail.fundamentals
  const foreignNet = detail.technical?.foreign_net_bn ?? row?.foreign_net_bn ?? null
  return (
    <Panel>
      <div className="grid grid-cols-3 gap-x-3 gap-y-3">
        <Stat label="Tham chiếu" value={formatPrice(detail.ref)} tone="text-stock-ref" />
        <Stat label="Trần" value={formatPrice(detail.ceiling)} tone="text-stock-ceiling" />
        <Stat label="Sàn" value={formatPrice(detail.floor)} tone="text-stock-floor" />
        <Stat label="Khối lượng" value={formatVolume(detail.volume)} />
        <Stat label="Vốn hóa" value={formatBillion(f?.market_cap_bn ?? row?.market_cap_bn)} />
        <Stat label="Khối ngoại" value={formatBillion(foreignNet, true)} tone={TONE_TEXT[signTone(foreignNet)]} />
        <Stat label="P/E" value={formatRatio(f?.pe ?? row?.pe)} />
        <Stat label="P/B" value={formatRatio(f?.pb ?? row?.pb)} />
        <Stat label="ROE" value={formatPct(f?.roe_pct ?? row?.roe_pct)} />
        <Stat label="Điểm cơ bản" value={formatScore(detail.scores?.total ?? row?.fund_score)} />
        <Stat label="Cổ tức" value={formatPct(f?.dividend_yield_pct)} />
        <Stat label="NN nắm giữ" value={formatPct(f?.foreign_pct)} />
      </div>
    </Panel>
  )
}

// Các mốc canh giá đang có của mã, nút mở hộp Mốc canh giá và câu nhắc trợ lý chỉ báo, không tự bán.
function AlertBlock({ alerts, onOpen }: { alerts: Alert[]; onOpen: () => void }) {
  const summary = alertSummary(alerts)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <p className={cn('flex min-w-0 flex-1 items-start gap-1.5 text-sm', !summary && 'text-muted-foreground')}>
          <BellRing className={cn('mt-0.5 size-4 shrink-0', summary ? 'text-primary' : 'text-muted-foreground')} />
          <span className="min-w-0 tabular-nums">{summary || 'Chưa đặt mốc canh giá cho mã này.'}</span>
        </p>
        <Button variant="outline" size="sm" className="shrink-0" onClick={onOpen}>
          {summary ? 'Sửa mốc' : 'Đặt mốc'}
        </Button>
      </div>
      <AlertNote />
    </div>
  )
}

// Phần đang giữ thật trong sổ của chủ tài khoản.
function MyHolding({ my, alerts, onAlerts }: { my: Holding; alerts: Alert[]; onAlerts: () => void }) {
  return (
    <Panel title="Đang giữ thật" note="Theo sổ danh mục tự ghi.">
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Stat label="Số cổ phiếu" value={formatShares(my.shares)} />
        <Stat label="Giá vốn" value={formatDong(my.avg_price_vnd)} />
        <Stat label="Giá trị" value={my.value_vnd === null ? 'Chưa có giá' : formatDong(my.value_vnd)} />
        <Stat
          label="Lời lỗ"
          tone={TONE_TEXT[signTone(my.pnl_vnd)]}
          value={my.pnl_vnd === null ? 'Chưa có giá' : formatSignedDong(my.pnl_vnd)}
          sub={my.pnl_pct === null ? undefined : formatChangePct(my.pnl_pct)}
        />
      </div>
      <AlertBlock alerts={alerts} onOpen={onAlerts} />
    </Panel>
  )
}

function ChartPanel({ detail }: { detail: SymbolDetail }) {
  const [range, setRange] = useState<ChartRangeKey>('3m')
  const candles = detail.candles ?? []
  return (
    <Panel title="Biểu đồ nến ngày">
      <div className="flex gap-2" role="group" aria-label="Khoảng thời gian">
        {CHART_RANGES.map((item) => (
          <Chip key={item.key} active={range === item.key} onClick={() => setRange(item.key)}>
            {item.label}
          </Chip>
        ))}
      </div>
      {candles.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Chưa có dữ liệu nến cho mã này.</p>
      ) : (
        <ChartBoundary>
          <Suspense fallback={<div className="h-80 animate-pulse rounded-xl bg-secondary lg:h-[26rem]" aria-busy="true" aria-label="Đang tải biểu đồ" />}>
            <CandleChart candles={candles} range={range} />
          </Suspense>
        </ChartBoundary>
      )}
    </Panel>
  )
}

// Trang một mã: bố cục thông tin quen thuộc của trang chứng khoán (giá, khối số chính, biểu đồ nến, các thẻ),
// dùng hệ giao diện của app. Số liệu do máy chủ chuyển tiếp từ dịch vụ bot giả lập.
export function StockSymbolPage() {
  const params = useParams()
  const symbol = (params.symbol ?? '').trim().toUpperCase()
  const navigate = useNavigate()
  const location = useLocation()
  const query = useStockSymbol(symbol)
  const row = useBoardRow(symbol)
  const [panel, setPanel] = useState<PanelKey>('tong-quan')
  const [tradeKey, setTradeKey] = useState<number | null>(null)
  const [alertKey, setAlertKey] = useState<number | null>(null)
  const card = query.data
  const detail = card?.status === 'ok' ? card.data : null
  // Máy chủ cũ chưa trả alerts thì coi là chưa có mốc nào.
  const alerts = activeAlerts(detail?.alerts ?? detail?.my?.alerts)
  const openAlerts = () => setAlertKey(Date.now())

  const panels: TabItem<PanelKey>[] = [
    { value: 'tong-quan', label: 'Tổng quan' },
    { value: 'tai-chinh', label: 'Tài chính' },
    { value: 'tin-tuc', label: 'Tin tức', badge: detail?.news?.length || undefined },
    { value: 'bot', label: 'Bot' },
  ]
  // Vào từ trong app thì lùi một bước (giữ thẻ đang xem ở màn trước); mở thẳng bằng đường dẫn thì về màn Chứng khoán.
  const goBack = () => (location.key === 'default' ? navigate('/chung-khoan') : navigate(-1))

  return (
    <div className="flex flex-col gap-4 pb-8">
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" aria-label="Quay lại" onClick={goBack}>
          <ChevronLeft className="size-5" />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-2xl font-bold">{symbol || 'Mã cổ phiếu'}</h1>
        {detail && (
          <Button variant="ghost" size="icon-lg" className="relative" aria-label={alerts.length ? `Mốc canh giá, đang canh ${alerts.length} mốc` : 'Mốc canh giá'} onClick={openAlerts}>
            <Bell className="size-5" />
            {alerts.length > 0 && <span className="absolute top-2 right-2 size-2 rounded-full bg-primary" />}
          </Button>
        )}
        <Button variant="secondary" size="sm" className="h-10" onClick={() => navigate(askPath(symbolQuestion(symbol)))} aria-label="Hỏi trợ lý về mã này">
          <MessageCircle className="size-4" />
          <span className="hidden sm:inline">Hỏi trợ lý về mã này</span>
          <span className="sm:hidden">Hỏi trợ lý</span>
        </Button>
        <Button size="sm" className="h-10" onClick={() => setTradeKey(Date.now())}>
          <Plus className="size-4" />
          Ghi lệnh
        </Button>
      </div>
      <OfflineBanner />

      {query.isPending && <SkeletonList rows={5} />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {card && card.status !== 'ok' && <StatusNote status={card.status} message={card.message} />}
      {card?.status === 'ok' && !detail && <StatusNote status="error" message="Máy chủ chưa trả số liệu cho mã này." />}

      {detail && (
        <>
          <PriceHeader detail={detail} refreshing={query.isFetching && !query.isPending} />
          <div className="grid items-start gap-4 lg:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
              <KeyStats detail={detail} row={row} />
              {detail.my ? (
                <MyHolding my={detail.my} alerts={alerts} onAlerts={openAlerts} />
              ) : (
                <Panel title="Mốc canh giá">
                  <AlertBlock alerts={alerts} onOpen={openAlerts} />
                </Panel>
              )}
            </div>
            <div className="min-w-0 lg:col-span-2 lg:row-start-1">
              <ChartPanel detail={detail} />
            </div>
            <div className="flex min-w-0 flex-col gap-3 lg:col-span-2">
              <TabBar tabs={panels} value={panel} onChange={setPanel} label="Các thẻ của trang mã" />
              {panel === 'tong-quan' && <OverviewPanel detail={detail} />}
              {panel === 'tai-chinh' && <FinancePanel detail={detail} />}
              {panel === 'tin-tuc' && <NewsPanel detail={detail} />}
              {panel === 'bot' && <BotsPanel detail={detail} />}
            </div>
          </div>
        </>
      )}

      {alertKey !== null && (
        <PriceAlertDialog key={alertKey} open symbol={symbol} price={detail?.price ?? null} avgPrice={detail?.my?.avg_price_vnd ?? null} onOpenChange={(value) => !value && setAlertKey(null)} />
      )}
      {tradeKey !== null && <TradeDialog key={tradeKey} open symbol={symbol} price={detail?.price ?? null} onOpenChange={(value) => !value && setTradeKey(null)} />}
    </div>
  )
}
