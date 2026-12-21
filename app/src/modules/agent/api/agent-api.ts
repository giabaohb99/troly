import { apiDelete, apiGet, apiPatch, apiPost } from '@/core/api/http-client'
import type { Agent, AgentStatus } from '@/modules/agent/types/agent'

export const listAgents = () => apiGet<Agent[]>('/agents')
export const setAgentStatus = (id: number, status: AgentStatus) => apiPatch<Agent>(`/agents/${id}`, { status })
export const runAgent = (id: number) => apiPost<Agent>(`/agents/${id}/run`)
export const deleteAgent = (id: number) => apiDelete<{ id: number }>(`/agents/${id}`)
