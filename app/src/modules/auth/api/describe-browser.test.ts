import { describe, expect, it } from 'vitest'
import { describeBrowser } from '@/modules/auth/api/auth-api'
import { readFeatures } from '@/shared/hooks/use-features'

describe('describeBrowser (QĐ-62: tên máy trong màn Tài khoản)', () => {
  it('đọc tên trình duyệt và hệ điều hành', () => {
    const chromeWin = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36'
    const edge = `${chromeWin} Edg/150.0`
    const safariMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'
    expect(describeBrowser(chromeWin)).toBe('Chrome trên Windows')
    expect(describeBrowser(edge)).toBe('Edge trên Windows')
    expect(describeBrowser(safariMac)).toBe('Safari trên Mac')
  })
})

describe('readFeatures', () => {
  it('máy chủ cũ chưa có cờ owner, google thì coi là chủ', () => {
    expect(readFeatures({ features: { gym: true } })).toMatchObject({ owner: true, google: true, gym: true })
  })
  it('người nhà: tắt phần của chủ', () => {
    const f = readFeatures({ features: { gym: false, connectors: false, zalo_bridge: false, google: false, owner: false } })
    expect(f).toMatchObject({ owner: false, google: false, connectors: false })
  })
})
