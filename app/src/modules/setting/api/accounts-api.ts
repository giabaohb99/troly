import { apiDelete, apiGet, apiPost, apiPut } from '@/core/api/http-client'

// Tài khoản người nhà (QĐ-62), chỉ chủ gọi được.

export interface AccountSession {
  id: number
  label: string
  created_at: string
  last_used_at: string | null
}

export interface Account {
  id: number
  name: string
  username: string | null
  email: string | null
  // QĐ-64: tài khoản bên app gym để đăng nhập một lần.
  gym_username: string | null
  role: 'owner' | 'member'
  disabled: boolean
  must_change_password: boolean
  last_login_at: string | null
  created_at: string
  sessions: AccountSession[]
}

export interface AccountWithPassword {
  account: Account
  temp_password: string
}

export async function listAccounts(): Promise<Account[]> {
  return (await apiGet<{ items: Account[] }>('/accounts')).items
}

export function createAccount(name: string, username: string, email: string): Promise<AccountWithPassword> {
  return apiPost<AccountWithPassword>('/accounts', { name, username, email: email || null })
}

export async function getTempPassword(id: number): Promise<string | null> {
  return (await apiGet<{ temp_password: string | null }>(`/accounts/${id}/temp-password`)).temp_password
}

export function resetAccountPassword(id: number): Promise<AccountWithPassword> {
  return apiPost<AccountWithPassword>(`/accounts/${id}/reset-password`)
}

export function setAccountDisabled(id: number, disabled: boolean): Promise<{ account: Account }> {
  return apiPost<{ account: Account }>(`/accounts/${id}/disabled`, { disabled })
}

export function setAccountGym(id: number, gymUsername: string): Promise<{ account: Account }> {
  return apiPut<{ account: Account }>(`/accounts/${id}/gym`, { gym_username: gymUsername.trim() || null })
}

export function revokeAccountSession(sessionId: number): Promise<null> {
  return apiDelete<null>(`/accounts/sessions/${sessionId}`)
}
