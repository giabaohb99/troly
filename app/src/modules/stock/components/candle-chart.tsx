import { useEffect, useMemo, useRef, useState } from 'react'
import { CandlestickSeries, ColorType, createChart, CrosshairMode, HistogramSeries, LineSeries, TickMarkType, type IChartApi, type ISeriesApi, type MouseEventParams, type Time } from 'lightweight-charts'
import { openExternal } from '@/core/native/open-external'
import { subscribeTheme } from '@/core/theme'
import type { Candle } from '@/modules/stock/types/stock'
import { movingAverage, visibleRange, type ChartRangeKey } from '@/modules/stock/utils/moving-average'
import { formatPrice, formatVolume } from '@/modules/stock/utils/stock-format'

// Biểu đồ nến ngày kèm khối lượng và hai đường MA20, MA50 (tự tính từ giá đóng cửa). Tệp này kéo theo thư viện
// lightweight-charts nên chỉ nạp chậm từ trang một mã, không vào gói chính.

// Thư viện biểu đồ không đọc được màu oklch của token: vẽ một điểm ảnh lên canvas rồi đọc lại thành rgba.
let pixel: CanvasRenderingContext2D | null | undefined
function toRgba(color: string, alpha = 1): string {
  if (pixel === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    pixel = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!pixel || !color) return `rgba(128, 128, 128, ${alpha})`
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = color
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${Number(((a / 255) * alpha).toFixed(3))})`
}

// Màu lấy từ token của app nên biểu đồ theo giao diện sáng, tối.
function readPalette() {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string, alpha = 1) => toRgba(style.getPropertyValue(name).trim(), alpha)
  return {
    background: token('--card'),
    text: token('--muted-foreground'),
    grid: token('--border'),
    up: token('--stock-up'),
    down: token('--stock-down'),
    upSoft: token('--stock-up', 0.45),
    downSoft: token('--stock-down', 0.45),
    ma20: token('--info'),
    ma50: token('--app-3'),
  }
}

type Palette = ReturnType<typeof readPalette>

interface Series {
  candle: ISeriesApi<'Candlestick'>
  volume: ISeriesApi<'Histogram'>
  ma20: ISeriesApi<'Line'>
  ma50: ISeriesApi<'Line'>
}

function timeToDay(time: Time | undefined): string | null {
  if (typeof time === 'string') return time
  if (typeof time === 'number') return new Date(time * 1000).toISOString().slice(0, 10)
  if (time && typeof time === 'object') return `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`
  return null
}

export function CandleChart({ candles, range }: { candles: Candle[]; range: ChartRangeKey }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<Series | null>(null)
  const [palette, setPalette] = useState<Palette>(readPalette)
  const [hoverDay, setHoverDay] = useState<string | null>(null)

  useEffect(() => subscribeTheme(() => setPalette(readPalette())), [])

  const { ma20, ma50, indexByDay } = useMemo(() => {
    const closes = candles.map((candle) => candle.c)
    return { ma20: movingAverage(closes, 20), ma50: movingAverage(closes, 50), indexByDay: new Map(candles.map((candle, index) => [candle.day, index])) }
  }, [candles])

  // Dựng biểu đồ một lần; khung tự co theo thẻ chứa.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const chart = createChart(host, {
      autoSize: true,
      layout: { attributionLogo: false, fontSize: 11, fontFamily: getComputedStyle(document.body).fontFamily, panes: { enableResize: false } },
      rightPriceScale: { borderVisible: false },
      // Nhãn trục thời gian ngắn cho vừa màn hẹp: năm, "T12", hoặc "04/12".
      timeScale: {
        borderVisible: false,
        rightOffset: 2,
        tickMarkFormatter: (time: Time, type: TickMarkType) => {
          const [year, month, day] = (timeToDay(time) ?? '').split('-')
          return type === TickMarkType.Year ? year : type === TickMarkType.Month ? `T${Number(month)}` : `${day}/${month}`
        },
      },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: 'vi-VN', dateFormat: 'dd/MM/yyyy' },
      // Vuốt dọc để cuộn trang, vuốt ngang để xem lùi biểu đồ.
      handleScroll: { vertTouchDrag: false },
    })
    const priceFormat = { type: 'custom', minMove: 10, formatter: (price: number) => formatPrice(price) } as const
    const line = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat } as const
    const series: Series = {
      candle: chart.addSeries(CandlestickSeries, { borderVisible: false, priceFormat }),
      ma20: chart.addSeries(LineSeries, line),
      ma50: chart.addSeries(LineSeries, line),
      // Khối lượng ở ô riêng bên dưới.
      volume: chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', minMove: 1, formatter: (value: number) => formatVolume(value) } }, 1),
    }
    series.volume.priceScale().applyOptions({ scaleMargins: { top: 0.2, bottom: 0 } })
    chart.panes()[1]?.setStretchFactor(0.28)
    const onMove = (param: MouseEventParams) => setHoverDay(param.point ? timeToDay(param.time) : null)
    chart.subscribeCrosshairMove(onMove)
    chartRef.current = chart
    seriesRef.current = series
    return () => {
      chart.unsubscribeCrosshairMove(onMove)
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [])

  // Màu theo giao diện sáng, tối.
  useEffect(() => {
    const chart = chartRef.current
    const series = seriesRef.current
    if (!chart || !series) return
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: palette.background }, textColor: palette.text, panes: { separatorColor: palette.grid } },
      grid: { vertLines: { color: palette.grid }, horzLines: { color: palette.grid } },
    })
    series.candle.applyOptions({ upColor: palette.up, downColor: palette.down, wickUpColor: palette.up, wickDownColor: palette.down })
    series.ma20.applyOptions({ color: palette.ma20 })
    series.ma50.applyOptions({ color: palette.ma50 })
  }, [palette])

  // Dữ liệu: nến, khối lượng tô theo nến tăng hay giảm, hai đường trung bình.
  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    series.candle.setData(candles.map((candle) => ({ time: candle.day, open: candle.o, high: candle.h, low: candle.l, close: candle.c })))
    series.volume.setData(candles.map((candle) => ({ time: candle.day, value: candle.v, color: candle.c >= candle.o ? palette.upSoft : palette.downSoft })))
    const toLine = (values: (number | null)[]) => candles.flatMap((candle, index) => (values[index] === null ? [] : [{ time: candle.day, value: values[index] }]))
    series.ma20.setData(toLine(ma20))
    series.ma50.setData(toLine(ma50))
  }, [candles, ma20, ma50, palette])

  // Khoảng xem: 1 tháng, 3 tháng, 6 tháng, 1 năm tính theo số phiên cuối.
  useEffect(() => {
    if (!candles.length) return
    const { from, to } = visibleRange(candles.length, range)
    chartRef.current?.timeScale().setVisibleLogicalRange({ from: from - 0.5, to: to + 2 })
  }, [candles.length, range])

  const shownIndex = (hoverDay ? indexByDay.get(hoverDay) : undefined) ?? candles.length - 1
  const shown = candles[shownIndex]
  const up = shown ? shown.c >= shown.o : true

  return (
    <div className="flex flex-col gap-2">
      {shown && (
        <div className="flex flex-col gap-0.5 text-xs tabular-nums" aria-live="off">
          <p className="flex flex-wrap gap-x-2">
            <span className="text-muted-foreground">{shown.day.split('-').reverse().join('/')}</span>
            <span className={up ? 'text-stock-up' : 'text-stock-down'}>
              Mở {formatPrice(shown.o)} · Cao {formatPrice(shown.h)} · Thấp {formatPrice(shown.l)} · Đóng {formatPrice(shown.c)}
            </span>
          </p>
          <p className="flex flex-wrap gap-x-3 text-muted-foreground">
            <span>KL {formatVolume(shown.v)}</span>
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 rounded bg-info" />
              MA20 {formatPrice(ma20[shownIndex])}
            </span>
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 rounded bg-app-3" />
              MA50 {formatPrice(ma50[shownIndex])}
            </span>
          </p>
        </div>
      )}
      <div ref={hostRef} className="h-80 w-full lg:h-[26rem]" role="img" aria-label="Biểu đồ nến ngày kèm khối lượng, MA20 và MA50" />
      <p className="text-[11px] text-muted-foreground">
        Nến ngày tới phiên đã đóng gần nhất, chưa gồm hôm nay. Biểu đồ vẽ bằng{' '}
        <button type="button" className="underline underline-offset-2" onClick={() => void openExternal('https://www.tradingview.com/')}>
          TradingView Lightweight Charts
        </button>
        .
      </p>
    </div>
  )
}
