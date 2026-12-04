import { Newspaper } from 'lucide-react'
import { SignalCard } from '@/modules/stock/components/signal-card'
import { Line, Panel, SimNote } from '@/modules/stock/components/stock-ui'
import type { SymbolDetail } from '@/modules/stock/types/stock'
import { brokerRatingLabel, financeGroups, profileLines, sentimentTone, targetGapPct, technicalLines, verdictLabel, type DetailLine } from '@/modules/stock/utils/detail'
import { priceTone, signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatDate, formatDateTime, formatDong, formatPrice, formatScore, formatShares, formatVolume } from '@/modules/stock/utils/stock-format'
import { EmptyState } from '@/shared/components/empty-state'
import { openWebLink } from '@/shared/components/rich-text'
import { Badge } from '@/shared/ui/badge'
import { cn } from '@/shared/utils/cn'

function Lines({ lines }: { lines: DetailLine[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      {lines.map((line) => (
        <Line key={line.label} label={line.label} value={line.value} tone={line.tone ? TONE_TEXT[line.tone] : undefined} />
      ))}
    </div>
  )
}

function ScoreBar({ label, value, strong }: { label: string; value: number | null; strong?: boolean }) {
  const pct = typeof value === 'number' ? Math.max(0, Math.min(1, value)) * 100 : 0
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className={cn('w-24 shrink-0', strong ? 'font-semibold' : 'text-muted-foreground')}>{label}</span>
      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${label} ${formatScore(value)} trên 1`}>
        <div className={cn('h-full rounded-full', strong ? 'bg-primary' : 'bg-primary/60')} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn('w-9 shrink-0 text-right tabular-nums', strong && 'font-semibold')}>{formatScore(value)}</span>
    </div>
  )
}

// Ba mức giá mua, bán tốt nhất đang chờ khớp.
function OrderBook({ detail }: { detail: SymbolDetail }) {
  const bids = detail.bids ?? []
  const asks = detail.asks ?? []
  if (!bids.length && !asks.length) return null
  const side = (title: string, levels: [number, number][]) => (
    <div className="min-w-0">
      <p className="mb-1 flex justify-between text-xs text-muted-foreground">
        <span>{title}</span>
        <span>Khối lượng</span>
      </p>
      {levels.slice(0, 3).map(([price, volume]) => (
        <p key={price} className="flex justify-between text-sm tabular-nums">
          <span className={cn('font-medium', TONE_TEXT[priceTone({ price, ref: detail.ref, ceiling: detail.ceiling, floor: detail.floor })])}>{formatPrice(price)}</span>
          <span>{formatVolume(volume)}</span>
        </p>
      ))}
    </div>
  )
  return (
    <Panel title="Giá chờ khớp">
      <div className="grid grid-cols-2 gap-6">
        {side('Bên mua', bids)}
        {side('Bên bán', asks)}
      </div>
    </Panel>
  )
}

// Thẻ Tổng quan: điểm xếp hạng so với mã cùng nhóm, đà giá và rủi ro, tín hiệu kỹ thuật.
export function OverviewPanel({ detail }: { detail: SymbolDetail }) {
  const { scores } = detail
  const profile = profileLines(detail.profile)
  const technical = technicalLines(detail.technical)
  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      <Panel
        title="Điểm cơ bản"
        note={scores ? `Điểm từ 0 tới 1, so với ${scores.peers ?? '--'} mã${scores.peer_group ? ` (${scores.peer_group})` : ''}. Điểm cao hơn là xếp hạng tốt hơn trong nhóm.` : undefined}
      >
        {scores ? (
          <div className="flex flex-col gap-2">
            <ScoreBar label="Định giá" value={scores.value} />
            <ScoreBar label="Chất lượng" value={scores.quality} />
            <ScoreBar label="Tăng trưởng" value={scores.growth} />
            <ScoreBar label="Tổng hợp" value={scores.total} strong />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Chưa có điểm cho mã này.</p>
        )}
      </Panel>
      <Panel title="Đà giá và rủi ro">{profile.length ? <Lines lines={profile} /> : <p className="text-sm text-muted-foreground">Chưa đủ lịch sử giá để tính.</p>}</Panel>
      <Panel title="Tín hiệu kỹ thuật">
        {technical.length ? <Lines lines={technical} /> : <p className="text-sm text-muted-foreground">Chưa đủ dữ liệu kỹ thuật cho mã này.</p>}
      </Panel>
      <OrderBook detail={detail} />
    </div>
  )
}

// Thẻ Tài chính: chỉ số từ báo cáo gần nhất; ý kiến của công ty chứng khoán ghi rõ là bên ngoài.
export function FinancePanel({ detail }: { detail: SymbolDetail }) {
  const f = detail.fundamentals
  if (!f) return <EmptyState icon={Newspaper} text="Chưa có số liệu tài chính cho mã này." />
  const rating = brokerRatingLabel(f.broker_rating)
  const gap = targetGapPct(f.broker_target, detail.price)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Kỳ báo cáo {f.period ?? '--'}
        {f.published ? `, công bố ${formatDate(f.published)}` : ''}
        {f.is_bank ? '. Chỉ số theo nhóm ngân hàng.' : '.'}
      </p>
      <div className="grid items-start gap-3 md:grid-cols-2">
        {financeGroups(f).map((group) => (
          <Panel key={group.title} title={group.title}>
            <Lines lines={group.lines} />
          </Panel>
        ))}
        {(rating || f.broker_target) && (
          <Panel title="Khuyến nghị của công ty chứng khoán" note="Ý kiến bên ngoài do nguồn dữ liệu tổng hợp, không phải nhận định của trợ lý.">
            <div className="flex flex-col gap-1.5">
              {rating && <Line label="Đánh giá" value={rating} />}
              {f.broker_target ? <Line label="Giá mục tiêu" value={formatDong(f.broker_target)} /> : null}
              {gap !== null && <Line label="So với giá hiện tại" value={formatChangePct(gap, 1)} tone={TONE_TEXT[signTone(gap)]} />}
            </div>
          </Panel>
        )}
      </div>
    </div>
  )
}

const SENTIMENT_CLASS = { up: 'bg-stock-up/15 text-stock-up', down: 'bg-stock-down/15 text-stock-down', none: 'bg-secondary text-muted-foreground' } as const

// Thẻ Tin tức: tiêu đề mở liên kết ngoài, tóm tắt, nhãn tích cực hay tiêu cực do nguồn gắn.
export function NewsPanel({ detail }: { detail: SymbolDetail }) {
  const news = detail.news ?? []
  if (!news.length) return <EmptyState icon={Newspaper} text="Chưa có tin nào về mã này." />
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">Nhãn tích cực, tiêu cực là của nguồn tin, không phải nhận định của trợ lý.</p>
      <ul className="grid gap-3 md:grid-cols-2">
        {news.map((item, index) => {
          const tone = sentimentTone(item.sentiment)
          const safeUrl = item.url && /^https?:\/\//i.test(item.url) ? item.url : null
          return (
            <li key={`${item.url ?? item.title}-${index}`} className="flex min-w-0 flex-col gap-1.5 rounded-2xl border bg-card p-4">
              {safeUrl ? (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    event.preventDefault()
                    openWebLink(safeUrl)
                  }}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  {item.title}
                </a>
              ) : (
                <p className="font-semibold">{item.title}</p>
              )}
              {item.summary && <p className="text-sm text-muted-foreground">{item.summary}</p>}
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{[item.source, item.ts ? formatDateTime(item.ts) : null].filter(Boolean).join(' · ')}</span>
                {tone && item.sentiment && (
                  <span className={cn('rounded-full px-2 py-0.5 font-medium', SENTIMENT_CLASS[tone === 'up' || tone === 'down' ? tone : 'none'])} title="Nhãn của nguồn tin">
                    {item.sentiment.charAt(0).toUpperCase() + item.sentiment.slice(1)}
                  </span>
                )}
              </p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// Thẻ Bot: mỗi bot đang nghĩ gì về mã, bot nào đang giữ, các lần Claude nhận định, tín hiệu gần đây.
export function BotsPanel({ detail }: { detail: SymbolDetail }) {
  const views = detail.bot_views ?? []
  const holders = detail.holders ?? []
  const verdicts = detail.verdicts ?? []
  const signals = detail.signals ?? []
  return (
    <div className="flex flex-col gap-3">
      <SimNote />
      <div className="grid items-start gap-3 md:grid-cols-2">
        <Panel title="Mỗi bot nghĩ gì về mã này">
          {views.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có bot nào xét mã này.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {views.map((view) => (
                <li key={view.bot_id} className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{view.bot}</span>
                    <Badge variant="secondary">{view.status}</Badge>
                  </p>
                  {view.reasons.length > 0 && (
                    <ul className="list-disc pl-5 text-sm text-muted-foreground">
                      {view.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={`Bot đang giữ (${holders.length})`} note="Vị thế giả lập, tiền giả lập.">
          {holders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có bot nào giữ mã này.</p>
          ) : (
            <ul className="divide-y">
              {holders.map((holder) => (
                <li key={holder.bot_id} className="flex items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{holder.bot}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatShares(holder.shares)} cổ phiếu, giá vốn {formatPrice(holder.avg_price)}
                      {holder.sellable_at ? `, hàng về ${formatDateTime(holder.sellable_at)}` : ''}
                    </p>
                  </div>
                  <span className={cn('shrink-0 font-semibold tabular-nums', TONE_TEXT[signTone(holder.pnl_pct)])}>{formatChangePct(holder.pnl_pct)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Các lần Claude nhận định" note="Claude trong bot giả lập đọc số liệu rồi quyết cho bot, không phải lời khuyên cho người dùng.">
        {verdicts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Claude chưa nhận định mã này.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {verdicts.map((verdict, index) => (
              <li key={`${verdict.bot_id}-${index}`} className="flex flex-col gap-1 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{verdict.bot}</span>
                  <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', verdict.decision === 'buy' ? 'bg-stock-up/15 text-stock-up' : 'bg-secondary text-muted-foreground')}>
                    {verdictLabel(verdict.decision)}
                  </span>
                  {typeof verdict.confidence === 'number' && <span className="text-xs text-muted-foreground">độ tin cậy {Math.round(verdict.confidence * 100)}%</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(verdict.ts)}</span>
                </p>
                {verdict.reason && <p className="text-muted-foreground">{verdict.reason}</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Tín hiệu gần đây của mã</h2>
        {signals.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có tín hiệu nào cho mã này.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {signals.map((signal) => (
              <SignalCard key={signal.id} signal={signal} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
