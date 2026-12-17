import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Receipts } from '@/modules/stock/components/receipts'
import type { Bot } from '@/modules/stock/types/stock'

const buy = { id: 4, ts: 1797379200, symbol: 'TCH', side: 'buy', shares: 200, price: 12050, gross: 2410000, fee: 3615, tax: 0, costs: 3615, amount: 2413615 } as const

it('shows the actual fill, gross, fee and cash debit', () => {
  render(<Receipts bots={[{ name: 'Bot', receipts: [buy] } as Bot]} />)
  expect(screen.getByText('200 cổ × 12.050 đ = 2.410.000 đ')).toBeTruthy()
  expect(screen.getByText(/Phí 3.615 đ/)).toBeTruthy()
  expect(screen.getByText('Tổng chi 2.413.615 đ')).toBeTruthy()
})

it('keeps combined costs for historical sales and expands recent orders', () => {
  const sale = { ...buy, side: 'sell', fee: null, tax: null, costs: 6025, amount: 2403975, id: 1 }
  render(<Receipts bots={[{ name: 'Bot', receipts: [sale, buy, { ...buy, id: 2 }, { ...buy, id: 3 }] } as Bot]} />)
  expect(screen.queryByText('Bán TCH')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Xem cả 4 lệnh' }))
  expect(screen.getByText(/Phí và thuế 6.025 đ/)).toBeTruthy()
  expect(screen.getByText('Thực nhận 2.403.975 đ')).toBeTruthy()
})

it('shows separate fees and tax for new paper sales', () => {
  const sale = { ...buy, side: 'sell', tax: 2410, costs: 6025, amount: 2403975 }
  render(<Receipts bots={[{ name: 'Bot', receipts: [sale] } as Bot]} />)
  expect(screen.getByText(/Phí 3.615 đ · Thuế 2.410 đ/)).toBeTruthy()
  expect(screen.getByText('Thực nhận 2.403.975 đ')).toBeTruthy()
})
