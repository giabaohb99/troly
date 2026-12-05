import { apiDelete, apiGet, apiPost, toQuery } from '@/core/api/http-client'
import type { CryptoCard } from '@/modules/stock/types/crypto'
import type { Alert, AlertInput, AlertStatus, Cash, CashInput, FollowInput, Overview, Portfolio, Signal, SignalFilter, StockCard, SymbolDetail, Trade, TradeInput } from '@/modules/stock/types/stock'

// API Chứng khoán của máy chủ Trợ lý (/api/v1/stock). Chỉ đọc số liệu và ghi sổ danh mục thật; không đặt lệnh.

export const getOverview = () => apiGet<StockCard<Overview>>('/stock/overview')
export const getSymbol = (symbol: string) => apiGet<StockCard<SymbolDetail>>(`/stock/symbols/${encodeURIComponent(symbol)}`)

export const listSignals = (status: SignalFilter) => apiGet<{ items: Signal[] }>(`/stock/signals${toQuery({ status, limit: 50 })}`)
export const followSignal = (id: number, input: FollowInput) => apiPost<{ signal: Signal; trade: Trade; alerts?: Alert[] | null }>(`/stock/signals/${id}/follow`, input)
export const skipSignal = (id: number) => apiPost<Signal>(`/stock/signals/${id}/skip`)

export const getPortfolio = () => apiGet<Portfolio>('/stock/portfolio')
export const listTrades = () => apiGet<{ items: Trade[] }>(`/stock/trades${toQuery({ limit: 100 })}`)
export const createTrade = (input: TradeInput) => apiPost<Trade>('/stock/trades', input)
export const deleteTrade = (id: number) => apiDelete<{ deleted: number }>(`/stock/trades/${id}`)
export const listCash = () => apiGet<{ items: Cash[] }>('/stock/cash')
export const createCash = (input: CashInput) => apiPost<Cash>('/stock/cash', input)
export const deleteCash = (id: number) => apiDelete<{ deleted: number }>(`/stock/cash/${id}`)

// Mốc canh giá: trợ lý chỉ báo khi giá chạm mốc, không tự bán.
export const listAlerts = (status: AlertStatus | 'all', symbol?: string) => apiGet<{ items: Alert[] }>(`/stock/alerts${toQuery({ status, symbol })}`)
export const createAlert = (input: AlertInput) => apiPost<Alert>('/stock/alerts', input)
export const deleteAlert = (id: number) => apiDelete<{ deleted: number }>(`/stock/alerts/${id}`)

// Tiền ảo: các bot tiền ảo giả lập của cùng dịch vụ bot, chỉ để xem.
export const getCryptoOverview = () => apiGet<CryptoCard>('/stock/crypto/overview')
