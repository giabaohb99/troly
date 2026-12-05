import { useEffect, useState } from 'react'

// Giờ hiện tại (mili giây), tự cập nhật theo nhịp: dùng cho chữ phụ thuộc thời gian (mất kết nối sau 15 giây, đã giữ bao lâu).
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}
