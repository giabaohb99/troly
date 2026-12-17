import { useMemo } from 'react'
import { Info } from 'lucide-react'
import { BotsTable, EquityPanel, TotalsPanel, type Money } from '@/modules/stock/components/bot-summary'
import { LiveFeed, RecentTrades } from '@/modules/stock/components/crypto-live'
import { MarketSwitch } from '@/modules/stock/components/market-switch'
import { Stat, StatusNote } from '@/modules/stock/components/stock-ui'
import { useCryptoOverview } from '@/modules/stock/hooks/use-stock'
import { useNow } from '@/modules/stock/hooks/use-now'
import type { CryptoBot, CryptoOverview } from '@/modules/stock/types/crypto'
import { coinChartUrl, cryptoGuardLines, feedState, feedStatusText, formatHeldFor, formatSignedUsd, formatUsd } from '@/modules/stock/utils/crypto'
import { buildChartLines, resolveTotals } from '@/modules/stock/utils/overview'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { EMPTY, formatChangePct, formatPct, formatShares } from '@/modules/stock/utils/stock-format'
import { ErrorState } from '@/shared/components/error-state'
import { OfflineBanner } from '@/shared/components/offline-banner'
import { PageHeader } from '@/shared/components/page-header'
import { openWebLink } from '@/shared/components/rich-text'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { Badge } from '@/shared/ui/badge'
import { cn } from '@/shared/utils/cn'

// Thư viện biểu đồ coi mọi mốc thời gian là UTC: dời 7 giờ để trục hiện giờ Việt Nam.
const VN_OFFSET_SEC = 7 * 3600

// Bot tiền ảo dùng USD.
const USD: Money = { plain: formatUsd, signed: formatSignedUsd }

const toneOf = (value: number | null | undefined) => TONE_TEXT[signTone(value)]

// Dải trạng thái: đang chạy trực tiếp (chấm xanh nhấp nháy), đang tắt hay mất kết nối; kèm vài số của vòng dò coin.
function StatusStrip({ data, updatedAt }: { data: CryptoOverview; updatedAt: number }) {
  const now = useNow(1000)
  const state = feedState({ running: data.running, updatedAtMs: updatedAt, nowMs: now })
  const finished = data.market?.finished ?? data.market?.tracked
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card px-4 py-3" aria-label="Trạng thái">
      <p className="flex items-center gap-2 font-semibold" role="status">
        {state === 'live' ? (
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-stock-up opacity-70" />
            <span className="relative inline-flex size-2.5 rounded-full bg-stock-up" />
          </span>
        ) : (
          <span className="size-2.5 rounded-full bg-muted-foreground" />
        )}
        <span className={cn(state !== 'live' && 'text-muted-foreground')}>{feedStatusText(state, updatedAt)}</span>
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">
        <Stat label="BTC 1 giờ" tone={toneOf(data.btc_change_1h)} value={formatChangePct(data.btc_change_1h)} />
        <Stat label="Coin đang xét" value={formatShares(data.heartbeat?.watching)} />
        <Stat label="Số lần dò" value={formatShares(data.heartbeat?.scan_count)} sub={data.heartbeat?.scan_seconds ? `mỗi ${data.heartbeat.scan_seconds} giây` : undefined} />
        <Stat label="Tỉ lệ coin chết" value={formatPct(data.market?.dead_pct, 1)} sub={typeof finished === 'number' ? `trên ${formatShares(finished)} coin đã theo dõi` : undefined} />
      </div>
    </section>
  )
}

