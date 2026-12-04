import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createCash,
  createTrade,
  deleteCash,
  deleteTrade,
  followSignal,
  getOverview,
  getPortfolio,
  getSymbol,
  listCash,
  listSignals,
  listTrades,
  skipSignal,
} from '@/modules/stock/api/stock-api'
import type { BoardRow, CashInput, FollowInput, SignalFilter, TradeInput } from '@/modules/stock/types/stock'
import { queryKeys } from '@/shared/constants/query-keys'

// Làm mới định kỳ khi màn đang mở; TanStack Query tự dừng khi app xuống nền.
const LIVE_MS = 30_000

export function useStockOverview() {
  return useQuery({ queryKey: queryKeys.stock.overview, queryFn: getOverview, refetchInterval: LIVE_MS, staleTime: 10_000 })
}

// Một dòng bảng giá của mã (khối ngoại, điểm cơ bản) lấy từ cùng bộ đệm với màn chính.
export function useBoardRow(symbol: string): BoardRow | null {
  const query = useQuery({
    queryKey: queryKeys.stock.overview,
    queryFn: getOverview,
    refetchInterval: LIVE_MS,
    staleTime: 10_000,
    select: (card) => card.data?.board.find((row) => row.symbol === symbol) ?? null,
  })
  return query.data ?? null
}

export function useSignals(status: SignalFilter) {
  return useQuery({ queryKey: queryKeys.stock.signals(status), queryFn: () => listSignals(status), refetchInterval: LIVE_MS, select: (data) => data.items })
}

export function useStockSymbol(symbol: string) {
  return useQuery({ queryKey: queryKeys.stock.symbol(symbol), queryFn: () => getSymbol(symbol), enabled: symbol !== '', refetchInterval: 60_000, staleTime: 10_000 })
}

export function usePortfolio() {
  return useQuery({ queryKey: queryKeys.stock.portfolio, queryFn: getPortfolio, refetchInterval: 60_000 })
}

export function useTrades(enabled = true) {
  return useQuery({ queryKey: queryKeys.stock.trades, queryFn: listTrades, enabled, select: (data) => data.items })
}

export function useCashEntries(enabled = true) {
  return useQuery({ queryKey: queryKeys.stock.cash, queryFn: listCash, enabled, select: (data) => data.items })
}

// Ghi sổ xong thì làm mới mọi truy vấn chứng khoán: danh mục, tín hiệu, bảng giá (mã đang giữ), trang mã.
// Quyết tín hiệu thì lỗi cũng làm mới: máy chủ trả 409 khi tín hiệu đã được quyết, tức danh sách trên màn đang cũ.
function useInvalidateStock() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.stock.all })
}

export function useFollowSignal() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: ({ id, input }: { id: number; input: FollowInput }) => followSignal(id, input), onSettled: () => invalidate() })
}

export function useSkipSignal() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (id: number) => skipSignal(id), onSettled: () => invalidate() })
}

export function useCreateTrade() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (input: TradeInput) => createTrade(input), onSuccess: () => invalidate() })
}

export function useDeleteTrade() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (id: number) => deleteTrade(id), onSuccess: () => invalidate() })
}

export function useCreateCash() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (input: CashInput) => createCash(input), onSuccess: () => invalidate() })
}

export function useDeleteCash() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (id: number) => deleteCash(id), onSuccess: () => invalidate() })
}
