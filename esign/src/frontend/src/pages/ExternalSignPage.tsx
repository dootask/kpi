import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import { ApiError, getExternalSession } from '@/lib/api'
import { readEmbedFlags, useEmbedAutoResize } from '@/lib/embed'
import { SigningWorkspace } from '@/components/SigningWorkspace'
import type { Envelope, Recipient } from '@/lib/types'

interface ExternalSignPageProps {
  token: string
}

export function ExternalSignPage({ token }: ExternalSignPageProps) {
  const { embed } = readEmbedFlags()
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedAutoResize(rootRef, embed)

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [envelope, setEnvelope] = useState<Envelope | null>(null)
  const [recipient, setRecipient] = useState<Recipient | null>(null)
  const [done, setDone] = useState(false)

  const load = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getExternalSession(token)
      setEnvelope(res.envelope)
      setRecipient(res.recipient)
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.status === 403 || err.status === 404)) {
        setErrorMsg('该外签邀请链接已失效、已撤回或已过期，请联系发起方确认或重新邀请。')
      } else {
        setErrorMsg('无法加载签署会话，请稍后重试。')
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [token])

  if (loading) {
    return (
      <div ref={rootRef} className="flex h-full items-center justify-center p-6 text-sm text-[var(--text-3)]">
        正在核验签署邀请…
      </div>
    )
  }

  if (errorMsg || !envelope || !recipient) {
    return (
      <div ref={rootRef} className="flex h-full items-center justify-center p-6">
        <div className="max-w-md space-y-3 rounded-2xl bg-[var(--block)] p-6 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-[var(--danger-text)]" />
          <h1 className="text-base font-semibold text-[var(--text)]">邀请链接不可用</h1>
          <p className="text-xs leading-relaxed text-[var(--text-2)]">
            {errorMsg || '链接已失效或不存在。'}
          </p>
        </div>
      </div>
    )
  }

  if (done) {
    return (
      <div ref={rootRef} className="flex h-full items-center justify-center p-6">
        <div className="max-w-md space-y-3 rounded-2xl bg-[var(--block)] p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[var(--primary-text)]" />
          <h1 className="text-base font-semibold text-[var(--text)]">电子签署已提交</h1>
          <p className="text-xs leading-relaxed text-[var(--text-2)]">
            感谢您完成《{envelope.title}》({envelope.envelopeNo}) 的操作。验证编号：
            <span className="font-mono font-semibold text-[var(--text)]">{envelope.verifyCode}</span>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div ref={rootRef} className="h-full">
      <SigningWorkspace
        mode="external"
        envelope={envelope}
        recipient={recipient}
        externalToken={token}
        embedReadOnly={embed}
        onCompleted={() => setDone(true)}
      />
    </div>
  )
}
