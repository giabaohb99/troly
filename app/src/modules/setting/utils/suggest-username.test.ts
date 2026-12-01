import { describe, expect, it } from 'vitest'
import { suggestUsername } from '@/modules/setting/utils/suggest-username'

describe('suggestUsername', () => {
  it('bỏ dấu, viết liền, chữ thường', () => {
    expect(suggestUsername('Bé Na')).toBe('bena')
    expect(suggestUsername('Chị Hai Đào')).toBe('chihaidao')
    expect(suggestUsername('Mẹ')).toBe('me')
  })
})
