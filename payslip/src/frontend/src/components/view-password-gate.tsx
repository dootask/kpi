import { useEffect, useState } from 'react'
import { AlertTriangle, Lock } from 'lucide-react'
import { api, ApiError, setViewPassword } from '#/lib/api'
import { alertError } from '#/lib/dootask'
import { useT } from '#/lib/i18n'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Card, CardContent } from '#/components/ui/card'

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * 查看密码门：员工的工资条被脱敏（locked）时展示，输入正确密码后解锁。
 * 校验通过 → 缓存密码（sessionStorage，随请求头透传）→ 回调上层重新拉取真实数据。
 */
export function ViewPasswordGate({ onUnlocked }: { onUnlocked: () => void }) {
  const { t } = useT()
  const [pw, setPw] = useState('')
  const [checking, setChecking] = useState(false)
  const [lockSeconds, setLockSeconds] = useState(0)
  const [lockMessage, setLockMessage] = useState<string | null>(null)

  useEffect(() => {
    if (lockSeconds <= 0) return
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          setLockMessage(null)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockSeconds])

  async function unlock() {
    const password = pw.trim()
    if (!password || lockSeconds > 0) return
    setChecking(true)
    try {
      const res = await api<{ ok: boolean }>('/view-password/verify', {
        method: 'POST',
        json: { password },
      })
      if (!res.ok) {
        await alertError({ title: t('viewpw.gate.wrongTitle'), content: t('viewpw.gate.wrongContent') })
        return
      }
      setLockSeconds(0)
      setLockMessage(null)
      setViewPassword(password)
      onUnlocked()
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        const retry =
          e.payload &&
          typeof e.payload === 'object' &&
          typeof (e.payload as { retryAfterSec?: unknown }).retryAfterSec === 'number'
            ? Math.max(1, Math.ceil((e.payload as { retryAfterSec: number }).retryAfterSec))
            : 900
        setViewPassword(null)
        setLockSeconds(retry)
        setLockMessage(e.message)
        await alertError({
          title: t('viewpw.gate.lockedTitle'),
          content: e.message,
        })
        return
      }
      await alertError({
        title: t('viewpw.gate.verifyFailTitle'),
        content: e instanceof ApiError ? e.message : t('viewpw.retryLater'),
      })
    } finally {
      setChecking(false)
    }
  }

  const isLocked = lockSeconds > 0

  return (
    <Card className="mx-auto mt-6 max-w-md rounded-2xl bg-[var(--block)]">
      <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
          <Lock className="size-6" />
        </div>
        <div className="space-y-1.5">
          <p className="text-base font-semibold text-foreground">
            {t('viewpw.gate.title')}
          </p>
          <p className="text-xs leading-relaxed text-text-2">
            {t('viewpw.gate.desc')}
          </p>
        </div>
        {isLocked && (
          <Alert variant="destructive" className="w-full max-w-xs text-left">
            <AlertTriangle />
            <AlertTitle>{t('viewpw.gate.lockedTitle')}</AlertTitle>
            <AlertDescription>
              <div>{lockMessage}</div>
              <div className="mt-1 font-mono text-xs tabular-nums">
                {t('viewpw.gate.lockedCountdown', {
                  time: formatCountdown(lockSeconds),
                })}
              </div>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex w-full max-w-xs gap-2">
          <Input
            type="password"
            autoFocus
            disabled={isLocked}
            placeholder={t('viewpw.gate.placeholder')}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void unlock()
            }}
          />
          <Button
            className="rounded-full px-4"
            onClick={unlock}
            disabled={checking || isLocked || !pw.trim()}
          >
            {checking ? t('viewpw.gate.checking') : t('viewpw.gate.unlock')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
