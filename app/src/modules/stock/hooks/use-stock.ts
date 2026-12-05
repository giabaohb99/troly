import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAlert,
  createCash,
  createTrade,
  deleteAlert,
  deleteCash,
  deleteTrade,
  followSignal,
  getCryptoOverview,
  getOverview,
  getPortfolio,
  getSymbol,
  listAlerts,
  listCash,
  listSignals,
  listTrades,
  skipSignal,
} from '@/modules/stock/api/stock-api'
import type { AlertInput, AlertStatus, BoardRow, CashInput, FollowInput, SignalFilter, TradeInput } from '@/modules/stock/types/stock'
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

// Mốc canh giá theo trạng thái, lọc theo mã nếu có. Máy chủ cũ chưa có đường này thì coi như không có mốc nào.
export function useAlerts(status: AlertStatus | 'all', symbol = '', enabled = true) {
  return useQuery({
    queryKey: queryKeys.stock.alerts(status, symbol),
    queryFn: () => listAlerts(status, symbol || undefined),
    enabled,
    refetchInterval: 60_000,
    retry: false,
    select: (data) => data.items ?? [],
  })
}

export function useCreateAlert() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (input: AlertInput) => createAlert(input), onSuccess: () => invalidate() })
}

export function useDeleteAlert() {
  const invalidate = useInvalidateStock()
  return useMutation({ mutationFn: (id: number) => deleteAlert(id), onSettled: () => invalidate() })
}

// Màn Tiền ảo xem trực tiếp: hỏi lại mỗi 5 giây khi màn đang mở và tab đang hiện (ẩn tab hoặc rời màn thì dừng).
// Tải lại không xóa dữ liệu đang hiện nên màn không nháy; lỗi một lượt thì không thử lại ngay, chờ lượt 5 giây sau.
export function useCryptoOverview() {
  return useQuery({ queryKey: queryKeys.stock.crypto, queryFn: getCryptoOverview, refetchInterval: 5_000, refetchIntervalInBackground: false, retry: false })
}
