import { useState } from 'react'
import { Panel } from '@/modules/stock/components/stock-ui'
import type { Bot } from '@/modules/stock/types/stock'
import { formatDateTime, formatDong, formatShares } from '@/modules/stock/utils/stock-format'

export function Receipts({ bots, compact = false }: { bots: Bot[]; compact?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const rows = bots.flatMap((bot) => (bot.receipts ?? []).map((item) => ({ ...item, bot: bot.name }))).sort((a, b) => b.id - a.id)
  if (!rows.length) return null

  const content = (
    <ul className="divide-y text-sm tabular-nums">
      {rows.slice(0, expanded || compact ? rows.length : 3).map((item) => {
        const buy = item.side === 'buy'
        return (
          <li className="space-y-1 py-3" key={item.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
              <span className={buy ? 'text-stock-up' : 'text-stock-down'}>{buy ? 'Mua' : 'Bán'} {item.symbol}</span>
              <span>{buy ? 'Tổng chi' : 'Thực nhận'} {formatDong(item.amount)}</span>
            </div>
            <p>{item.shares != null && item.price != null ? (
              <>{formatShares(item.shares)} cổ × {item.price.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} đ = {formatDong(item.gross)}</>
            ) : 'Thiếu số lượng hoặc giá khớp'}</p>
            <p className="text-xs text-muted-foreground">
              {item.fee != null ? <>Phí {formatDong(item.fee)}{!buy && item.tax != null && <> · Thuế {formatDong(item.tax)}</>}</> :
                item.costs != null ? <>Phí và thuế {formatDong(item.costs)}</> : 'Chưa có dữ liệu phí'}
              {' · '}{item.bot} · {formatDateTime(item.ts)}
            </p>
          </li>
        )
      })}
    </ul>
  )
  if (compact) return <details><summary className="cursor-pointer text-sm font-semibold">Chi tiết lệnh gần đây ({rows.length})</summary>{content}</details>
  return (
    <Panel title="Lệnh giả lập gần đây" note="Tối đa 20 lệnh mỗi bot. Tổng chi và thực nhận đã tính phí, thuế.">
      {content}
      {rows.length > 3 && <button type="button" className="w-full border-t pt-3 text-sm font-medium text-primary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Thu gọn' : `Xem cả ${rows.length} lệnh`}
      </button>}
    </Panel>
  )
}
