import { useState } from 'react'
import { Save } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'

export default function SmtpChannelDrawer({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const [name, setName] = useState('自建 Postfix 中继')
  const [mode, setMode] = useState<'local_mock' | 'smtp'>('smtp')
  const [host, setHost] = useState('smtp.internal.invalid')
  const [port, setPort] = useState('587')
  const [tlsMode, setTlsMode] = useState<'starttls' | 'implicit_tls' | 'none'>('starttls')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [callbackSecret, setCallbackSecret] = useState('')
  const [rateLimit, setRateLimit] = useState('60')
  const [busy, setBusy] = useState(false)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api.configureSMTP({
        name: name.trim(),
        mode,
        host: host.trim(),
        port: Number(port) || 587,
        tls_mode: tlsMode,
        username: username.trim(),
        password: password || undefined,
        callback_secret: callbackSecret || undefined,
        rate_limit_per_min: Number(rateLimit) || 60,
      })
      void showToast('success', '发信通道已保存（凭据隔离写入且不可回读）')
      setPassword('')
      setCallbackSecret('')
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="配置 SMTP 发信通道"
      description="凭据与回调签名密钥采用只写隔离存储，不在接口、界面或审计日志中回读"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] nl-hover-fill"
          >
            取消
          </button>
          <button
            type="submit"
            form="nl-smtp-form"
            disabled={busy}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white nl-hover-primary disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>保存通道</span>
          </button>
        </>
      }
    >
      <form id="nl-smtp-form" onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">通道名称 *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="nl-input" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">通道模式</label>
            <AppSelect
              value={mode}
              onValueChange={(v) => setMode(v as 'local_mock' | 'smtp')}
              options={[
                { value: 'smtp', label: '标准 SMTP 中继（STARTTLS / TLS）' },
                { value: 'local_mock', label: '本地模拟中继（零外部依赖）' },
              ]}
            />
          </div>
        </div>

        {mode === 'smtp' && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">SMTP 主机 *</label>
                <input value={host} onChange={(e) => setHost(e.target.value)} className="nl-input" required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">端口</label>
                <input value={port} onChange={(e) => setPort(e.target.value)} type="number" className="nl-input" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">TLS 模式</label>
                <AppSelect
                  value={tlsMode}
                  onValueChange={(v) => setTlsMode(v as 'starttls' | 'implicit_tls' | 'none')}
                  options={[
                    { value: 'starttls', label: 'STARTTLS（推荐，587）' },
                    { value: 'implicit_tls', label: '隐式 TLS（465）' },
                    { value: 'none', label: '无 TLS（仅限内网受信中继）' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">每分钟速率上限</label>
                <input value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} type="number" className="nl-input" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">SMTP 用户名</label>
                <input value={username} onChange={(e) => setUsername(e.target.value)} className="nl-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  SMTP 密码（仅写入，不回读）
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="留空不修改已有凭据"
                  className="nl-input"
                />
              </div>
            </div>
          </>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            投递回执回调 HMAC 验签密钥（可选，仅写入不回读）
          </label>
          <input
            type="password"
            value={callbackSecret}
            onChange={(e) => setCallbackSecret(e.target.value)}
            placeholder="用于校验 POST /api/callbacks/delivery-events 签名"
            className="nl-input"
          />
        </div>
      </form>
    </Drawer>
  )
}
