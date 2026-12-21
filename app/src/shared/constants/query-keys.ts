// Mọi query key của TanStack Query đặt ở đây (luật như app gym).
export const queryKeys = {
  auth: {
    me: ['auth', 'me'] as const,
  },
  accounts: {
    list: ['accounts', 'list'] as const,
  },
  chat: {
    today: ['chat', 'today'] as const,
    status: ['chat', 'status'] as const,
    conversations: ['chat', 'conversations'] as const,
    conversation: (id: number) => ['chat', 'conversation', id] as const,
    // QĐ-51: một phiên mở trên màn chat; danh sách phiên theo chữ tìm.
    session: (id: number) => ['chat', 'session', id] as const,
    sessionsAll: ['chat', 'sessions'] as const,
    sessions: (q: string) => ['chat', 'sessions', q] as const,
  },
  expense: {
    all: ['expense'] as const,
    list: (filters: Record<string, unknown>) => ['expense', 'list', filters] as const,
    summary: (period: string) => ['expense', 'summary', period] as const,
    categories: ['expense', 'categories'] as const,
  },
  search: {
    results: (q: string, types: string) => ['search', q, types] as const,
  },
  // Agent con (QĐ-76).
  agent: {
    list: ['agent', 'list'] as const,
  },
  // Kế hoạch (QĐ-75).
  plan: {
    all: ['plan'] as const,
    list: ['plan', 'list'] as const,
    detail: (id: number) => ['plan', 'detail', id] as const,
  },
  memory: {
    profile: ['memory', 'profile'] as const,
  },
  device: {
    release: ['device', 'release'] as const,
    list: ['device', 'list'] as const,
    permissions: ['device', 'permissions'] as const,
    notifyStatus: ['device', 'notify-status'] as const,
    listenedApps: ['device', 'listened-apps'] as const,
    alarms: ['device', 'alarms'] as const,
    notifyPrefs: ['device', 'notify-prefs'] as const,
  },
  calendar: {
    all: ['calendar'] as const,
    events: (range: { from: string; to: string }) => ['calendar', 'events', range] as const,
    event: (id: number, occurrence: string | null) => ['calendar', 'event', id, occurrence] as const,
    tasks: (status: string) => ['calendar', 'tasks', status] as const,
    task: (id: number) => ['calendar', 'task', id] as const,
  },
  trip: {
    all: ['trip'] as const,
    list: (scope: string) => ['trip', 'list', scope] as const,
    detail: (id: number) => ['trip', 'detail', id] as const,
    mapLinks: (id: number, day: number, max: number) => ['trip', 'map-links', id, day, max] as const,
  },
  // Kho sách (QĐ-65).
  book: {
    all: ['book'] as const,
    list: (q: string, genre: string) => ['book', 'list', q, genre] as const,
    detail: (id: number) => ['book', 'detail', id] as const,
    annotations: (id: number) => ['book', 'annotations', id] as const,
  },
  report: {
    dashboard: (date: string) => ['report', 'dashboard', date] as const,
    aiCost: (month: string) => ['report', 'ai-cost', month] as const,
  },
  setting: {
    values: ['setting', 'values'] as const,
    inboxRules: ['setting', 'inbox-rules'] as const,
    profileRevisions: ['setting', 'profile-revisions'] as const,
  },
  google: {
    status: ['google', 'status'] as const,
    outbox: ['google', 'outbox'] as const,
    accounts: ['google', 'accounts'] as const,
  },
  // Chứng khoán: số liệu bot giả lập, tín hiệu, sổ danh mục thật.
  stock: {
    all: ['stock'] as const,
    overview: ['stock', 'overview'] as const,
    symbol: (symbol: string) => ['stock', 'symbol', symbol] as const,
    signals: (status: string) => ['stock', 'signals', status] as const,
    portfolio: ['stock', 'portfolio'] as const,
    trades: ['stock', 'trades'] as const,
    cash: ['stock', 'cash'] as const,
    alerts: (status: string, symbol: string) => ['stock', 'alerts', status, symbol] as const,
    // Màn Tiền ảo: bot tiền ảo giả lập, tải lại mỗi 5 giây.
    crypto: ['stock', 'crypto'] as const,
  },
  inbox: {
    all: ['inbox'] as const,
    conversations: (filters: Record<string, unknown>) => ['inbox', 'conversations', filters] as const,
    messages: (key: string) => ['inbox', 'messages', key] as const,
  },
}
