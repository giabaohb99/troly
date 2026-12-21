import { describe, expect, it } from 'vitest'
import { splitBlocks } from '@/shared/utils/text-blocks'

describe('splitBlocks', () => {
  it('chia đoạn, tiêu đề, gạch đầu dòng, danh sách số', () => {
    const text = '### Tuần này\nViệc chính là **F1.2**.\nCòn lại:\n\n- Ôn B1\n- Gọi Khoa Sau đại học\n  hỏi lịch học\n\n1. Đọc đề\n2. Làm bài'
    expect(splitBlocks(text)).toEqual([
      { type: 'heading', text: 'Tuần này' },
      { type: 'paragraph', text: 'Việc chính là **F1.2**.\nCòn lại:' },
      { type: 'bullets', items: ['Ôn B1', 'Gọi Khoa Sau đại học\nhỏi lịch học'] },
      { type: 'numbers', items: ['Đọc đề', 'Làm bài'], start: 1 },
    ])
  })

  it('chữ thường không bị đổi', () => {
    expect(splitBlocks('Một dòng\nhai dòng')).toEqual([{ type: 'paragraph', text: 'Một dòng\nhai dòng' }])
    expect(splitBlocks('Giá -5% hôm nay')).toEqual([{ type: 'paragraph', text: 'Giá -5% hôm nay' }])
  })
})
