import { http, HttpResponse } from 'msw'
import type { Agent } from '@/modules/agent/types/agent'

// API giả cho màn Agent (`npm run dev:mock`).
const API = '/api/v1'
const ok = <T>(data: T, status = 200) => HttpResponse.json({ success: true, message: '', data }, { status })

let agents: Agent[] = [
  {
    id: 1, name: 'Bản tin sáng', instructions: 'Mỗi sáng tóm tắt thư mới, lịch và việc hôm nay; việc trễ hạn ghi rõ.', executor: 'tro_ly',
    executor_text: 'Trợ lý (công cụ app)', schedule_kind: 'daily', at_time: '07:00', weekdays: [], every_hours: null,
    schedule_text: 'Hằng ngày lúc 07:00', status: 'active', conversation_id: 1, next_run_at: '2026-12-22T00:00:00Z',
    last_run_at: '2026-12-21T00:00:00Z', last_status: 'done', last_summary: 'Hôm nay có **2 cuộc họp**, 5 thư mới, 1 việc trễ hạn.', run_count: 4,
  },
  {
    id: 2, name: 'Trực server', instructions: 'Kiểm tra docker ps, dung lượng đĩa, log lỗi 6 giờ qua; có lỗi thì báo kèm cách sửa.', executor: 'vps',
    executor_text: 'Claude trên VPS (toàn quyền)', schedule_kind: 'interval', at_time: null, weekdays: [], every_hours: 6,
    schedule_text: 'Mỗi 6 giờ', status: 'paused', conversation_id: null, next_run_at: null,
    last_run_at: null, last_status: null, last_summary: null, run_count: 0,
  },
]

export const agentHandlers = [
  http.get(`${API}/agents`, () => ok(agents)),
  http.patch(`${API}/agents/:id`, async ({ params, request }) => {
    const body = (await request.json()) as { status: Agent['status'] }
    agents = agents.map((a) => (a.id === Number(params.id) ? { ...a, status: body.status } : a))
    return ok(agents.find((a) => a.id === Number(params.id)))
  }),
  http.post(`${API}/agents/:id/run`, ({ params }) => {
    agents = agents.map((a) => (a.id === Number(params.id) ? { ...a, last_status: 'running', last_summary: null } : a))
    return ok(agents.find((a) => a.id === Number(params.id)))
  }),
  http.delete(`${API}/agents/:id`, ({ params }) => {
    agents = agents.filter((a) => a.id !== Number(params.id))
    return ok({ id: Number(params.id) })
  }),
]
