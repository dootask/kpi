import { useState } from 'react'
import { Download } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { showToast } from '@/lib/dootask'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { SimulatedInboxItem } from '@/lib/types'

export default function InboxPreviewDrawer({
  open,
  onOpenChange,
  item,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: SimulatedInboxItem | null
}) {
  const display = useFrozenSnapshot(item, open)
  const [tab, setTab] = useState<'html' | 'text' | 'eml'>('html')

  const downloadEml = () => {
    if (!display?.eml_content) return
    const blob = new Blob([display.eml_content], { type: 'message/rfc822;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${display.id}.eml`
    a.click()
    URL.revokeObjectURL(url)
    void showToast('success', '已下载标准 EML 原文')
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={display?.subject || '模拟收件箱邮件'}
      description={display ? `收件人：${display.recipient_email} · ${display.message_id}` : undefined}
      sizeClassName="md:max-w-[700px]"
      footer={
        display?.eml_content ? (
          <button
            type="button"
            onClick={downloadEml}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
          >
            <Download className="h-3.5 w-3.5" />
            <span>下载 .EML 文件</span>
          </button>
        ) : undefined
      }
    >
      {display && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StatusBadge tone="info">{display.kind}</StatusBadge>
              <span className="text-xs text-[var(--text-3)] tabular-nums">
                {display.created_at.replace('T', ' ').slice(0, 19)}
              </span>
            </div>
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(['html', 'text', 'eml'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`h-[26px] rounded-[10px] px-2.5 text-xs font-medium ${tab === k ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'}`}
                >
                  {k === 'html' ? 'HTML' : k === 'text' ? '纯文本' : 'EML 原文'}
                </button>
              ))}
            </div>
          </div>

          {display.list_unsubscribe_url && (
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs text-[var(--text-2)]">
              <span className="font-medium text-[var(--text)]">List-Unsubscribe (RFC 8058)：</span>
              <span className="break-all font-mono text-[11px]">{display.list_unsubscribe_url}</span>
            </div>
          )}

          {tab === 'html' && (
            <div
              className="nl-prose rounded-xl bg-[var(--block-2)] p-4"
              dangerouslySetInnerHTML={{ __html: display.html_body }}
            />
          )}
          {tab === 'text' && (
            <pre className="whitespace-pre-wrap rounded-xl bg-[var(--block-2)] p-4 font-mono text-xs text-[var(--text-2)]">
              {display.text_body}
            </pre>
          )}
          {tab === 'eml' && (
            <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-[var(--block-2)] p-4 font-mono text-[11px] text-[var(--text-2)]">
              {display.eml_content || '（无 EML 原文）'}
            </pre>
          )}
        </div>
      )}
    </Drawer>
  )
}
