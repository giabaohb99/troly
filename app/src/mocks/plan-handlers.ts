import { http, HttpResponse } from 'msw'
import type { Milestone, PlanDetail, PlanItem, StepStatus } from '@/modules/plan/types/plan'

// API giả cho màn Kế hoạch (`npm run dev:mock`): một kế hoạch tiếng Anh B1, tiến độ tính như máy chủ.
const API = '/api/v1'
const ok = <T>(data: T, status = 200) => HttpResponse.json({ success: true, message: '', data }, { status })

const items: PlanItem[] = [
  { id: 1, milestone_id: 1, title: 'Ôn thì hiện tại, quá khứ', note: null, url: null, due_date: null, status: 'done' },
  { id: 2, milestone_id: 1, title: 'Câu điều kiện loại 1, 2', note: null, url: null, due_date: null, status: 'done' },
  { id: 3, milestone_id: 2, title: 'Đề nghe mẫu B1 Preliminary phần 1', note: null, url: 'https://www.cambridgeenglish.org/exams-and-tests/preliminary/', due_date: '2026-12-21', status: 'todo' },
  { id: 4, milestone_id: 2, title: 'Đề đọc mẫu phần 1, 2', note: null, url: null, due_date: null, status: 'todo' },
  { id: 5, milestone_id: 3, title: 'Thi thử VSTEP B1 lần 1', note: null, url: null, due_date: null, status: 'todo' },
]
const milestones = [
  { id: 1, title: 'Ngữ pháp nền', target_date: '2026-12-15' },
  { id: 2, title: 'Nghe và đọc', target_date: '2026-12-23' },
  { id: 3, title: 'Thi thử', target_date: '2027-01-20' },
]
const TODAY = '2026-12-21'
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000)

function detail(): PlanDetail {
  const ms: Milestone[] = milestones.map((m, i) => {
    const own = items.filter((it) => it.milestone_id === m.id)
    const done = own.filter((it) => it.status === 'done').length
    const progress = own.length ? done / own.length : 0
    const status: StepStatus = own.length && done === own.length ? 'done' : done ? 'doing' : 'todo'
    const left = days(m.target_date, TODAY)
    const health = status === 'done' ? 'xong' : left < 0 ? 'tre' : left <= 3 && progress < 0.7 ? 'nguy_co' : 'dung_han'
    return { ...m, plan_id: 1, note: null, status, progress, health, days_left: status === 'done' ? null : left, items: own, position: i } as Milestone
  })
  const current = ms.find((m) => m.status !== 'done') ?? null
  const next = current?.items.find((it) => it.status !== 'done') ?? null
  return {
    id: 1,
    title: 'Tiếng Anh B1',
    goal: 'Đạt B1 để đủ điều kiện đầu vào thạc sĩ ĐH Cần Thơ',
    due_date: '2027-06-30',
    status: 'active',
    progress: items.filter((it) => it.status === 'done').length / items.length,
    milestones_done: ms.filter((m) => m.status === 'done').length,
    milestones_total: ms.length,
    current_milestone: current && { id: current.id, title: current.title, target_date: current.target_date, health: current.health, days_left: current.days_left, progress: current.progress },
    next_item: next && { id: next.id, title: next.title, due_date: next.due_date, url: next.url },
    late_milestones: ms.filter((m) => m.health === 'tre').map((m) => m.title),
    milestones: ms,
  }
}

export const planHandlers = [
  http.get(`${API}/plans`, () => {
    const { milestones: _ms, ...summary } = detail()
    return ok({ items: [summary] })
  }),
  http.get(`${API}/plans/:id`, () => ok(detail())),
  http.patch(`${API}/plan-items/:id`, async ({ params, request }) => {
    const body = (await request.json()) as { status: StepStatus }
    const item = items.find((it) => it.id === Number(params.id))
    if (item) item.status = body.status
    return ok(item)
  }),
]
