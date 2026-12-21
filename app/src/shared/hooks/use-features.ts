import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/core/api/http-client'

// Cờ tính năng (luật đợt 1.1.0): app đọc `features` từ /system/status và ẩn mục, nút, màn của tính năng chưa bật.
// Máy chủ cũ chưa có cờ, lỗi, hoặc đang tải thì coi như tắt; riêng chi tiêu (đã có từ đầu) coi như bật để thanh dưới không nháy.
export interface Features {
  gym: boolean
  connectors: boolean
  zalo_bridge: boolean
  // QĐ-62: tài khoản chủ (đại ca); người nhà thấy tắt Google, kết nối, Zalo, gym và không có màn Tài khoản.
  google: boolean
  owner: boolean
  // Chứng khoán: chỉ tài khoản chủ, máy chủ bật cờ khi đã nối dịch vụ bot giả lập.
  stock: boolean
  // Chi tiêu: mặc định bật; máy chủ tắt cờ thì ẩn ô ở thanh dưới, màn và thẻ Báo cáo.
  expense: boolean
}

export const FEATURES_OFF: Features = { gym: false, connectors: false, zalo_bridge: false, google: false, owner: false, stock: false, expense: true }
export const FEATURES_KEY = ['system', 'features'] as const

export function readFeatures(status: unknown): Features {
  const raw = (status as { features?: Partial<Record<keyof Features, unknown>> } | null)?.features
  if (!raw || typeof raw !== 'object') return FEATURES_OFF
  return {
    gym: raw.gym === true,
    connectors: raw.connectors === true,
    zalo_bridge: raw.zalo_bridge === true,
    // Máy chủ cũ chưa có cờ google, owner: chỉ có một người dùng là chủ.
    google: raw.google !== false,
    owner: raw.owner !== false,
    stock: raw.stock === true,
    // Máy chủ cũ chưa có cờ expense: chi tiêu luôn bật.
    expense: raw.expense !== false,
  }
}

function useFeaturesQuery() {
  return useQuery({
    queryKey: FEATURES_KEY,
    queryFn: () => apiGet<unknown>('/system/status'),
    staleTime: 10 * 60_000,
    retry: 1,
    select: readFeatures,
  })
}

export function useFeatures(): Features {
  return useFeaturesQuery().data ?? FEATURES_OFF
}

// Cho màn chặn: biết đã có câu trả lời đầu chưa (lỗi cũng tính là đã có, coi như tắt).
export function useFeatureState(): { features: Features; loaded: boolean } {
  const query = useFeaturesQuery()
  return { features: query.data ?? FEATURES_OFF, loaded: !query.isPending }
}
