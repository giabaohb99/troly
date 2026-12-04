import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Briefcase, Search, SearchX, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Chip, ChipRow } from '@/modules/stock/components/stock-ui'
import type { BoardRow } from '@/modules/stock/types/stock'
import { defaultSortDir, isHeld, listSectors, queryBoard, type BoardSortKey, type SortDir } from '@/modules/stock/utils/board'
import { priceTone, TONE_LABEL, TONE_TEXT, type PriceTone } from '@/modules/stock/utils/price-tone'
import { formatChangePct, formatPct, formatPrice, formatRatio, formatScore, formatShares, formatVolume } from '@/modules/stock/utils/stock-format'
import { EmptyState } from '@/shared/components/empty-state'
import { Input } from '@/shared/ui/input'
import { cn } from '@/shared/utils/cn'

const COLUMNS: { key: BoardSortKey; label: string; title: string }[] = [
  { key: 'symbol', label: 'Mã', title: 'Mã cổ phiếu' },
  { key: 'price', label: 'Giá', title: 'Giá hiện tại (đồng)' },
  { key: 'change_pct', label: '%', title: 'Thay đổi hôm nay' },
  { key: 'volume', label: 'KL', title: 'Khối lượng hôm nay' },
  { key: 'fund_score', label: 'Điểm', title: 'Điểm cơ bản 0 tới 1 so với mã cùng ngành' },
  { key: 'pe', label: 'P/E', title: 'Giá trên lợi nhuận' },
  { key: 'roe_pct', label: 'ROE', title: 'Lợi nhuận trên vốn chủ' },
]

const LEGEND: PriceTone[] = ['ceiling', 'up', 'ref', 'down', 'floor']

// Một dòng bảng giá. memo: lần làm mới 30 giây chỉ vẽ lại dòng có số đổi (TanStack Query giữ nguyên đối tượng không đổi).
const BoardLine = memo(function BoardLine({ row, onOpen }: { row: BoardRow; onOpen: (symbol: string) => void }) {
  const tone = TONE_TEXT[priceTone(row)]
  const held = isHeld(row)
  return (
    <tr onClick={() => onOpen(row.symbol)} className="h-12 cursor-pointer border-b last:border-b-0 hover:bg-secondary/60">
      <th scope="row" className="sticky left-0 z-10 max-w-28 bg-background py-1 pr-2 pl-4 text-left font-normal lg:pl-3">
        <Link to={`/chung-khoan/${row.symbol}`} onClick={(event) => event.stopPropagation()} className="flex items-center gap-1 font-bold">
          <span className={tone}>{row.symbol}</span>
          {held && <Briefcase className="size-3.5 shrink-0 text-primary" aria-label={`Đang giữ ${formatShares(row.held_shares)} cổ phiếu`} />}
        </Link>
        <span className="block truncate text-[11px] leading-tight text-muted-foreground">{held ? `Đang giữ ${formatShares(row.held_shares)}` : row.name}</span>
      </th>
      <td className={cn('px-2 text-right font-semibold', tone)}>{formatPrice(row.price)}</td>
      <td className={cn('px-2 text-right', tone)}>{formatChangePct(row.change_pct)}</td>
      <td className="px-2 text-right">{formatVolume(row.volume)}</td>
      <td className="px-2 text-right">{formatScore(row.fund_score)}</td>
      <td className="px-2 text-right">{formatRatio(row.pe, 1)}</td>
      <td className="py-1 pr-4 pl-2 text-right lg:pr-3">{formatPct(row.roe_pct, 1)}</td>
    </tr>
  )
})

// Thẻ Bảng giá: rổ 100 mã, tìm theo mã, lọc ngành, sắp theo cột, đánh dấu mã đang giữ thật.
export function BoardTab({ rows }: { rows: BoardRow[] }) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [sector, setSector] = useState<string | null>(null)
  const [heldOnly, setHeldOnly] = useState(false)
  const [sort, setSort] = useState<{ key: BoardSortKey; dir: SortDir }>({ key: 'symbol', dir: 'asc' })
  // Gõ tìm không bị khựng trên điện thoại: bảng lọc theo giá trị trễ.
  const deferredSearch = useDeferredValue(search)

  const sectors = useMemo(() => listSectors(rows), [rows])
  const heldCount = useMemo(() => rows.filter(isHeld).length, [rows])
  const visible = useMemo(
    () => queryBoard(rows, { search: deferredSearch, sector, heldOnly, sortKey: sort.key, sortDir: sort.dir }),
    [rows, deferredSearch, sector, heldOnly, sort],
  )
  const open = useCallback((symbol: string) => navigate(`/chung-khoan/${symbol}`), [navigate])
  const toggleSort = (key: BoardSortKey) => setSort((current) => (current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultSortDir(key) }))

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm mã, ví dụ FPT"
          aria-label="Tìm mã"
          autoCapitalize="characters"
          autoComplete="off"
          className="h-11 px-9"
        />
        {search && (
          <button type="button" aria-label="Xóa chữ tìm" onClick={() => setSearch('')} className="absolute top-1/2 right-1 flex size-9 -translate-y-1/2 items-center justify-center text-muted-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>
      <ChipRow label="Lọc theo ngành">
        <Chip
          active={sector === null && !heldOnly}
          onClick={() => {
            setSector(null)
            setHeldOnly(false)
          }}
        >
          Tất cả
        </Chip>
        {heldCount > 0 && (
          <Chip active={heldOnly} onClick={() => setHeldOnly((value) => !value)}>
            Đang giữ ({heldCount})
          </Chip>
        )}
        {sectors.map((name) => (
          <Chip key={name} active={sector === name} onClick={() => setSector(sector === name ? null : name)}>
            {name}
          </Chip>
        ))}
      </ChipRow>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{visible.length === rows.length ? `${rows.length} mã` : `${visible.length} trên ${rows.length} mã`}</span>
        <span className="flex gap-2.5" aria-label="Chú giải màu giá">
          {LEGEND.map((tone) => (
            <span key={tone} className={cn('font-medium', TONE_TEXT[tone])}>
              {TONE_LABEL[tone]}
            </span>
          ))}
        </span>
      </div>
      {visible.length === 0 ? (
        <EmptyState icon={SearchX} text="Không có mã nào khớp. Thử mã khác hoặc bỏ bớt bộ lọc." />
      ) : (
        <div className="-mx-4 overflow-x-auto lg:mx-0 lg:rounded-2xl lg:border">
          <table className="w-full min-w-[33rem] border-collapse text-sm tabular-nums">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                {COLUMNS.map((column, index) => {
                  const active = sort.key === column.key
                  const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className={cn('p-0 font-medium', index === 0 && 'sticky left-0 z-10 bg-background')}
                    >
                      <button
                        type="button"
                        title={column.title}
                        onClick={() => toggleSort(column.key)}
                        className={cn(
                          'flex h-11 w-full items-center gap-0.5 px-2',
                          index === 0 ? 'justify-start pl-4 lg:pl-3' : 'justify-end',
                          index === COLUMNS.length - 1 && 'pr-4 lg:pr-3',
                          active && 'text-foreground',
                        )}
                      >
                        {column.label}
                        {active && <Arrow className="size-3" />}
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <BoardLine key={row.symbol} row={row} onOpen={open} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
