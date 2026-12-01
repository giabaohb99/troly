import { apiGet, apiPost, ensureAccessToken } from '@/core/api/http-client'
import { clearSession, saveTokens, type Tokens } from '@/core/auth/session'
import { getAppVersion, isNative } from '@/core/config'
import { Secure } from '@/core/native/secure'
import { STORAGE_KEYS } from '@/shared/constants/storage-keys'

export interface User {
  id: number
  name: string
  email: string | null
  username?: string | null
  timezone: string
  // QĐ-62: chủ hoặc người nhà; người nhà nhận mật khẩu tạm và phải đổi ở lần đăng nhập đầu.
  role?: 'owner' | 'member'
  must_change_password?: boolean
}

export async function login(email: string, password: string): Promise<User> {
  const data = await apiPost<Tokens & { user: User }>('/auth/login', { email, password, label: describeDevice().name, web_cookie: !isNative }, { auth: false })
  await saveTokens(data)
  void registerDeviceOnce()
  return data.user
}

// Chưa có mã làm mới thì trả null, không gọi máy chủ.
export async function fetchMe(): Promise<User | null> {
  const token = await ensureAccessToken()
  if (!token) return null
  return apiGet<User>('/auth/me')
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiPost('/auth/change-password', { current_password: currentPassword, new_password: newPassword })
}

export async function logout(): Promise<void> {
  try {
    await apiPost('/auth/logout')
  } finally {
    await clearSession()
  }
}

// Đọc đời máy từ user agent của WebView, ví dụ "Android 15; SM-S936B".
export function describeDevice(userAgent = navigator.userAgent) {
  const android = userAgent.match(/Android\s+([\d.]+);\s*([^;)]+)/)
  const model = android ? android[2].replace(/\s+Build.*$/, '').trim() : 'Trình duyệt'
  const manufacturer = /^SM-|samsung/i.test(model) ? 'samsung' : android ? 'android' : 'web'
  const name = /^SM-S93/.test(model) ? 'Galaxy S25+' : android ? model : describeBrowser(userAgent)
  return { name, model, manufacturer, osVersion: android ? `Android ${android[1]}` : 'web' }
}

// Tên trình duyệt cho danh sách máy đang đăng nhập (QĐ-62), ví dụ "Chrome trên Windows".
export function describeBrowser(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Trình duyệt'
  const os = /Windows/.test(userAgent)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(userAgent)
      ? /iPhone|iPad/.test(userAgent)
        ? 'iPhone'
        : 'Mac'
      : /Linux/.test(userAgent)
        ? 'Linux'
        : ''
  return os ? `${browser} trên ${os}` : browser
}

// Đăng ký điện thoại một lần sau lần đăng nhập đầu; mã thiết bị trả một lần, cất qua plugin Secure
// cho plugin nghe thông báo dùng ở Phase 2 (30-app-android.md mục 3.5). Lỗi thì lần đăng nhập sau thử lại.
async function registerDeviceOnce(): Promise<void> {
  if (!isNative) return
  const { value } = await Secure.get({ key: 'device_token' })
  if (value) return
  const device = describeDevice()
  const version = getAppVersion()
  try {
    const data = await apiPost<{ device: { id?: number } | null; device_token: string }>('/devices', {
      name: device.name,
      model: device.model,
      manufacturer: device.manufacturer,
      os_version: device.osVersion,
      app_version_code: version.code,
      app_version_name: version.name,
    })
    await Secure.set({ key: 'device_token', value: data.device_token })
    // Để màn Cài đặt biết dòng nào là máy này (không cho tự thu hồi nhầm).
    if (typeof data.device?.id === 'number') localStorage.setItem(STORAGE_KEYS.currentDeviceId, String(data.device.id))
  } catch {
    // Không chặn đăng nhập.
  }
}
