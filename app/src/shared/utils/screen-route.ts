// Giá trị `screen` của hành động open_screen ra đường dẫn trong app (12-api.md mục 3.9, 31 mục 3.2).
export function screenToRoute(screen: string, params: Record<string, string | number> | null): string {
  const p = params ?? {}
  switch (screen) {
    case 'chat':
      return p.conversation_id ? `/?phien=${p.conversation_id}` : '/'
    case 'search':
      return p.q ? `/tim?q=${encodeURIComponent(String(p.q))}` : '/tim'
    // Hai màn agent kiến trúc thêm vào 12 mục 3.9: ghi chú và tệp mở từ màn Tìm.
    case 'note_detail':
      return p.note_id ? `/tim?ghi-chu=${p.note_id}` : '/tim'
    case 'file_detail':
      return p.file_id ? `/tim?tep=${p.file_id}` : '/tim'
    case 'expense_list':
      return '/chi-tieu'
    case 'expense_detail':
      return p.expense_id ? `/chi-tieu?sua=${p.expense_id}` : '/chi-tieu'
    case 'inbox':
    case 'inbox_conversation':
      return '/hop-tin'
    case 'calendar_day':
      return p.date ? `/lich?ngay=${p.date}` : '/lich'
    case 'event_detail':
      if (!p.event_id) return '/lich'
      return p.occurrence_start ? `/lich/su-kien/${p.event_id}?lan=${encodeURIComponent(String(p.occurrence_start))}` : `/lich/su-kien/${p.event_id}`
    // Agent con (QĐ-76).
    case 'agent_list':
      return '/agent'
    // Kế hoạch (QĐ-75).
    case 'plan_list':
      return '/ke-hoach'
    case 'plan_detail':
      return p.plan_id ? `/ke-hoach/${p.plan_id}` : '/ke-hoach'
    case 'task_list':
      return '/lich?tab=viec'
    case 'task_detail':
      return p.task_id ? `/lich/viec/${p.task_id}` : '/lich?tab=viec'
    case 'settings_google':
      return '/cai-dat/google'
    // Tài khoản người nhà (QĐ-62): thẻ Xem mật khẩu tạm của công cụ tao_tai_khoan.
    case 'settings_accounts':
      return p.account_id ? `/cai-dat/tai-khoan?id=${p.account_id}` : '/cai-dat/tai-khoan'
    case 'settings_listened_apps':
    case 'settings_device_check':
      return '/thiet-lap'
    case 'trip_list':
      return '/lich-trinh'
    case 'trip_detail':
      if (!p.trip_id) return '/lich-trinh'
      return p.day_no ? `/lich-trinh/${p.trip_id}?ngay=${p.day_no}` : `/lich-trinh/${p.trip_id}`
    // Kết nối (QĐ-56): bot mở khi cần nối hệ thống ngoài; settings_dego là tên cũ.
    case 'settings_connectors':
    case 'settings_dego':
      return '/cai-dat/ket-noi'
    // Zalo (QĐ-52): bot nhắc quét mã khi chưa đăng nhập.
    case 'settings_zalo':
      return '/cai-dat/zalo'
    case 'settings_ai_cost':
      return '/cai-dat/chi-phi'
    case 'report':
      return '/bao-cao'
    // Kho sách (QĐ-65): nút Mở kho sách, Mở sách (kèm trang) của công cụ list_books, read_book.
    case 'books':
      return '/sach'
    case 'book_reader':
      if (!p.book_id) return '/sach'
      return p.page ? `/sach/${p.book_id}?trang=${p.page}` : `/sach/${p.book_id}`
    // Chứng khoán: nút Mở màn Chứng khoán, Xem mã (params.symbol là mã cổ phiếu, ví dụ "FPT").
    case 'stock':
      return '/chung-khoan'
    case 'stock_symbol': {
      const symbol = String(p.symbol ?? '').trim().toUpperCase()
      return /^[A-Z0-9]{1,10}$/.test(symbol) ? `/chung-khoan/${symbol}` : '/chung-khoan'
    }
    // Tiền ảo: màn xem các bot tiền ảo giả lập chạy trực tiếp.
    case 'crypto':
      return '/tien-ao'
    default:
      return screen.startsWith('settings_') ? '/cai-dat' : '/'
  }
}
