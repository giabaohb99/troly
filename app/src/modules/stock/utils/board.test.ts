import { describe, expect, it } from 'vitest'
import type { BoardRow } from '@/modules/stock/types/stock'
import { defaultSortDir, filterBoard, listSectors, queryBoard, sortBoard } from '@/modules/stock/utils/board'

function row(symbol: string, extra: Partial<BoardRow> = {}): BoardRow {
  return {
    symbol,
    name: symbol,
    exchange: 'HOSE',
    sector: 'Ngân hàng',
    price: 20000,
    ref: 20000,
    ceiling: 21400,
    floor: 18600,
    change_pct: 0,
    volume: 1000,
    foreign_net_bn: 0,
    fund_score: 0.5,
    pe: 10,
    pb: 1,
    roe_pct: 15,
    market_cap_bn: 1000,
    ...extra,
  }
}

const rows: BoardRow[] = [
  row('VCB', { name: 'Vietcombank', price: 49200, change_pct: -0.4, volume: 3_000_000, pe: 9.86, roe_pct: 17.36, fund_score: 0.61 }),
  row('FPT', { name: 'FPT Corp', sector: 'Công nghệ Thông tin', price: 46800, change_pct: 2.63, volume: 17_000_000, pe: 8.32, roe_pct: 26.02, fund_score: 0.57, held_shares: 100 }),
  row('VNM', { name: 'VINAMILK', sector: 'Thực phẩm và đồ uống', price: 55200, change_pct: 0, volume: 2_000_000, pe: null, roe_pct: null, fund_score: null }),
  row('ACB', { name: 'ACB', price: 20100, change_pct: 1.26, volume: 3_900_000, pe: 7.16, roe_pct: 16.23, fund_score: 0.55, held_shares: 0 }),
  row('DBC', { name: 'Tập đoàn DABACO', sector: 'Thực phẩm và đồ uống', price: 15950, change_pct: -1.5, volume: 900_000, pe: 5.2, roe_pct: 20.8, fund_score: 0.58 }),
]

const symbols = (list: BoardRow[]) => list.map((r) => r.symbol)
const all = { search: '', sector: null, heldOnly: false }

describe('lọc bảng giá', () => {
  it('tìm theo mã, không phân biệt hoa thường', () => {
    expect(symbols(filterBoard(rows, { ...all, search: 'fp' }))).toEqual(['FPT'])
    expect(symbols(filterBoard(rows, { ...all, search: ' VC ' }))).toEqual(['VCB'])
  })

  it('tìm theo tên, gõ không dấu', () => {
    expect(symbols(filterBoard(rows, { ...all, search: 'vinamilk' }))).toEqual(['VNM'])
    expect(symbols(filterBoard(rows, { ...all, search: 'tap doan' }))).toEqual(['DBC'])
  })

  it('lọc theo ngành', () => {
    expect(symbols(filterBoard(rows, { ...all, sector: 'Ngân hàng' }))).toEqual(['VCB', 'ACB'])
    expect(symbols(filterBoard(rows, { search: 'ac', sector: 'Ngân hàng', heldOnly: false }))).toEqual(['ACB'])
  })

  it('chỉ mã đang giữ thật: held_shares lớn hơn 0', () => {
    expect(symbols(filterBoard(rows, { ...all, heldOnly: true }))).toEqual(['FPT'])
  })

  it('không khớp thì rỗng', () => {
    expect(filterBoard(rows, { ...all, search: 'zzz' })).toEqual([])
  })

  it('danh sách ngành không trùng, xếp theo bảng chữ cái tiếng Việt', () => {
    expect(listSectors(rows)).toEqual(['Công nghệ Thông tin', 'Ngân hàng', 'Thực phẩm và đồ uống'])
  })
})

describe('sắp bảng giá', () => {
  it('theo mã', () => {
    expect(symbols(sortBoard(rows, 'symbol', 'asc'))).toEqual(['ACB', 'DBC', 'FPT', 'VCB', 'VNM'])
    expect(symbols(sortBoard(rows, 'symbol', 'desc'))).toEqual(['VNM', 'VCB', 'FPT', 'DBC', 'ACB'])
  })

  it('theo phần trăm hôm nay, khối lượng, giá', () => {
    expect(symbols(sortBoard(rows, 'change_pct', 'desc'))).toEqual(['FPT', 'ACB', 'VNM', 'VCB', 'DBC'])
    expect(symbols(sortBoard(rows, 'volume', 'desc'))[0]).toBe('FPT')
    expect(symbols(sortBoard(rows, 'price', 'asc'))[0]).toBe('DBC')
  })

  it('dòng thiếu số liệu luôn nằm cuối ở cả hai chiều', () => {
    expect(symbols(sortBoard(rows, 'pe', 'asc'))).toEqual(['DBC', 'ACB', 'FPT', 'VCB', 'VNM'])
    expect(symbols(sortBoard(rows, 'pe', 'desc'))).toEqual(['VCB', 'FPT', 'ACB', 'DBC', 'VNM'])
    expect(symbols(sortBoard(rows, 'roe_pct', 'desc')).at(-1)).toBe('VNM')
    expect(symbols(sortBoard(rows, 'fund_score', 'asc')).at(-1)).toBe('VNM')
  })

  it('không đổi mảng gốc', () => {
    const before = symbols(rows)
    sortBoard(rows, 'price', 'desc')
    expect(symbols(rows)).toEqual(before)
  })

  it('chiều mặc định: mã A tới Z, cột số lớn trước', () => {
    expect(defaultSortDir('symbol')).toBe('asc')
    expect(defaultSortDir('change_pct')).toBe('desc')
  })

  it('lọc rồi sắp', () => {
    expect(symbols(queryBoard(rows, { search: '', sector: 'Thực phẩm và đồ uống', heldOnly: false, sortKey: 'price', sortDir: 'desc' }))).toEqual(['VNM', 'DBC'])
  })
})
