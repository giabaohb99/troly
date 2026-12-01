import { useRef, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { AppMark } from '@/shared/components/app-mark'
import { isNative } from '@/core/config'
import { Navigate, useNavigate } from 'react-router-dom'
import { getErrorMessage } from '@/core/api/api-error'
import { useLogin, useSession } from '@/modules/auth/hooks/use-session'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'

export function LoginPage() {
  const session = useSession()
  const loginMutation = useLogin()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submittingRef = useRef(false)

  if (session.data) return <Navigate to="/" replace />

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submittingRef.current) return
    submittingRef.current = true
    setError('')
    try {
      await loginMutation.mutateAsync({ email: email.trim(), password })
      navigate('/', { replace: true })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6 pt-[env(safe-area-inset-top)]">
      <div className="flex flex-col items-center gap-3 text-center">
        <AppMark />
        <h1 className="text-2xl font-bold">Trợ lý</h1>
        <p className="text-sm text-muted-foreground">{isNative ? 'Đăng nhập một lần, app nhớ tới 365 ngày.' : 'Trình duyệt nhớ đăng nhập 30 ngày kể từ lần dùng cuối.'}</p>
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Tên đăng nhập hoặc email</Label>
          <Input id="email" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Mật khẩu</Label>
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={loginMutation.isPending}>
          {loginMutation.isPending && <Loader2 className="size-4 animate-spin" />}
          Đăng nhập
        </Button>
      </form>
      {!isNative && (
        <a href="/tai-app" className="text-center text-sm font-medium text-primary">
          Tải app Android
        </a>
      )}
    </div>
  )
}
