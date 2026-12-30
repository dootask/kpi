import { useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Link2 } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { showToast, useHost } from '@/lib/dootask'

export function PublicShareModal({
  open,
  onOpenChange,
  publicationName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  publicationName: string
}) {
  const { theme } = useHost()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [copied, setCopied] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)
  const [hideHeader, setHideHeader] = useState(true)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const publicUrl = `${origin}/apps/newsletter/public/subscribe`
  const embedUrl = `${publicUrl}?embed=1${hideHeader ? '&hideHeader=1' : ''}&theme=${embedTheme}&lang=zh`
  const iframeCode = `<iframe src="${embedUrl}" style="width:100%;min-height:420px;border:0;background:transparent;color-scheme:${embedTheme};" loading="lazy"></iframe>`

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      void showToast('success', '已复制到剪贴板')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      void showToast('error', '复制失败，请手动选择复制')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`公开订阅表单 · ${publicationName}`}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Dual-tab share modal per UI Guidelines §7 */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>链接与二维码</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>嵌入网站</span>
          </button>
        </div>

        {tab === 'link' ? (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-2)]">
              该公开入口仅允许用户自愿提交订阅申请并触发双确认邮件（GET 确认页仅预览，POST 才激活），不暴露内部订户名单。
            </p>
            <div className="flex justify-center py-2">
              <QRCodeCanvas url={publicUrl} size={156} />
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={publicUrl}
                className="nl-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void copyText(publicUrl)}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white nl-hover-primary"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>复制链接</span>
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 md:h-8 w-10 md:w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] nl-hover-fill hover:text-[var(--text)]"
                title="在新窗口打开"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                <span>主题：</span>
                <button
                  type="button"
                  onClick={() => setEmbedTheme('light')}
                  className={`rounded-md px-2 py-1 ${embedTheme === 'light' ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium' : 'bg-[var(--fill)] text-[var(--text-2)]'}`}
                >
                  浅色
                </button>
                <button
                  type="button"
                  onClick={() => setEmbedTheme('dark')}
                  className={`rounded-md px-2 py-1 ${embedTheme === 'dark' ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium' : 'bg-[var(--fill)] text-[var(--text-2)]'}`}
                >
                  深色
                </button>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[var(--text-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                <span>隐藏页头（hideHeader=1）</span>
              </label>
            </div>
            <textarea
              readOnly
              value={iframeCode}
              rows={4}
              className="nl-textarea font-mono text-xs"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-3)]">
                支持 postMessage 自动同步高度（dootask:newsletter:resize）
              </span>
              <button
                type="button"
                onClick={() => void copyText(iframeCode)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white nl-hover-primary"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>复制嵌入代码</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
