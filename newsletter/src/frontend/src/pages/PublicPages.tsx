import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Mail, ShieldAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { isEmbedMode, isHideHeaderMode, useEmbedAutoResize } from '@/lib/embed'

export function PublicSubscribePage() {
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedAutoResize(rootRef)
  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()

  const [pubName, setPubName] = useState('青杉设计周刊')
  const [policyVer, setPolicyVer] = useState('2027-01')
  const [policySummary, setPolicySummary] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [result, setResult] = useState<{
    status: string
    message: string
    confirm_token?: string
  } | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .publicInfo()
      .then((info) => {
        setPubName(info.publication_name)
        setPolicyVer(info.privacy_policy_version)
        setPolicySummary(info.privacy_policy_summary)
      })
      .catch(() => {})
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      const res = await api.publicSubscribe({
        email: email.trim(),
        display_name: name.trim(),
        locale: 'zh-CN',
        policy_version: policyVer,
        consent_agreed: agreed,
      })
      setResult(res)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '提交失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={embed ? 'bg-transparent p-2' : 'min-h-full bg-[var(--canvas)] px-4 py-10'}
    >
      <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 space-y-4">
        {!hideHeader && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-[var(--text)]">{pubName}</h1>
              <p className="text-xs text-[var(--text-3)]">双重确认合规订阅入口 · 隐私版本 {policyVer}</p>
            </div>
          </div>
        )}

        {result ? (
          <div className="space-y-3 rounded-xl bg-[var(--primary-soft)] p-4 text-xs text-[var(--primary-text)]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{result.message}</span>
            </div>
            {result.confirm_token && (
              <a
                href={`/apps/newsletter/public/confirm?token=${encodeURIComponent(result.confirm_token)}`}
                className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 font-medium text-white"
              >
                前往双确认页面（本地模拟验收）
              </a>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-2)]">电子邮箱 *</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="nl-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--text-2)]">称呼（可选）</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：陈晨"
                className="nl-input"
              />
            </div>
            {policySummary && (
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3 text-[11px] leading-relaxed text-[var(--text-2)]">
                {policySummary}
              </div>
            )}
            <label className="flex items-start gap-2 cursor-pointer text-[var(--text)]">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5">
                我已阅读并同意隐私声明（{policyVer}），愿意接收《{pubName}》并通过双确认邮件完成订阅激活。
              </span>
            </label>
            {err && (
              <div className="flex items-center gap-1.5 text-[var(--danger-text)]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{err}</span>
              </div>
            )}
            <button
              type="submit"
              disabled={busy || !agreed}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white nl-hover-primary disabled:opacity-50"
            >
              {busy ? '提交中…' : '提交订阅申请'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

export function PublicConfirmPage() {
  const token =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token') || ''
      : ''
  const [info, setInfo] = useState<{
    valid: boolean
    already_confirmed: boolean
    publication_name: string
    email_masked?: string
    policy_version?: string
    message: string
  } | null>(null)
  const [doneMsg, setDoneMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .publicConfirmPreview(token)
      .then(setInfo)
      .catch((e) => setErr(e instanceof Error ? e.message : '加载失败'))
  }, [token])

  const handleConfirm = async () => {
    setBusy(true)
    setErr('')
    try {
      const res = await api.publicConfirmExecute(token)
      setDoneMsg(res.message)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '确认失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-full bg-[var(--canvas)] px-4 py-12">
      <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 space-y-4 text-xs">
        <h1 className="text-base font-semibold text-[var(--text)]">
          双确认订阅 · {info?.publication_name || '邮件订阅'}
        </h1>
        {doneMsg ? (
          <div className="rounded-xl bg-[var(--primary-soft)] p-4 text-[var(--primary-text)] font-medium">
            {doneMsg}
          </div>
        ) : info ? (
          <>
            <p className="text-[var(--text-2)] leading-relaxed">{info.message}</p>
            {info.email_masked && (
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3 font-mono text-[var(--text)]">
                订阅地址：{info.email_masked} · 隐私版本：{info.policy_version}
              </div>
            )}
            {info.valid && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white nl-hover-primary disabled:opacity-50"
              >
                {busy ? '确认中…' : '本人确认订阅'}
              </button>
            )}
          </>
        ) : (
          <div className="text-[var(--text-3)]">正在校验确认链接…</div>
        )}
        {err && <div className="text-[var(--danger-text)]">{err}</div>}
      </div>
    </div>
  )
}

export function PublicUnsubscribePage() {
  const token =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token') || ''
      : ''
  const [info, setInfo] = useState<{
    valid: boolean
    publication_name: string
    already_unsubscribed: boolean
    message: string
  } | null>(null)
  const [doneMsg, setDoneMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .publicUnsubscribeInfo(token)
      .then(setInfo)
      .catch((e) => setErr(e instanceof Error ? e.message : '加载失败'))
  }, [token])

  const handleUnsub = async () => {
    setBusy(true)
    setErr('')
    try {
      const res = await api.publicUnsubscribeExecute(token)
      setDoneMsg(res.message)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '退订失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-full bg-[var(--canvas)] px-4 py-12">
      <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 space-y-4 text-xs">
        <h1 className="text-base font-semibold text-[var(--text)]">
          一键退订 · {info?.publication_name || '邮件订阅'}
        </h1>
        {doneMsg ? (
          <div className="rounded-xl bg-[var(--primary-soft)] p-4 text-[var(--primary-text)] font-medium">
            {doneMsg}
          </div>
        ) : info ? (
          <>
            <p className="text-[var(--text-2)] leading-relaxed">{info.message}</p>
            {info.valid && !info.already_unsubscribed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUnsub()}
                className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--danger)] px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                {busy ? '处理中…' : '确认立即退订'}
              </button>
            )}
            {info.already_unsubscribed && (
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3 text-[var(--text-2)]">
                该地址已完成退订，无需重复操作。
              </div>
            )}
          </>
        ) : (
          <div className="text-[var(--text-3)]">正在加载退订信息…</div>
        )}
        {err && <div className="text-[var(--danger-text)]">{err}</div>}
      </div>
    </div>
  )
}
