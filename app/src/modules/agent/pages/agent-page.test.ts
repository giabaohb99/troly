import { describe, expect, it } from 'vitest'
import { lastRunLabel, plainSummary } from '@/modules/agent/pages/agent-page'

describe('lastRunLabel', () => {
  it('chưa chạy lần nào thì không hiện', () => {
    expect(lastRunLabel({ last_status: null, last_run_at: null })).toBeNull()
  })
  it('lỗi hiện màu đỏ', () => {
    const label = lastRunLabel({ last_status: 'failed', last_run_at: null })
    expect(label?.text).toBe('Lỗi')
    expect(label?.tone).toBe('text-destructive')
  })
})

describe('plainSummary', () => {
  it('bỏ dấu in đậm và tiêu đề Markdown', () => {
    expect(plainSummary('### Tin sáng\nCó **2 cuộc họp**.')).toBe('Tin sáng\nCó 2 cuộc họp.')
  })
})
