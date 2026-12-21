import { describe, expect, it } from 'vitest'
import { healthLabel } from '@/modules/plan/pages/plan-page'
import { screenToRoute } from '@/shared/utils/screen-route'

describe('Kế hoạch', () => {
  it('ghi sức khỏe mốc bằng chữ', () => {
    expect(healthLabel('tre', -3, '2026-12-18')).toBe('Trễ, hạn 18/12')
    expect(healthLabel('nguy_co', 2, '2026-12-23')).toBe('Có nguy cơ trễ, còn 2 ngày')
    expect(healthLabel('dung_han', 30, '2027-01-20')).toBe('Đúng hạn, còn 30 ngày')
    expect(healthLabel('xong', null, null)).toBe('Xong')
    expect(healthLabel(null, null, null)).toBeNull()
  })

  it('mở đúng màn từ nút của trợ lý', () => {
    expect(screenToRoute('plan_list', null)).toBe('/ke-hoach')
    expect(screenToRoute('plan_detail', { plan_id: 4 })).toBe('/ke-hoach/4')
  })
})
