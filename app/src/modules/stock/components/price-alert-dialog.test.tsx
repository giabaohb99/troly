import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/core/api/api-error'
import { createAlert, deleteAlert, listAlerts } from '@/modules/stock/api/stock-api'
import { PriceAlertDialog } from '@/modules/stock/components/price-alert-dialog'
import type { Alert } from '@/modules/stock/types/stock'
import { ALERT_NOTE } from '@/modules/stock/utils/alerts'

vi.mock('@/modules/stock/api/stock-api', () => ({
  listAlerts: vi.fn(),
  createAlert: vi.fn(),
  deleteAlert: vi.fn(),
}))

const stop: Alert = {
  id: 7,
  symbol: 'HPG',
  kind: 'stop_loss',
  price_vnd: 17820,
  start_price_vnd: null,
  trail_pct: null,
  peak_price_vnd: null,
  trigger_price_vnd: 17820,
  status: 'active',
  triggered_at: null,
  triggered_price_vnd: null,
  signal_id: null,
  note: null,
  created_at: '2026-12-04T02:00:00Z',
}

function renderDialog() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PriceAlertDialog open onOpenChange={() => {}} symbol="HPG" price={19800} avgPrice={19000} />
    </QueryClientProvider>,
  )
}

const section = async (name: string) => within(await screen.findByRole('region', { name }))

describe('hộp Mốc canh giá', () => {
  beforeEach(() => {
    vi.mocked(listAlerts).mockReset().mockResolvedValue({ items: [stop] })
    vi.mocked(createAlert).mockReset().mockResolvedValue({ ...stop, id: 8, kind: 'take_profit', price_vnd: 24750 })
    vi.mocked(deleteAlert).mockReset().mockResolvedValue({ deleted: 7 })
  })

  it('luôn nói rõ trợ lý chỉ báo, không tự bán; chỉ hỏi mốc đang chờ của đúng mã', async () => {
    renderDialog()
    expect(screen.getByText(ALERT_NOTE)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/nên bán|nên mua/i)
    await section('Mốc dừng lỗ')
    expect(listAlerts).toHaveBeenCalledWith('active', 'HPG')
  })

  it('hiện mốc đang có, điền sẵn ô nhập; ba phần Dừng lỗ, Chốt lời, Bám đỉnh', async () => {
    renderDialog()
    const stopLoss = await section('Mốc dừng lỗ')
    expect(stopLoss.getByText('Dừng lỗ 17.820')).toBeInTheDocument()
    expect((stopLoss.getByLabelText('Giá dừng lỗ (đ)') as HTMLInputElement).value).toBe('17.820')
    expect(stopLoss.getByRole('button', { name: 'Đổi mốc' })).toBeInTheDocument()
    expect((await section('Mốc chốt lời')).getByRole('button', { name: 'Lưu mốc' })).toBeInTheDocument()
    expect((await section('Mốc bám đỉnh')).getByLabelText('Rơi (%)')).toBeInTheDocument()
  })

  it('gõ giá thì hiện ngay phần trăm so với giá hiện tại và giá vốn; lưu gửi đúng mốc', async () => {
    renderDialog()
    const takeProfit = await section('Mốc chốt lời')
    fireEvent.change(takeProfit.getByLabelText('Giá chốt lời (đ)'), { target: { value: '24.75' } })
    expect(screen.getByTestId('alert-take_profit-compare').textContent).toBe('24.750 đ: +25,0% so với giá hiện tại 19.800 đ · +30,3% so với giá vốn 19.000 đ')
    fireEvent.click(takeProfit.getByRole('button', { name: 'Lưu mốc' }))
    await waitFor(() => expect(createAlert).toHaveBeenCalledWith({ symbol: 'HPG', kind: 'take_profit', price_vnd: 24750 }))
  })

  it('bám đỉnh: gửi giá bắt đầu bám và phần trăm rơi; hiện mức sẽ báo nếu đỉnh đúng bằng mức đó', async () => {
    renderDialog()
    const trailing = await section('Mốc bám đỉnh')
    fireEvent.change(trailing.getByLabelText('Giá bắt đầu bám (đ)'), { target: { value: '22.2' } })
    fireEvent.change(trailing.getByLabelText('Rơi (%)'), { target: { value: '8' } })
    expect(screen.getByTestId('alert-trailing-compare').textContent).toContain('Nếu đỉnh đúng bằng mức này thì báo khi giá về 20.424 đ.')
    fireEvent.click(trailing.getByRole('button', { name: 'Lưu mốc' }))
    await waitFor(() => expect(createAlert).toHaveBeenCalledWith({ symbol: 'HPG', kind: 'trailing', start_price_vnd: 22200, trail_pct: 8 }))
  })

  it('nhập sai thì báo lỗi, không gọi máy chủ', async () => {
    renderDialog()
    const trailing = await section('Mốc bám đỉnh')
    fireEvent.change(trailing.getByLabelText('Giá bắt đầu bám (đ)'), { target: { value: '22.2' } })
    fireEvent.change(trailing.getByLabelText('Rơi (%)'), { target: { value: '60' } })
    fireEvent.click(trailing.getByRole('button', { name: 'Lưu mốc' }))
    expect(trailing.getByRole('alert').textContent).toBe('Phần trăm rơi từ đỉnh phải từ 1 đến 50.')
    expect(createAlert).not.toHaveBeenCalled()
  })

  it('mốc nằm sai phía so với giá hiện tại thì nói trước là sẽ báo ngay', async () => {
    renderDialog()
    const stopLoss = await section('Mốc dừng lỗ')
    fireEvent.change(stopLoss.getByLabelText('Giá dừng lỗ (đ)'), { target: { value: '20.5' } })
    expect(stopLoss.getByText(/sẽ báo ngay/)).toBeInTheDocument()
  })

  it('máy chủ từ chối thì hiện câu lỗi của máy chủ', async () => {
    vi.mocked(createAlert).mockRejectedValue(new ApiError(400, 'Mã HPG không thuộc rổ nên không có giá để canh.', 'VALIDATION_ERROR'))
    renderDialog()
    const takeProfit = await section('Mốc chốt lời')
    fireEvent.change(takeProfit.getByLabelText('Giá chốt lời (đ)'), { target: { value: '24750' } })
    fireEvent.click(takeProfit.getByRole('button', { name: 'Lưu mốc' }))
    expect((await takeProfit.findByRole('alert')).textContent).toBe('Mã HPG không thuộc rổ nên không có giá để canh.')
  })

  it('hủy mốc đang có', async () => {
    renderDialog()
    const stopLoss = await section('Mốc dừng lỗ')
    fireEvent.click(stopLoss.getByRole('button', { name: 'Hủy mốc' }))
    await waitFor(() => expect(deleteAlert).toHaveBeenCalledWith(7))
  })

  it('máy chủ cũ chưa có đường mốc canh giá: hộp vẫn mở được, coi như chưa có mốc nào', async () => {
    vi.mocked(listAlerts).mockRejectedValue(new ApiError(404, 'Không tìm thấy.', 'NOT_FOUND'))
    renderDialog()
    const stopLoss = await section('Mốc dừng lỗ')
    expect(stopLoss.getByRole('button', { name: 'Lưu mốc' })).toBeInTheDocument()
    expect(stopLoss.queryByRole('button', { name: 'Hủy mốc' })).toBeNull()
  })
})
