import { memo, useMemo, useState } from 'react'
import { Chip, ChipRow, Panel } from '@/modules/stock/components/stock-ui'
import type { CryptoTrade, LiveItem } from '@/modules/stock/types/crypto'
import { filterLive, formatClock, formatSignedUsd, formatUsd, LIVE_ALL, LIVE_KEEP, liveBotFilter, liveKey, mergeLive } from '@/modules/stock/utils/crypto'
import { signTone, TONE_TEXT } from '@/modules/stock/utils/price-tone'
import { formatDateTime } from '@/modules/stock/utils/stock-format'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/utils/cn'

const NO_FRESH: ReadonlySet<string> = new Set()
const PAGE = 40

interface LiveLog {
  source: LiveItem[] | null
  items: LiveItem[]
  fresh: ReadonlySet<string>
}

// Danh sách trực tiếp tích lũy qua các lần tải (máy chủ chỉ trả 80 dòng mới nhất): gộp không lặp, giữ tối đa 200 dòng.
// Dòng vừa xuất hiện nằm trong `fresh` để sáng lên một chốc; lần tải đầu không làm sáng cả danh sách.
function useLiveLog(live: LiveItem[] | null | undefined): LiveLog {
  const [log, setLog] = useState<LiveLog>({ source: null, items: [], fresh: NO_FRESH })
  if (live && live !== log.source) {
    const merged = mergeLive(log.items, live)
    setLog({ source: live, items: merged.items, fresh: log.source === null ? NO_FRESH : new Set(merged.added) })
  }
  return log
}

// Màu nhẹ theo loại việc: đạt (pass) xanh, bỏ qua (skip) xám, mua bán và việc quan trọng (keep) đậm.
const KIND_CLASS: Record<string, string> = {
  pass: 'border-stock-up bg-stock-up/10',
  skip: 'border-transparent text-muted-foreground',
  keep: 'border-primary font-semibold',
  info: 'border-transparent',
}

const LiveRow = memo(function LiveRow({ item, fresh }: { item: LiveItem; fresh: boolean }) {
  return (
    <li className={cn('rounded-md border-l-2 px-2 py-1.5 text-sm', KIND_CLASS[item.kind] ?? KIND_CLASS.info, fresh && 'row-flash')}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-normal text-muted-foreground">
        <span className="tabular-nums">{formatClock(item.ts)}</span>
        <span className={cn(item.bot && 'font-medium text-foreground')}>{item.bot || 'chung'}</span>
        <span>{item.agent}</span>
        {item.symbol && <span className="font-semibold text-foreground">{item.symbol}</span>}
      </p>
      <p className="break-words">{item.message}</p>
    </li>
  )
})

// Trực tiếp: việc các agent vừa làm, mới nhất trên cùng, có bộ lọc nhanh.
export function LiveFeed({ live, botNames }: { live: LiveItem[] | null | undefined; botNames: string[] }) {
  const log = useLiveLog(live)
  const [filter, setFilter] = useState(LIVE_ALL)
  const [limit, setLimit] = useState(PAGE)
  const filtered = useMemo(() => filterLive(log.items, filter), [log.items, filter])
  const shown = filtered.slice(0, limit)
  const pick = (value: string) => {
    setFilter(value)
    setLimit(PAGE)
  }
  return (
    <Panel title="Trực tiếp" note="Việc các agent vừa làm, mới nhất trên cùng.">
      <ChipRow label="Lọc dòng trực tiếp">
        <Chip active={filter === LIVE_ALL} onClick={() => pick(LIVE_ALL)}>
          Tất cả
        </Chip>
        <Chip active={filter === LIVE_KEEP} onClick={() => pick(LIVE_KEEP)}>
          Mua bán và việc quan trọng
        </Chip>
        {botNames.map((name) => (
          <Chip key={name} active={filter === liveBotFilter(name)} onClick={() => pick(liveBotFilter(name))}>
            {name}
          </Chip>
        ))}
      </ChipRow>
      {shown.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{log.items.length === 0 ? 'Chưa có việc nào được ghi lại.' : 'Chưa có dòng nào khớp bộ lọc này.'}</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-live="off">
          {shown.map((item) => {
            const key = liveKey(item)
            return <LiveRow key={key} item={item} fresh={log.fresh.has(key)} />
          })}
        </ul>
      )}
      {filtered.length > limit && (
        <Button variant="secondary" size="sm" className="self-center" onClick={() => setLimit(limit + PAGE)}>
          Xem thêm ({filtered.length - limit} dòng)
        </Button>
      )}
    </Panel>
  )
}

// Lệnh gần đây của các bot (lệnh giả lập).
export function RecentTrades({ trades }: { trades: CryptoTrade[] | null | undefined }) {
  const list = trades ?? []
  return (
    <Panel title={`Lệnh gần đây (${list.length})`} note="Lệnh của các bot, mới nhất trên cùng.">
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có lệnh nào.</p>
      ) : (
        <ul className="divide-y">
          {list.map((trade) => {
            const isBuy = trade.side === 'buy'
            return (
              <li key={trade.id} className="flex flex-col gap-0.5 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-bold tracking-wide', isBuy ? 'bg-stock-up/15 text-stock-up' : 'bg-stock-down/15 text-stock-down')}>{isBuy ? 'MUA' : 'BÁN'}</span>
                  <span className="min-w-0 truncate font-bold">{trade.symbol}</span>
                  <span className="ml-auto shrink-0 text-right tabular-nums">
                    {formatUsd(trade.amount)}
                    {!isBuy && typeof trade.pnl === 'number' && <span className={cn('ml-2 font-semibold', TONE_TEXT[signTone(trade.pnl)])}>{formatSignedUsd(trade.pnl)}</span>}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {trade.quantity != null && <span className="block tabular-nums">{trade.quantity.toLocaleString('vi-VN', { maximumSignificantDigits: 9 })} {trade.symbol} {trade.price != null && <>× {trade.price.toLocaleString('vi-VN', { maximumSignificantDigits: 8 })} USD</>}</span>}
                  {trade.fee != null ? <span className="block">Phí {formatUsd(trade.fee)} · {isBuy ? 'Tổng chi' : 'Thực nhận'} {formatUsd(trade.amount)}</span> :
                    <span className="block">{trade.friction != null ? `Phí và trượt giá ước tính ${formatUsd(trade.friction)}` : 'Chưa ghi riêng phí'}</span>}
                  <span className="tabular-nums">{formatDateTime(trade.ts)}</span> · {trade.bot}
                  {trade.reason ? ` · ${trade.reason}` : ''}
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
