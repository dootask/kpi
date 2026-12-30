import { useState } from 'react'
import { Plus, ShieldBan, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { SuppressionEntry } from '@/lib/types'

export function SuppressionsTab({
  suppressions,
  reasonFilter,
  setReasonFilter,
  onOpenBounceImport,
  onChanged,
}: {
  suppressions: SuppressionEntry[]
  reasonFilter: string
  setReasonFilter: (v: string) => void
  onOpenBounceImport: () => void
  onChanged: () => void
}) {
  const { t } = useI18n()
  const [addOpen, setAddOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [reason, setReason] = useState('manual')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const handleAdd = async () => {
    if (!email.trim()) return
    setBusy(true)
    try {
      await api.addSuppression({ email: email.trim(), reason, note: note.trim() })
      void showToast('success', '已加入工作区最高优先抑制清单')
      setEmail('')
      setNote('')
      setAddOpen(false)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '添加失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={reasonFilter}
            onValueChange={setReasonFilter}
            options={[
              { value: 'all', label: '全部抑制原因' },
              { value: 'unsubscribed', label: t('reasonUnsub') },
              { value: 'hard_bounce', label: t('reasonHardBounce') },
              { value: 'complaint', label: t('reasonComplaint') },
              { value: 'manual', label: t('reasonManual') },
            ]}
          />
          <span className="text-xs text-[var(--text-3)]">
            工作区级抑制高于一切名单偏好；隐私擦除仍保留不可逆摘要
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBounceImport}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] nl-hover-block"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t('importBounce')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('addSuppression')}</span>
          </button>
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {suppressions.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">
            <ShieldBan className="mx-auto mb-2 h-8 w-8 opacity-40" />
            <p>{t('emptyList')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">地址 / 摘要</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">抑制原因</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">来源事件</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">说明</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">生效状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {suppressions.map((s) => (
                  <tr key={s.id} className="nl-hover-block">
                    <td className="py-3 pl-4 pr-3">
                      <div className="font-mono font-medium text-[var(--text)]">
                        {s.email_key || s.email_masked}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-3)]">
                        sha256:{s.email_digest.slice(0, 16)}…
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusBadge tone={s.reason === 'unsubscribed' ? 'warning' : 'danger'}>
                        {s.reason}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-[var(--text-2)]">
                      {s.source_event}
                    </td>
                    <td className="px-3 py-3 text-[var(--text-2)]">{s.note || '—'}</td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <StatusBadge tone={s.active ? 'danger' : 'neutral'}>
                        {s.active ? '生效拦截' : '已解除'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards */}
      <div className="space-y-2.5 md:hidden">
        {suppressions.map((s) => (
          <div key={s.id} className="rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 font-mono text-xs font-medium text-[var(--text)]">
                {s.email_key || s.email_masked}
              </div>
              <StatusBadge tone="danger">{s.reason}</StatusBadge>
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">{s.note || s.source_event}</p>
          </div>
        ))}
      </div>

      <Modal
        open={addOpen}
        onOpenChange={setAddOpen}
        title="新增工作区抑制条目"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy || !email.trim()}
              onClick={() => void handleAdd()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
            >
              立即抑制
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-2)]">邮箱地址 *</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.invalid"
              className="nl-input"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-2)]">抑制原因</label>
            <AppSelect
              value={reason}
              onValueChange={setReason}
              options={[
                { value: 'manual', label: '人工合规抑制' },
                { value: 'unsubscribed', label: '工作区退订' },
                { value: 'hard_bounce', label: '硬退信' },
                { value: 'complaint', label: '投诉抑制（需独立复核解除）' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-2)]">备注</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="说明抑制依据"
              className="nl-input"
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
