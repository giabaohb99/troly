import { useRef, useState, type FormEvent } from 'react'
import { Copy, Dumbbell, Eye, KeyRound, Loader2, Lock, LogOut, Monitor, Smartphone, Unlock, UserPlus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/core/api/api-error'
import {
  createAccount,
  getTempPassword,
  listAccounts,
  resetAccountPassword,
  revokeAccountSession,
  setAccountDisabled,
  setAccountGym,
  type Account,
} from '@/modules/setting/api/accounts-api'
import { SubPage } from '@/modules/setting/components/sub-page'
import { ErrorState } from '@/shared/components/error-state'
import { SkeletonList } from '@/shared/components/skeleton-list'
import { queryKeys } from '@/shared/constants/query-keys'
import { Badge } from '@/shared/ui/badge'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { suggestUsername } from '@/modules/setting/utils/suggest-username'
import { formatWhen } from '@/shared/utils/format'
import { cn } from '@/shared/utils/cn'

// Thông tin đăng nhập hiện cho chủ chép gửi người nhà.
interface Shown {
  name: string
  login: string
  password: string
}

const loginOf = (account: Account) => account.username ?? account.email ?? ''

// Số máy hiện sẵn mỗi tài khoản, còn lại bấm Xem thêm.
const SESSIONS_SHOWN = 3

// Màn Tài khoản (QĐ-62): chủ cấp tài khoản người nhà, xem ai đang đăng nhập ở máy nào, khóa, đăng xuất từng máy.
// Mật khẩu tạm chỉ hiện ở đây, không đi qua trợ lý AI.
export function AccountsPage() {
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const focusId = Number(params.get('id')) || null
  const accounts = useQuery({ queryKey: queryKeys.accounts.list, queryFn: listAccounts, refetchInterval: 30_000 })
  const [creating, setCreating] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.accounts.list })

  return (
    <SubPage title="Tài khoản" subtitle="Người nhà dùng Trợ lý, ai đang đăng nhập ở đâu">
      <Button className="self-start" onClick={() => setCreating(true)}>
        <UserPlus className="size-4" />
        Cấp tài khoản
      </Button>
      <p className="text-xs text-muted-foreground">
        Người nhà chỉ thấy dữ liệu của chính họ (chat, chi tiêu, lịch, việc). Không dùng được Claude trên VPS, Zalo, ERP, Google, gym. Mỗi người tối đa 30 USD chi phí trợ lý mỗi tháng, hết thì tạm ngưng tới tháng sau.
      </p>
      {accounts.isPending && <SkeletonList rows={3} />}
      {accounts.isError && <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />}
      {accounts.data?.map((account) => (
        <AccountCard key={account.id} account={account} highlight={account.id === focusId} onChanged={refresh} onShowPassword={setShown} />
      ))}
      <CreateAccountDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(value) => {
          refresh()
          setShown(value)
        }}
      />
      <PasswordDialog shown={shown} onClose={() => setShown(null)} />
    </SubPage>
  )
}

