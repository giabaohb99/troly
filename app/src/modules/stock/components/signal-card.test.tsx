import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/core/api/api-error'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { followSignal, skipSignal } from '@/modules/stock/api/stock-api'
import { SignalCard } from '@/modules/stock/components/signal-card'
import { SIM_NOTE } from '@/modules/stock/components/stock-ui'
import type { Signal } from '@/modules/stock/types/stock'
import { guardLines, signalLevelLines } from '@/modules/stock/utils/levels'

vi.mock('@/modules/stock/api/stock-api', () => ({
  followSignal: vi.fn(),
  skipSignal: vi.fn(),
  createTrade: vi.fn(),
}))

const signal: Signal = {
  id: 7,
  bot_id: 'theo-da',
  bot_name: 'Theo đà',
  symbol: 'FPT',
  side: 'buy',
  shares: 100,
  price_vnd: 46800,
  amount_vnd: 4687020,
  reason: 'điểm 0.73. lô chẵn, 40% tài sản',
  traded_at: '2026-12-04T07:03:12Z',
  status: 'new',
  decided_at: null,
  trade_id: null,
  guard: { stop_loss_pct: -7, trail_after_pct: 8, trailing_pct: 7, take_profit_pct: 15, max_hold_days: 30 },
  levels: { stop_price_vnd: 43524, trail_start_price_vnd: 50544, take_profit_price_vnd: 53820, sellable_at: '2026-12-08T06:00:00Z' },
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${decodeURIComponent(location.search)}`}</p>
}

function renderCard(value: Signal = signal) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/chung-khoan']}>
        <Routes>
          <Route path="/chung-khoan" element={<SignalCard signal={value} />} />
          <Route path="/" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('thẻ tín hiệu', () => {
  beforeEach(() => {
    vi.mocked(followSignal).mockReset().mockResolvedValue({ signal: { ...signal, status: 'followed' }, trade: { id: 1, symbol: 'FPT', side: 'buy', shares: 100, price_vnd: 46800, fee_vnd: 7020, traded_at: '', signal_id: 7, note: null } })
    vi.mocked(skipSignal).mockReset().mockResolvedValue({ ...signal, status: 'skipped' })
  })

  it('thuật lại lệnh của bot: bot nào, mua hay bán, mã, số cổ phiếu, giá, lý do, các mốc bán', () => {
    renderCard()
    expect(screen.getByText('MUA')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'FPT' })).toHaveAttribute('href', '/chung-khoan/FPT')
    expect(screen.getByText('Theo đà')).toBeInTheDocument()
    expect(screen.getByText('100')).toBeInTheDocument()
    expect(screen.getByText('46.800 đ')).toBeInTheDocument()
    expect(screen.getByText('4.687.020 đ')).toBeInTheDocument()
    expect(screen.getByText('điểm 0.73. lô chẵn, 40% tài sản')).toBeInTheDocument()
    expect(screen.getByText('43.524 đ (-7%)')).toBeInTheDocument()
    expect(screen.getByText('50.544 đ (+8%), rơi 7% từ đỉnh thì bán')).toBeInTheDocument()
    expect(screen.getByText('53.820 đ (+15%)')).toBeInTheDocument()
    expect(screen.getByText('13:00 08/12')).toBeInTheDocument()
    expect(screen.getByText(SIM_NOTE)).toBeInTheDocument()
  })

  it('không có chữ mang tính lời khuyên', () => {
    const { container } = renderCard()
    expect(container.textContent).not.toMatch(/nên mua|nên bán|khuyến nghị/i)
  })

  it('Đã làm theo: mở hộp điền sẵn số cổ phiếu và giá của tín hiệu, ghi vào sổ qua follow', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    const shares = screen.getByLabelText('Số cổ phiếu') as HTMLInputElement
    const price = screen.getByLabelText('Giá khớp (đ)') as HTMLInputElement
    expect(shares.value).toBe('100')
    expect(price.value).toBe('46.800')
    expect(screen.getByTestId('trade-preview').textContent).toBe('100 cổ phiếu x 46.800 đ = 4.680.000 đ. Phí ước tính 7.020 đ.')

    // Khớp thật ít hơn và giá khác: sửa rồi ghi.
    fireEvent.change(shares, { target: { value: '50' } })
    fireEvent.change(price, { target: { value: '46.900' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(followSignal).toHaveBeenCalledTimes(1))
    const [id, input] = vi.mocked(followSignal).mock.calls[0]
    expect(id).toBe(7)
    expect(input).toMatchObject({ shares: 50, price_vnd: 46900 })
    expect(input).not.toHaveProperty('fee_vnd')
    expect(input).not.toHaveProperty('symbol')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Đã làm theo: gõ giá theo nghìn đồng (46.9) thì ghi 46.900 đ', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    expect(screen.getByText('Giá gõ theo nghìn đồng (46.8) hoặc đủ số (46800) đều được.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Giá khớp (đ)'), { target: { value: '46.9' } })
    expect(screen.getByTestId('trade-preview').textContent).toBe('100 cổ phiếu x 46.900 đ = 4.690.000 đ. Phí ước tính 7.035 đ.')
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(followSignal).toHaveBeenCalledTimes(1))
    expect(vi.mocked(followSignal).mock.calls[0][1]).toMatchObject({ shares: 100, price_vnd: 46900 })
  })

  it('Đã làm theo: máy chủ từ chối (bán quá số đang giữ) thì hiện câu lỗi của máy chủ, hộp giữ dữ liệu đã nhập', async () => {
    vi.mocked(followSignal).mockRejectedValue(new ApiError(400, 'Không bán được 100 cổ phiếu FPT: sổ chỉ đang giữ 0.', 'VALIDATION_ERROR'))
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Không bán được 100 cổ phiếu FPT: sổ chỉ đang giữ 0.')
    expect((screen.getByLabelText('Số cổ phiếu') as HTMLInputElement).value).toBe('100')
  })

  it('Đã làm theo: tín hiệu đã được quyết (409) thì đóng hộp, không vỡ màn', async () => {
    vi.mocked(followSignal).mockRejectedValue(new ApiError(409, 'Tín hiệu này đã được quyết rồi, không quyết lại được.', 'CONFLICT'))
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('link', { name: 'FPT' })).toBeInTheDocument()
  })

  it('Bỏ qua: tín hiệu đã được quyết (409) thì thẻ vẫn còn nguyên', async () => {
    vi.mocked(skipSignal).mockRejectedValue(new ApiError(409, 'Tín hiệu này đã được quyết rồi, không quyết lại được.', 'CONFLICT'))
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua' }))
    await waitFor(() => expect(skipSignal).toHaveBeenCalledWith(7))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bỏ qua' })).not.toBeDisabled())
    expect(screen.getByRole('link', { name: 'FPT' })).toBeInTheDocument()
  })

  it('lệnh bán: hiện lãi lỗ của bot có dấu và màu; lệnh mua thì không', () => {
    const sell: Signal = { ...signal, side: 'sell', levels: null, pnl_vnd: 120000 }
    const { unmount } = renderCard(sell)
    expect(screen.getByText('BÁN')).toBeInTheDocument()
    expect(screen.getByText('Bot lãi')).toBeInTheDocument()
    expect(screen.getByText('+120.000 đ')).toHaveClass('text-stock-up')
    unmount()

    const loss = renderCard({ ...sell, pnl_vnd: -85000 })
    expect(screen.getByText('Bot lỗ')).toBeInTheDocument()
    expect(screen.getByText('-85.000 đ')).toHaveClass('text-stock-down')
    loss.unmount()

    const unknown = renderCard({ ...sell, pnl_vnd: null })
    expect(screen.queryByText(/Bot lãi|Bot lỗ/)).toBeNull()
    unknown.unmount()

    renderCard({ ...signal, pnl_vnd: 120000 })
    expect(screen.queryByText(/Bot lãi|Bot lỗ/)).toBeNull()
  })

  it('Đã làm theo tín hiệu mua: mặc định đặt mốc canh giá theo mốc bán của bot, ba mốc tính trên giá người dùng nhập', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    const toggle = screen.getByRole('checkbox', { name: 'Đặt mốc canh giá theo mốc bán của bot' })
    expect(toggle).toBeChecked()
    expect(screen.getByText(/Trợ lý chỉ báo khi giá chạm mốc, không tự bán\./)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Giá khớp (đ)'), { target: { value: '46.9' } })
    const levels = screen.getByTestId('trade-alert-levels').textContent
    expect(levels).toContain('Dừng lỗ43.617 đ (-7%)')
    expect(levels).toContain('Chốt lời53.935 đ (+15%)')
    expect(levels).toContain('Bám đỉnhtừ 50.652 đ (+8%), rơi 7% từ đỉnh thì báo')
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(followSignal).toHaveBeenCalledTimes(1))
    expect(vi.mocked(followSignal).mock.calls[0][1]).toMatchObject({ price_vnd: 46900, create_alerts: true })
  })

  it('Đã làm theo: tắt ô đặt mốc thì gửi create_alerts false và ẩn ba mốc', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đặt mốc canh giá theo mốc bán của bot' }))
    expect(screen.queryByTestId('trade-alert-levels')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(followSignal).toHaveBeenCalledTimes(1))
    expect(vi.mocked(followSignal).mock.calls[0][1]).toMatchObject({ create_alerts: false })
  })

  it('Đã làm theo tín hiệu bán: không có ô đặt mốc, không gửi create_alerts', async () => {
    renderCard({ ...signal, side: 'sell', levels: null })
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    await waitFor(() => expect(followSignal).toHaveBeenCalledTimes(1))
    expect(vi.mocked(followSignal).mock.calls[0][1]).not.toHaveProperty('create_alerts')
  })

  it('Đã làm theo: nhập sai thì báo lỗi, không gọi máy chủ', () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Đã làm theo' }))
    fireEvent.change(screen.getByLabelText('Số cổ phiếu'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }))
    expect(screen.getByRole('alert').textContent).toBe('Số cổ phiếu phải là số nguyên lớn hơn 0.')
    expect(followSignal).not.toHaveBeenCalled()
  })

  it('Bỏ qua gọi skip', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua' }))
    await waitFor(() => expect(skipSignal).toHaveBeenCalledWith(7))
  })

  it('Hỏi thêm mở màn chat với câu hỏi điền sẵn về mã', () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi thêm' }))
    expect(screen.getByTestId('where').textContent).toBe('/?hoi=Bot giả lập Theo đà vừa mua FPT giá 46.800 đ. Phân tích mã FPT: cơ bản, kỹ thuật, tin tức và rủi ro.')
  })

  it('tín hiệu đã quyết thì không còn nút Đã làm theo, Bỏ qua', () => {
    renderCard({ ...signal, status: 'followed', decided_at: '2026-12-04T07:10:00Z' })
    expect(screen.queryByRole('button', { name: 'Đã làm theo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull()
    expect(screen.getByText('Đã làm theo lúc 14:10 04/12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hỏi thêm' })).toBeInTheDocument()
  })

  it('lệnh cũ thiếu giá: chỉ hiện mốc theo phần trăm', () => {
    expect(signalLevelLines({ ...signal, price_vnd: null, levels: null })).toEqual([
      { label: 'Cắt lỗ', value: '-7% so với giá mua' },
      { label: 'Bắt đầu bám đỉnh', value: '+8% so với giá mua, rơi 7% từ đỉnh thì bán' },
      { label: 'Chốt nửa', value: '+15% so với giá mua' },
      { label: 'Giữ tối đa', value: '30 ngày' },
    ])
  })

  it('các mốc bán của bot thành dòng chữ', () => {
    expect(guardLines(signal.guard!)).toEqual(['Cắt lỗ -7%', 'Lãi từng đạt +8% thì bám đỉnh, rơi 7% từ đỉnh là bán', 'Lãi +15% thì chốt nửa', 'Giữ tối đa 30 ngày'])
  })
})
