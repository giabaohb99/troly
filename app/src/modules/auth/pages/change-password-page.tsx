import { useRef, useState, type FormEvent } from 'react'
import { Loader2, LogOut } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { getErrorMessage } from '@/core/api/api-error'
import { changePassword, type User } from '@/modules/auth/api/auth-api'
import { useLogout } from '@/modules/auth/hooks/use-session'
import { AppMark } from '@/shared/components/app-mark'
import { queryKeys } from '@/shared/constants/query-keys'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'

// Lần đầu đăng nhập bằng mật khẩu tạm (QĐ-62): phải đặt mật khẩu riêng mới dùng được app.
export function ChangePasswordPage({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const logout = useLogout()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    if (next.length < 8) return setError('Mật khẩu mới từ 8 ký tự.')
    if (next !== again) return setError('Hai lần nhập mật khẩu mới không khớp.')
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await changePassword(current, next)
      queryClient.setQueryData(queryKeys.auth.me, { ...user, must_change_password: false })
      void queryClient.invalidateQueries()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6 pt-[env(safe-area-inset-top)]">
      <div className="flex flex-col items-center gap-3 text-center">
        <AppMark />
        <h1 className="text-2xl font-bold">Chào {user.name}</h1>
        <p className="text-sm text-muted-foreground">Đặt mật khẩu riêng thay cho mật khẩu tạm được gửi.</p>
      </div>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="pw-current">Mật khẩu tạm</Label>
          <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="pw-new">Mật khẩu mới (từ 8 ký tự)</Label>
          <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="pw-again">Nhập lại mật khẩu mới</Label>
          <Input id="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={saving}>
          {saving && <Loader2 className="size-4 animate-spin" />}
          Lưu mật khẩu
        </Button>
        <Button type="button" variant="ghost" onClick={() => logout.mutate()}>
          <LogOut className="size-4" />
          Đăng xuất
        </Button>
      </form>
    </div>
  )
}
