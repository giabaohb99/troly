import { describe, expect, it } from 'vitest'
import type { Annotation } from '@/modules/book/types/book'
import { offsetWithin, parseSection, pickPosition, segmentsFor, stepFont } from '@/modules/book/utils/reader'

const hl = (id: number, start_p: number, start_off: number, end_p: number, end_off: number): Annotation => ({
  id,
  book_id: 1,
  kind: 'highlight',
  section: 1,
  start_p,
  start_off,
  end_p,
  end_off,
  page: 1,
  color: 'yellow',
  quote: null,
  note: null,
  created_at: '',
  updated_at: '',
})

describe('parseSection', () => {
  it('chỉ lấy h2, h3, p có data-i và chỉ lấy chữ', () => {
    const blocks = parseSection('<h2 data-i="3" data-page="2">Chương 1</h2><p data-i="4" data-page="2">Có <b>đậm</b> &lt;script&gt;</p><div data-i="5">bỏ</div><script>x</script>')
    expect(blocks).toEqual([
      { tag: 'h2', i: 3, page: 2, text: 'Chương 1' },
      { tag: 'p', i: 4, page: 2, text: 'Có đậm <script>' },
    ])
  })
})

describe('segmentsFor', () => {
  const block = { tag: 'p' as const, i: 5, page: 1, text: 'abcdefghij' }

  it('không có highlight thì nguyên đoạn', () => {
    expect(segmentsFor(block, [])).toEqual([{ text: 'abcdefghij', marks: [] }])
  })

  it('cắt theo highlight trong đoạn, chồng nhau và tràn từ đoạn trước', () => {
    const a = hl(1, 5, 2, 5, 6)
    const b = hl(2, 5, 4, 5, 8)
    const c = hl(3, 3, 0, 5, 1)
    const segs = segmentsFor(block, [a, b, c])
    expect(segs.map((s) => [s.text, s.marks.map((m) => m.id)])).toEqual([
      ['a', [3]],
      ['b', []],
      ['cd', [1]],
      ['ef', [1, 2]],
      ['gh', [2]],
      ['ij', []],
    ])
  })
})

describe('offsetWithin', () => {
  it('tính vị trí ký tự qua các thẻ con', () => {
    const p = document.createElement('p')
    p.innerHTML = 'ab<mark>cd</mark>ef'
    const ef = p.lastChild as Text
    expect(offsetWithin(p, ef, 1)).toBe(5)
  })
})

describe('pickPosition', () => {
  it('lấy vị trí mới hơn giữa máy chủ và máy', () => {
    const server = { section: 3, paragraph: 40, page: 12, at: '2026-12-01T10:00:00Z' }
    expect(pickPosition(server, null)).toEqual({ section: 3, paragraph: 40, page: 12 })
    expect(pickPosition(server, { section: 1, paragraph: 2, page: 1, at: Date.parse('2026-12-01T09:00:00Z') })).toEqual({ section: 3, paragraph: 40, page: 12 })
    expect(pickPosition(null, { section: 2, paragraph: 9, page: 5, at: 1 })).toEqual({ section: 2, paragraph: 9, page: 5 })
    expect(pickPosition(null, null)).toBeNull()
  })
})

describe('stepFont', () => {
  it('tăng giảm theo nấc', () => {
    expect(stepFont(18, 1)).toBe(20)
    expect(stepFont(18, -1)).toBe(16)
    expect(stepFont(32, 1)).toBe(32)
  })
})
