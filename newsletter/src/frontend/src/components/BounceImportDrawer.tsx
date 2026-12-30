import { useState } from 'react'
import { Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'

export default function BounceImportDrawer({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [messageId, setMessageId] = useState('<sub-chenchen.nl-2027-001@qingshan.invalid>')
  const [bounceType, setBounceType] = useState('hard_bounce')
  const [dsnCode, setDsnCode] = useState('5.1.1')
  const [diagnostic, setDiagnostic] = useState('550 5.1.1 User unknown')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!messageId.trim()) return
    setBusy(true)
    try {
      const res = await api.importBounces([
        {
          message_id: messageId.trim(),
          bounce_type: bounceType,
          dsn_code: dsnCode.trim(),
          diagnostic: diagnostic.trim(),
          source: 'manual_dsn_import',
        },
      ])
      if (res.unmatched.length > 0) {
        void showToast('warning', `未匹配到投递记录：${res.unmatched.join(', ')}`)
      } else {
        void showToast('success', `已导入 ${res.processed} 条 DSN，新增抑制 ${res.suppressed_added} 条`)
        onOpenChange(false)
        onImported()
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '导入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="导入 DSN 退信回执"
      description="按 Message-ID 关联原始投递记录；硬退信（5xx）与投诉将自动加入工作区抑制清单"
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
            form="nl-dsn-form"
            disabled={busy}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white nl-hover-primary disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入并关联</span>
          </button>
        </>
      }
    >
      <form id="nl-dsn-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            原始邮件 Message-ID *
          </label>
          <input
            value={messageId}
            onChange={(e) => setMessageId(e.target.value)}
            className="nl-input font-mono text-xs"
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">退信类型</label>
            <AppSelect
              value={bounceType}
              onValueChange={setBounceType}
              options={[
                { value: 'hard_bounce', label: '硬退信（5xx，自动加入工作区抑制）' },
                { value: 'soft_bounce', label: '软退信（4xx，仅记录不永久抑制）' },
                { value: 'complaint', label: '垃圾邮件投诉（自动加入投诉抑制）' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">DSN 状态码</label>
            <input value={dsnCode} onChange={(e) => setDsnCode(e.target.value)} className="nl-input" />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">诊断详情</label>
          <textarea
            value={diagnostic}
            onChange={(e) => setDiagnostic(e.target.value)}
            rows={3}
            className="nl-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
