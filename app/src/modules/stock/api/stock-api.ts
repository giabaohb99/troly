import { apiDelete, apiGet, apiPost, toQuery } from '@/core/api/http-client'
import type { Cash, CashInput, FollowInput, Overview, Portfolio, Signal, SignalFilter, StockCard, SymbolDetail, Trade, TradeInput } from '@/modules/stock/types/stock'

// API Chứng khoán của máy chủ Trợ lý (/api/v1/stock). Chỉ đọc số liệu và ghi sổ danh mục thật; không đặt lệnh.

export const getOverview = () => apiGet<StockCard<Overview>>('/stock/overview')
export const getSymbol = (symbol: string) => apiGet<StockCard<SymbolDetail>>(`/stock/symbols/${encodeURIComponent(symbol)}`)

export const listSignals = (status: SignalFilter) => apiGet<{ items: Signal[] }>(`/stock/signals${toQuery({ status, limit: 50 })}`)
export const followSignal = (id: number, input: FollowInput) => apiPost<{ signal: Signal; trade: Trade }>(`/stock/signals/${id}/follow`, input)
export const skipSignal = (id: number) => apiPost<Signal>(`/stock/signals/${id}/skip`)

export const getPortfolio = () => apiGet<Portfolio>('/stock/portfolio')
export const listTrades = () => apiGet<{ items: Trade[] }>(`/stock/trades${toQuery({ limit: 100 })}`)
export const createTrade = (input: TradeInput) => apiPost<Trade>('/stock/trades', input)
export const deleteTrade = (id: number) => apiDelete<{ deleted: number }>(`/stock/trades/${id}`)
export const listCash = () => apiGet<{ items: Cash[] }>('/stock/cash')
export const createCash = (input: CashInput) => apiPost<Cash>('/stock/cash', input)
export const deleteCash = (id: number) => apiDelete<{ deleted: number }>(`/stock/cash/${id}`)
