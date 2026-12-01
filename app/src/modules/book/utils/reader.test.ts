import { describe, expect, it } from 'vitest'
import { locatePage, pickProgress, stepZoom, toPageRects } from '@/modules/book/utils/reader'

describe('toPageRects', () => {
  const page = { left: 100, top: 200, width: 500, height: 1000 }

  it('đổi ô chọn ra tỉ lệ trang và gộp ô cùng dòng', () => {
    const rects = toPageRects(
      [
        { left: 150, top: 300, width: 100, height: 20 },
        { left: 252, top: 301, width: 80, height: 19 },
        { left: 150, top: 330, width: 200, height: 20 },
      ],
      page,
    )
    expect(rects).toEqual([
      [0.1, 0.1, 0.364, 0.02],
      [0.1, 0.13, 0.4, 0.02],
    ])
  })

  it('cắt phần ngoài trang, bỏ ô rỗng', () => {
    expect(toPageRects([{ left: 50, top: 190, width: 100, height: 20 }, { left: 0, top: 0, width: 0, height: 0 }], page)).toEqual([[0, 0, 0.1, 0.01]])
  })
})

describe('pickProgress', () => {
  it('lấy vị trí mới hơn giữa máy chủ và máy', () => {
    const server = { page: 40, offset: 0.2, at: '2026-12-01T10:00:00Z' }
    expect(pickProgress(server, null)).toEqual({ page: 40, offset: 0.2 })
    expect(pickProgress(server, { page: 12, offset: 0, at: Date.parse('2026-12-01T09:00:00Z') })).toEqual({ page: 40, offset: 0.2 })
    expect(pickProgress(server, { page: 45, offset: 0.5, at: Date.parse('2026-12-01T10:05:00Z') })).toEqual({ page: 45, offset: 0.5 })
  })
})

describe('locatePage', () => {
  it('tìm trang theo vị trí cuộn', () => {
    const tops = [0, 1010, 2020, 3030]
    const heights = [1000, 1000, 1000, 1000]
    expect(locatePage(tops, heights, 0, 900)).toEqual({ page: 1, offset: 0 })
    expect(locatePage(tops, heights, 1500, 900)).toEqual({ page: 2, offset: 0.49 })
    expect(locatePage(tops, heights, 5000, 900)).toEqual({ page: 4, offset: 1 })
  })
})

describe('stepZoom', () => {
  it('tăng giảm theo nấc', () => {
    expect(stepZoom(1, 1)).toBe(1.15)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(3, 1)).toBe(3)
    expect(stepZoom(0.6, -1)).toBe(0.6)
  })
})
