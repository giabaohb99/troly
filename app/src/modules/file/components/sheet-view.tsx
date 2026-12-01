import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/shared/utils/cn'

// Xem tệp Excel (.xlsx) ngay trong app (QĐ-69) bằng read-excel-file, chạy trong trình duyệt. Mỗi sheet một thẻ.
// Chỉ hiện giá trị (không màu, không công thức); bảng quá dài thì cắt và báo.
const MAX_ROWS = 2000

type Cell = string | number | boolean | Date | null
interface Sheet {
  name: string
  rows: Cell[][]
}

function cellText(value: Cell): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toLocaleDateString('vi-VN')
  if (typeof value === 'number') return value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  return String(value)
}

export function SheetView({ data }: { data: ArrayBuffer }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null)
  const [error, setError] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    let alive = true
    import('read-excel-file/browser')
      .then(({ default: readExcelFile }) => readExcelFile(new Blob([data])))
      .then((result) => {
        if (!alive) return
        setSheets(result.map((s) => ({ name: String(s.sheet), rows: s.data as Cell[][] })))
      })
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [data])

  if (error) return <p className="text-sm text-destructive">Không đọc được tệp Excel này, bấm tải về để mở bằng Excel.</p>
  if (!sheets) {
    return (
      <div className="flex justify-center py-10 text-muted-foreground">
        <Loader2 className="size-6 animate-spin" />
      </div>
    )
  }
  const sheet = sheets[Math.min(active, sheets.length - 1)]
  const rows = sheet?.rows ?? []
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0)

  return (
    <div className="flex flex-col gap-3">
      {sheets.length > 1 && (
        <div className="flex gap-1 overflow-x-auto">
          {sheets.map((s, i) => (
            <button
              key={s.name + i}
              type="button"
              onClick={() => setActive(i)}
              className={cn('shrink-0 rounded-lg px-3 py-1.5 text-sm', i === active ? 'bg-primary text-primary-foreground' : 'bg-secondary')}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sheet trống.</p>
      ) : (
        <div className="overflow-auto rounded-2xl border bg-card">
          <table className="min-w-full border-collapse text-sm">
            <tbody>
              {rows.slice(0, MAX_ROWS).map((row, r) => (
                <tr key={r} className={cn(r === 0 && 'bg-secondary font-semibold')}>
                  {Array.from({ length: width }, (_, c) => (
                    <td key={c} className={cn('border px-2 py-1 align-top whitespace-pre-wrap', typeof row[c] === 'number' && 'text-right tabular-nums')}>
                      {cellText(row[c] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > MAX_ROWS && <p className="text-xs text-muted-foreground">Chỉ hiện {MAX_ROWS} dòng đầu trên {rows.length} dòng; tải về để xem hết.</p>}
    </div>
  )
}
