import type { BoardRow } from '@/modules/stock/types/stock'

// Lọc và sắp bảng giá: tìm theo mã (hoặc tên, gõ không dấu), lọc ngành, chỉ mã đang giữ, sắp theo cột.

export type BoardSortKey = 'symbol' | 'price' | 'change_pct' | 'volume' | 'fund_score' | 'pe' | 'roe_pct'
export type SortDir = 'asc' | 'desc'

export interface BoardQuery {
  search: string
  sector: string | null
  heldOnly: boolean
  sortKey: BoardSortKey
  sortDir: SortDir
}

const collator = new Intl.Collator('vi')

// Bỏ dấu tiếng Việt để gõ không dấu vẫn tìm ra.
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
}

export const isHeld = (row: BoardRow) => (row.held_shares ?? 0) > 0

export function listSectors(rows: BoardRow[]): string[] {
  return [...new Set(rows.map((row) => row.sector).filter(Boolean))].sort(collator.compare)
}

// Mã thì chiều mặc định A tới Z; cột số thì lớn trước.
export const defaultSortDir = (key: BoardSortKey): SortDir => (key === 'symbol' ? 'asc' : 'desc')

export function filterBoard(rows: BoardRow[], query: Pick<BoardQuery, 'search' | 'sector' | 'heldOnly'>): BoardRow[] {
  const needle = foldText(query.search)
  return rows.filter((row) => {
    if (query.sector && row.sector !== query.sector) return false
    if (query.heldOnly && !isHeld(row)) return false
    if (!needle) return true
    return row.symbol.toLowerCase().includes(needle) || foldText(row.name ?? '').includes(needle)
  })
}

// Dòng thiếu số liệu ở cột đang sắp luôn nằm cuối, bất kể chiều sắp.
export function sortBoard(rows: BoardRow[], key: BoardSortKey, dir: SortDir): BoardRow[] {
  const factor = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    if (key === 'symbol') return factor * a.symbol.localeCompare(b.symbol)
    const x = a[key]
    const y = b[key]
    const xMissing = typeof x !== 'number' || !Number.isFinite(x)
    const yMissing = typeof y !== 'number' || !Number.isFinite(y)
    if (xMissing || yMissing) return xMissing && yMissing ? a.symbol.localeCompare(b.symbol) : xMissing ? 1 : -1
    return x === y ? a.symbol.localeCompare(b.symbol) : factor * (x - y)
  })
}

export function queryBoard(rows: BoardRow[], query: BoardQuery): BoardRow[] {
  return sortBoard(filterBoard(rows, query), query.sortKey, query.sortDir)
}
