// Kế hoạch (QĐ-75, 21-ke-hoach.md): kế hoạch có mốc, mốc có việc.
export type StepStatus = 'todo' | 'doing' | 'done'
export type PlanStatus = 'active' | 'paused' | 'done' | 'archived'
// Sức khỏe mốc do máy chủ tính: trễ khi qua ngày đích, nguy cơ khi còn ít ngày mà chưa xong nhiều.
export type Health = 'xong' | 'tre' | 'nguy_co' | 'dung_han' | null

export interface PlanItem {
  id: number
  milestone_id: number
  title: string
  note: string | null
  url: string | null
  due_date: string | null
  status: StepStatus
}

export interface Milestone {
  id: number
  plan_id: number
  title: string
  note: string | null
  target_date: string | null
  status: StepStatus
  progress: number
  health: Health
  days_left: number | null
  items: PlanItem[]
}

export interface PlanSummary {
  id: number
  title: string
  goal: string | null
  due_date: string | null
  status: PlanStatus
  progress: number
  milestones_done: number
  milestones_total: number
  current_milestone: { id: number; title: string; target_date: string | null; health: Health; days_left: number | null; progress: number } | null
  next_item: { id: number; title: string; due_date: string | null; url: string | null } | null
  late_milestones: string[]
}

export interface PlanDetail extends PlanSummary {
  milestones: Milestone[]
}
