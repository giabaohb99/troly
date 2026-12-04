import { useEffect, useRef, useState } from 'react'
import { ColorType, createChart, CrosshairMode, LineSeries, LineStyle, TickMarkType, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts'
import { openExternal } from '@/core/native/open-external'
import { subscribeTheme } from '@/core/theme'
import { tokenReader } from '@/modules/stock/utils/chart-colors'
import type { ChartLine } from '@/modules/stock/utils/overview'
import { formatChangePct } from '@/modules/stock/utils/stock-format'
import { cn } from '@/shared/utils/cn'

// Biểu đồ Biến thiên tài sản (%): mỗi bot giả lập một đường, VN-Index nét đứt. Kéo theo thư viện lightweight-charts
// nên chỉ nạp chậm từ thẻ Tổng quan. Thời gian trong `lines` đã dời sang giờ Việt Nam (thư viện coi mọi mốc là UTC).

// Màu đường theo thứ tự bot; token và lớp chú giải đi theo cặp.
const LINE_TOKENS = ['--app-1', '--app-2', '--app-3', '--app-4', '--app-5', '--app-6'] as const
const LINE_SWATCH = ['bg-app-1', 'bg-app-2', 'bg-app-3', 'bg-app-4', 'bg-app-5', 'bg-app-6'] as const

function readPalette() {
  const token = tokenReader()
  return { background: token('--card'), text: token('--muted-foreground'), grid: token('--border'), benchmark: token('--muted-foreground'), lines: LINE_TOKENS.map((name) => token(name)) }
}

const two = (value: number) => String(value).padStart(2, '0')
// Mốc thời gian (giây, đã dời sang giờ Việt Nam) thành chữ: đọc bằng các hàm UTC.
function formatTick(time: Time, type: TickMarkType | null): string {
  if (typeof time !== 'number') return ''
  const date = new Date(time * 1000)
  const day = `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}`
  const clock = `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`
  if (type === TickMarkType.Year) return String(date.getUTCFullYear())
  if (type === TickMarkType.Month) return `T${date.getUTCMonth() + 1}`
  if (type === TickMarkType.DayOfMonth) return day
  if (type === null) return `${clock} ${day}`
  return clock
}

export function EquityChart({ lines }: { lines: ChartLine[] }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef(new Map<string, ISeriesApi<'Line'>>())
  const fittedRef = useRef('')
  const [palette, setPalette] = useState(readPalette)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => subscribeTheme(() => setPalette(readPalette())), [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const series = seriesRef.current
    const chart = createChart(host, {
      autoSize: true,
      layout: { attributionLogo: false, fontSize: 11, fontFamily: getComputedStyle(document.body).fontFamily },
      rightPriceScale: { borderVisible: false },
      // lockVisibleTimeRangeOnResize: xoay máy hay đổi cỡ cửa sổ thì vẫn thấy đúng khoảng thời gian đang xem.
      timeScale: { borderVisible: false, rightOffset: 1, timeVisible: true, secondsVisible: false, lockVisibleTimeRangeOnResize: true, tickMarkFormatter: (time: Time, type: TickMarkType) => formatTick(time, type) },
      crosshair: { mode: CrosshairMode.Magnet },
      localization: { locale: 'vi-VN', timeFormatter: (time: Time) => formatTick(time, null) },
      // Vuốt dọc để cuộn trang, vuốt ngang để xem lùi biểu đồ.
      handleScroll: { vertTouchDrag: false },
    })
    chartRef.current = chart
    return () => {
      chart.remove()
      chartRef.current = null
      series.clear()
      fittedRef.current = ''
    }
  }, [])

  // Đường của từng bot và VN-Index; màu theo giao diện sáng, tối; đường bị tắt ở chú giải thì ẩn.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: palette.background }, textColor: palette.text },
      grid: { vertLines: { color: palette.grid }, horzLines: { color: palette.grid } },
    })
    const series = seriesRef.current
    const drawn = lines.filter((line) => line.points.length >= 2)
    for (const [id, item] of series) {
      if (!drawn.some((line) => line.id === id)) {
        chart.removeSeries(item)
        series.delete(id)
      }
    }
    for (const line of drawn) {
      const item =
        series.get(line.id) ??
        chart.addSeries(LineSeries, {
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: { type: 'custom', minMove: 0.01, formatter: (value: number) => formatChangePct(value) },
        })
      series.set(line.id, item)
      const index = lines.findIndex((entry) => entry.id === line.id)
      item.applyOptions(
        line.benchmark
          ? { color: palette.benchmark, lineStyle: LineStyle.Dashed, lineWidth: 1, visible: !hidden.has(line.id) }
          : { color: palette.lines[index % palette.lines.length], visible: !hidden.has(line.id) },
      )
      item.setData(line.points.map((point) => ({ time: point.time as UTCTimestamp, value: point.value })))
    }
    // Chỉ căn lại khung nhìn khi bộ đường đổi, để lần làm mới 30 giây không kéo biểu đồ về đầu.
    const key = drawn.map((line) => line.id).join(',')
    if (key !== fittedRef.current) {
      fittedRef.current = key
      chart.timeScale().fitContent()
    }
  }, [lines, palette, hidden])

  const toggle = (id: string) =>
    setHidden((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-x-2 gap-y-1.5" aria-label="Chú giải, bấm để ẩn hoặc hiện một đường">
        {lines.map((line, index) => {
          const drawable = line.points.length >= 2
          const off = hidden.has(line.id)
          const swatch = line.benchmark ? 'border-t border-dashed border-muted-foreground' : cn('h-0.5 rounded', LINE_SWATCH[index % LINE_SWATCH.length])
          const content = (
            <>
              <span className={cn('w-3.5 shrink-0', swatch)} />
              <span>{line.name}</span>
              <span className="font-semibold tabular-nums">{drawable || line.pct !== null ? formatChangePct(line.pct) : ''}</span>
              {!drawable && <span className="text-muted-foreground">(chưa đủ dữ liệu)</span>}
            </>
          )
          return (
            <li key={line.id}>
              {drawable ? (
                <button
                  type="button"
                  aria-pressed={!off}
                  title={off ? `Hiện đường ${line.name}` : `Ẩn đường ${line.name}`}
                  onClick={() => toggle(line.id)}
                  className={cn('flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs', off && 'opacity-45')}
                >
                  {content}
                </button>
              ) : (
                <span className="flex min-h-8 items-center gap-1.5 rounded-full border border-dashed px-2.5 text-xs">{content}</span>
              )}
            </li>
          )
        })}
      </ul>
      <div ref={hostRef} className="h-64 w-full lg:h-80" role="img" aria-label="Biểu đồ biến thiên tài sản của các bot giả lập theo phần trăm so với vốn ban đầu" />
      <p className="text-[11px] text-muted-foreground">
        Phần trăm so với vốn ban đầu của từng bot (tiền giả lập). Biểu đồ vẽ bằng{' '}
        <button type="button" className="underline underline-offset-2" onClick={() => void openExternal('https://www.tradingview.com/')}>
          TradingView Lightweight Charts
        </button>
        .
      </p>
    </div>
  )
}