// Các coin một bot đang giữ và dòng các mốc bán của bot, hiện khi bấm mở dòng của bot.
function CryptoPositions({ bot }: { bot: CryptoBot }) {
  const now = useNow(10_000)
  const guard = cryptoGuardLines(bot.guard)
  return (
    <div className="mb-2 flex flex-col gap-2">
      {bot.positions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Bot chưa giữ coin nào.</p>
      ) : (
        <ul className="divide-y rounded-xl bg-secondary/60 px-3">
          {bot.positions.map((position) => {
            const url = coinChartUrl(position.mint)
            return (
              <li key={position.mint ?? position.symbol} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5">
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer noopener"
                        title="Mở biểu đồ của coin này ở trang ngoài"
                        onClick={(event) => {
                          event.preventDefault()
                          openWebLink(url)
                        }}
                        className="font-bold underline underline-offset-4"
                      >
                        {position.symbol}
                      </a>
                    ) : (
                      <span className="font-bold">{position.symbol}</span>
                    )}
                    {position.took_profit && <Badge variant="secondary">Đã chốt nửa</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {position.quantity != null && <>{position.quantity.toLocaleString('vi-VN', { maximumSignificantDigits: 9 })} {position.symbol} · </>}
                    Giữ {formatHeldFor(position.opened_at, now)} · vốn {formatUsd(position.cost_usd)}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-medium">{formatUsd(position.value_usd)}</p>
                  <p className="text-[11px] text-muted-foreground">bán ngay được</p>
                  <p className={cn('text-xs', toneOf(position.pnl_usd) || 'text-muted-foreground')}>
                    {formatSignedUsd(position.pnl_usd)} ({formatChangePct(position.pnl_pct)})
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {guard.length > 0 && <p className="text-xs text-muted-foreground">Mốc bán của bot: {guard.join(' · ')}.</p>}
    </div>
  )
}

const claudeUsage = (bot: CryptoBot) => (bot.uses_claude && typeof bot.claude_calls_today === 'number' ? `${bot.claude_calls_today}/${bot.claude_max_per_day ?? EMPTY}` : null)

function CryptoBoard({ data, updatedAt }: { data: CryptoOverview; updatedAt: number }) {
  const lines = useMemo(() => buildChartLines(data.bots.filter((bot) => !bot.exit_only), null, VN_OFFSET_SEC), [data.bots])
  const botNames = useMemo(() => data.bots.map((bot) => bot.name), [data.bots])
  return (
    <>
      <StatusStrip data={data} updatedAt={updatedAt} />
      <TotalsPanel title="Tổng các bot (USD)" note={data.bots.some((bot) => bot.exit_only) ? "Gồm cả vốn của bot ngừng mua. Biểu đồ chỉ hiện nhóm được mở lệnh mới." : undefined} totals={resolveTotals(data)} money={USD} holdingsLabel="Coin đang giữ" />
      <EquityPanel lines={lines} />
      <BotsTable
        bots={data.bots}
        money={USD}
        note="Xếp theo lời lỗ. Bấm một bot để xem các coin đang giữ và mốc bán. Hỏi Claude là số lần hôm nay trên hạn mức."
        extraColumns={[
          { label: 'Kỳ vọng/lệnh', render: (bot) => <span className={toneOf(bot.expectancy)}>{formatSignedUsd(bot.expectancy)}</span> },
          { label: 'Mất trắng', render: (bot) => formatShares(bot.rugs) },
          { label: 'Hỏi Claude', render: (bot) => claudeUsage(bot) ?? EMPTY },
        ]}
        mobileExtra={(bot) => {
          const usage = claudeUsage(bot)
          return [
            typeof bot.expectancy === 'number' ? `kỳ vọng ${formatSignedUsd(bot.expectancy)} mỗi lệnh` : null,
            `${formatShares(bot.rugs ?? 0)} lệnh mất trắng`,
            usage ? `hỏi Claude hôm nay ${usage}` : null,
          ]
            .filter(Boolean)
            .join(' · ')
        }}
        renderOpen={(bot) => <CryptoPositions bot={bot} />}
      />
      <div className="grid items-start gap-3 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <LiveFeed live={data.live} botNames={botNames} />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <RecentTrades trades={data.trades} />
        </div>
      </div>
    </>
  )
}

// Màn Tiền ảo: xem các bot tiền ảo giả lập chạy trực tiếp (tải lại mỗi 5 giây khi màn đang hiện). Chỉ để xem.
export function CryptoPage() {
  const query = useCryptoOverview()
  const card = query.data
  const data = card?.status === 'ok' ? card.data : null
  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title="Tiền ảo" subtitle="Bot chạy trực tiếp, chỉ để xem" />
      <MarketSwitch active="crypto" />
      <OfflineBanner />
      {query.isPending && <SkeletonList rows={6} />}
      {query.isError && !card && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {card && card.status !== 'ok' && <StatusNote status={card.status} message={card.message || 'Chưa lấy được số liệu tiền ảo từ bot.'} />}
      {card?.status === 'ok' && !data && <StatusNote status="error" message="Máy chủ chưa trả số liệu tiền ảo." />}
      {data && <CryptoBoard data={data} updatedAt={query.dataUpdatedAt} />}
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        Màn này chỉ để xem các bot. Trợ lý không mua bán tiền ảo và không có sổ thật cho tiền ảo.
      </p>
    </div>
  )
}
