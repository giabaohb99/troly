import { apiGet, apiPatch } from '@/core/api/http-client'
import type { Milestone, PlanDetail, PlanItem, PlanSummary, StepStatus } from '@/modules/plan/types/plan'

export const listPlans = () => apiGet<{ items: PlanSummary[] }>('/plans')
export const getPlan = (id: number) => apiGet<PlanDetail>(`/plans/${id}`)
export const setItemStatus = (id: number, status: StepStatus) => apiPatch<PlanItem>(`/plan-items/${id}`, { status })
export const setMilestoneStatus = (id: number, status: StepStatus) => apiPatch<Milestone>(`/plan-milestones/${id}`, { status })