function AccountCard({
  account,
  highlight,
  onChanged,
  onShowPassword,
}: {
  account: Account
  highlight: boolean
  onChanged: () => void
  onShowPassword: (value: Shown) => void
}) {
  const isOwner = account.role === 'owner'
  const [allSessions, setAllSessions] = useState(false)
  const sessions = allSessions ? account.sessions : account.sessions.slice(0, SESSIONS_SHOWN)
  const onError = (error: unknown) => toast.error(getErrorMessage(error))
  const reveal = useMutation({
    mutationFn: () => getTempPassword(account.id),
    onSuccess: (password) => {
      if (password) onShowPassword({ name: account.name, login: loginOf(account), password })
      else toast.info('Người này đã tự đổi mật khẩu, không còn mật khẩu tạm.')
    },
    onError,
  })
  const reset = useMutation({
    mutationFn: () => resetAccountPassword(account.id),
    onSuccess: (data) => {
      onChanged()
      onShowPassword({ name: account.name, login: loginOf(account), password: data.temp_password })
    },
    onError,
  })
  const toggle = useMutation({
    mutationFn: () => setAccountDisabled(account.id, !account.disabled),
    onSuccess: () => {
      onChanged()
      toast.success(account.disabled ? 'Đã mở khóa.' : 'Đã khóa, mọi máy đã bị đăng xuất.')
    },
    onError,
  })
  const revoke = useMutation({
    mutationFn: (sessionId: number) => revokeAccountSession(sessionId),
    onSuccess: () => {
      onChanged()
      toast.success('Đã đăng xuất máy đó.')
    },
    onError,
  })

  return (
    <section className={cn('flex flex-col gap-3 rounded-2xl border bg-card p-4', highlight && 'border-primary')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{account.name}</p>
          <p className="truncate text-sm text-muted-foreground">
            {account.username ? `Tên đăng nhập: ${account.username}` : account.email}
            {account.username && account.email ? ` · ${account.email}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          <Badge variant={isOwner ? 'default' : 'secondary'}>{isOwner ? 'Chủ' : 'Người nhà'}</Badge>
          {account.disabled && <Badge variant="destructive">Đã khóa</Badge>}
          {account.must_change_password && !account.disabled && <Badge variant="outline">Chưa đổi mật khẩu tạm</Badge>}
        </div>
      </div>

      <GymLinkRow account={account} onChanged={onChanged} />

      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-muted-foreground">
          {account.sessions.length ? `Đang đăng nhập ở ${account.sessions.length} nơi` : 'Không đăng nhập ở đâu'}
          {account.last_login_at && ` · đăng nhập lần cuối ${formatWhen(account.last_login_at)}`}
        </p>
        {sessions.map((s) => {
          const Icon = /trình duyệt|chrome|edge|firefox|safari|opera/i.test(s.label) ? Monitor : Smartphone
          return (
            <div key={s.id} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate">{s.label}</p>
                <p className="text-xs text-muted-foreground">Dùng lần cuối {formatWhen(s.last_used_at ?? s.created_at)}</p>
              </div>
              <ConfirmDialog
                title="Đăng xuất máy này?"
                description={`${s.label} của ${account.name} sẽ phải đăng nhập lại.`}
                confirmLabel="Đăng xuất"
                onConfirm={() => revoke.mutate(s.id)}
                trigger={
                  <Button size="sm" variant="ghost" aria-label={`Đăng xuất ${s.label}`}>
                    <LogOut className="size-4" />
                  </Button>
                }
              />
            </div>
          )
        })}
        {account.sessions.length > SESSIONS_SHOWN && (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setAllSessions(!allSessions)}>
            {allSessions ? 'Thu gọn' : `Xem thêm ${account.sessions.length - SESSIONS_SHOWN} nơi`}
          </Button>
        )}
      </div>

      {!isOwner && (
        <div className="flex flex-wrap gap-2">
          {account.must_change_password && !account.disabled && (
            <Button size="sm" variant="secondary" disabled={reveal.isPending} onClick={() => reveal.mutate()}>
              {reveal.isPending ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
              Hiện mật khẩu tạm
            </Button>
          )}
          <ConfirmDialog
            title="Đặt lại mật khẩu?"
            description={`${account.name} bị đăng xuất mọi máy và nhận mật khẩu tạm mới, lần đầu phải tự đổi.`}
            confirmLabel="Đặt lại"
            danger={false}
            onConfirm={() => reset.mutate()}
            trigger={
              <Button size="sm" variant="secondary" disabled={reset.isPending}>
                <KeyRound className="size-4" />
                Đặt lại mật khẩu
              </Button>
            }
          />
          <ConfirmDialog
            title={account.disabled ? 'Mở khóa tài khoản?' : 'Khóa tài khoản?'}
            description={
              account.disabled
                ? `${account.name} đăng nhập lại được như cũ.`
                : `${account.name} bị đăng xuất ngay trên mọi máy và trình duyệt, không đăng nhập được nữa cho tới khi mở khóa. Dữ liệu vẫn giữ.`
            }
            confirmLabel={account.disabled ? 'Mở khóa' : 'Khóa'}
            danger={!account.disabled}
            onConfirm={() => toggle.mutate()}
            trigger={
              <Button size="sm" variant={account.disabled ? 'secondary' : 'outline'} disabled={toggle.isPending}>
                {account.disabled ? <Unlock className="size-4" /> : <Lock className="size-4" />}
                {account.disabled ? 'Mở khóa' : 'Khóa'}
              </Button>
            }
          />
        </div>
      )}
    </section>
  )
}

// Liên kết tài khoản gym (QĐ-64): mở mục Tập gym là tự đăng nhập vào đúng tài khoản này bên app gym.
function GymLinkRow({ account, onChanged }: { account: Account; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(account.gym_username ?? '')
  const save = useMutation({
    mutationFn: () => setAccountGym(account.id, value),
    onSuccess: () => {
      setEditing(false)
      onChanged()
      toast.success(value.trim() ? 'Đã liên kết tài khoản gym.' : 'Đã gỡ liên kết gym.')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(account.gym_username ?? '')
          setEditing(true)
        }}
        className="flex items-center gap-2 self-start text-sm text-muted-foreground"
      >
        <Dumbbell className="size-4" />
        {account.gym_username ? `Tài khoản gym: ${account.gym_username}` : 'Chưa liên kết tài khoản gym'}
        <span className="font-medium text-primary">{account.gym_username ? 'Sửa' : 'Liên kết'}</span>
      </button>
    )
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!save.isPending) save.mutate()
      }}
    >
      <Dumbbell className="size-4 shrink-0 text-muted-foreground" />
      <Input
        aria-label="Tên đăng nhập bên app gym"
        placeholder="tên đăng nhập bên app gym"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        maxLength={50}
        onChange={(e) => setValue(e.target.value.toLowerCase())}
        className="h-8"
      />
      <Button type="submit" size="sm" disabled={save.isPending}>
        Lưu
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
        Hủy
      </Button>
    </form>
  )
}

function CreateAccountDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (shown: Shown) => void
}) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  // Chưa tự gõ tên đăng nhập thì gợi ý theo tên.
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [email, setEmail] = useState('')
  const submitting = useRef(false)
  const shownUsername = usernameTouched ? username : suggestUsername(name)
  const create = useMutation({ mutationFn: () => createAccount(name.trim(), shownUsername.trim(), email.trim()) })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    try {
      const data = await create.mutateAsync()
      onOpenChange(false)
      setName('')
      setUsername('')
      setUsernameTouched(false)
      setEmail('')
      onCreated({ name: data.account.name, login: loginOf(data.account), password: data.temp_password })
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      submitting.current = false
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cấp tài khoản người nhà</DialogTitle>
          <DialogDescription>App tạo mật khẩu tạm; người kia đăng nhập lần đầu sẽ tự đặt mật khẩu riêng.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-name">Tên</Label>
            <Input id="acc-name" value={name} maxLength={80} placeholder="Ví dụ: Mẹ" onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-username">Tên đăng nhập</Label>
            <Input
              id="acc-username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={shownUsername}
              maxLength={30}
              placeholder="ví dụ: me, bena"
              onChange={(e) => {
                setUsernameTouched(true)
                setUsername(e.target.value.toLowerCase())
              }}
              required
            />
            <p className="text-xs text-muted-foreground">3 tới 30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-email">Email (không bắt buộc)</Label>
            <Input id="acc-email" type="email" inputMode="email" autoCapitalize="none" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending && <Loader2 className="size-4 animate-spin" />}
            Tạo tài khoản
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PasswordDialog({ shown, onClose }: { shown: Shown | null; onClose: () => void }) {
  const copy = () => {
    if (!shown) return
    const text = `Trợ lý: https://assistant.baohuynh.io.vn (app Android: https://assistant.baohuynh.io.vn/tai-app)\nTên đăng nhập: ${shown.login}\nMật khẩu tạm: ${shown.password}`
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success('Đã chép, gửi cho người nhà qua Zalo.'))
      .catch(() => toast.error('Không chép được, đọc mật khẩu bên trên.'))
  }
  return (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mật khẩu tạm của {shown?.name}</DialogTitle>
          <DialogDescription>Gửi riêng cho người đó. Đăng nhập lần đầu họ phải đổi; sau đó mật khẩu tạm hết hiệu lực.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1 rounded-xl bg-secondary p-4 text-sm">
          <span className="text-muted-foreground">Tên đăng nhập: {shown?.login}</span>
          <span className="font-mono text-2xl font-semibold tracking-wider">{shown?.password}</span>
        </div>
        <Button onClick={copy}>
          <Copy className="size-4" />
          Chép thông tin đăng nhập
        </Button>
      </DialogContent>
    </Dialog>
  )
}
