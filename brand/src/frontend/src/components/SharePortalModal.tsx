import { useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Link2, ShieldAlert } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ShareGrant } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function SharePortalModal({
  open,
  share,
  onOpenChange,
}: {
  open: boolean
  share: ShareGrant | null
  onOpenChange: (open: boolean) => void
}) {
  const { locale, t } = useI18n()
  const { theme } = useHost()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [copied, setCopied] = useState(false)
  const displayShare = useFrozenSnapshot(share, open)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const publicUrl = displayShare?.public_path
    ? `${origin}${displayShare.public_path}?theme=${theme}&lang=${locale}`
    : ''
  const embedUrl = displayShare?.public_path
    ? `${origin}${displayShare.public_path}?embed=1&hideHeader=1&theme=${theme}&lang=${locale}`
    : ''
  const iframeCode = embedUrl
    ? `<iframe src="${embedUrl}" style="width:100%;min-height:480px;border:0;background:transparent;color-scheme:${theme};" loading="lazy" referrerpolicy="no-referrer"></iframe>`
    : ''

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val)
      setCopied(true)
      await showToast('success', locale === 'zh' ? '已复制到剪贴板' : 'Copied')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      await showToast('warning', val)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={displayShare ? displayShare.title : '品牌外链分享'}
      maxWidthClass="max-w-lg"
    >
      {displayShare && (
        <div className="space-y-4">
          {/* Concentric segmented tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('linkAndQr')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{t('embedSite')}</span>
            </button>
          </div>

          {!publicUrl ? (
            <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              出于高熵安全策略，系统仅保存外链令牌摘要。请使用创建外链当时保存的完整链接，或新建一条外链。
            </div>
          ) : tab === 'link' ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center justify-center rounded-xl bg-[var(--block-2)] py-4 gap-2">
                <QRCodeCanvas value={publicUrl} size={164} />
                <span className="text-[11px] text-[var(--text-3)]">
                  有效期至 {displayShare.expires_at.slice(0, 10)} ·{' '}
                  {displayShare.max_downloads > 0
                    ? `限下载 ${displayShare.max_downloads} 次`
                    : '不限次'}
                  {displayShare.has_password ? ' · 需口令解锁' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  className="dam-input font-mono text-xs"
                  value={publicUrl}
                />
                <button
                  type="button"
                  onClick={() => copyText(publicUrl)}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{t('copyLink')}</span>
                </button>
              </div>
              <div className="flex justify-end">
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('openPortal')}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-2)]">
                支持 <code>embed=1</code>、<code>hideHeader=1</code>、<code>theme</code>、
                <code>lang</code> 参数透传与透明背景自适应高度，绝不提升外部权限。
              </p>
              <textarea
                readOnly
                className="dam-textarea font-mono text-xs"
                rows={4}
                value={iframeCode}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyText(iframeCode)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>复制嵌入代码</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">{t('offlineNoticeTitle')}</div>
              <p className="mt-0.5 leading-relaxed opacity-90">
                {displayShare.offline_notice || t('offlineNoticeBody')}
              </p>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
