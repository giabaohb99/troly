import type { Signal } from '@/modules/stock/types/stock'
import { formatDong } from '@/modules/stock/utils/stock-format'

// Mở màn chat với câu hỏi điền sẵn trong ô nhập (cơ chế /?hoi= sẵn có của màn Chat); người dùng tự bấm gửi.
export const askPath = (question: string) => `/?hoi=${encodeURIComponent(question)}`

export const symbolQuestion = (symbol: string) => `Phân tích mã ${symbol}: cơ bản, kỹ thuật, tin tức và rủi ro.`

export function signalQuestion(signal: Signal): string {
  const action = signal.side === 'buy' ? 'mua' : 'bán'
  const price = signal.price_vnd ? ` giá ${formatDong(signal.price_vnd)}` : ''
  return `Bot giả lập ${signal.bot_name} vừa ${action} ${signal.symbol}${price}. ${symbolQuestion(signal.symbol)}`
}
