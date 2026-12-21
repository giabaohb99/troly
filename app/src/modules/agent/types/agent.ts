// Agent con (QĐ-76), khớp `serialize` ở backend/app/modules/agent/service.py.
export type AgentExecutor = 'tro_ly' | 'vps'
export type AgentStatus = 'active' | 'paused'

export interface Agent {
  id: number
  name: string
  instructions: string
  executor: AgentExecutor
  executor_text: string
  schedule_kind: 'manual' | 'daily' | 'interval'
  at_time: string | null
  weekdays: number[]
  every_hours: number | null
  schedule_text: string
  status: AgentStatus
  conversation_id: number | null
  next_run_at: string | null
  last_run_at: string | null
  last_status: 'running' | 'done' | 'failed' | null
  last_summary: string | null
  run_count: number
}
