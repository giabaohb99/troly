import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { reportUiError } from '@/core/report-error'
import { Button } from '@/shared/ui/button'

// Biểu đồ nạp chậm hoặc vẽ lỗi (tệp bản cũ, WebView cũ) thì chỉ ô biểu đồ báo lỗi, các số liệu khác của trang mã vẫn xem được.
export class ChartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportUiError(Object.assign(error, { stack: `${error.stack ?? ''}\n${info.componentStack ?? ''}` }), 'render')
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="alert">
        <p className="text-sm text-muted-foreground">Chưa tải được biểu đồ. Các số liệu khác vẫn xem được.</p>
        <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
          <RefreshCw className="size-4" />
          Tải lại
        </Button>
      </div>
    )
  }
}
