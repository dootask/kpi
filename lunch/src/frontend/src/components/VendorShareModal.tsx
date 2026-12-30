import { useState } from 'react'
import { Copy, ExternalLink, Link2, Code2, ShieldOff } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { AppSelect } from '@/components/AppSelect'
import { useI18n } from '@/lib/i18n'
import {
  buildVendorEmbedIframeCode,
  buildVendorEmbedResizeScript,
  buildVendorProjectionUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { formatDateTimeShort } from '@/lib/utils'

export interface VendorShareModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchNo: string
  vendorName: string
  token: string
  expiresAt: number
  onRevoke?: () => Promise<void>
}

export function VendorShareModal({
  open,
  onOpenChange,
  batchNo,
  vendorName,
  token,
  expiresAt,
  onRevoke,
}: VendorShareModalProps) {
  const { isZh } = useI18n()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [hideHeader, setHideHeader] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('zh')
  const [revoking, setRevoking] = useState(false)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl = token ? buildVendorProjectionUrl(origin, token) : ''
  const iframeCode = token
    ? buildVendorEmbedIframeCode(origin, token, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''
  const resizeScript = buildVendorEmbedResizeScript(origin)

  const copyText = async (text: string, label: string) => {
    const ok = await copyToClipboard(text)
    await showToast(
      ok ? 'success' : 'error',
      ok ? (isZh ? `已复制${label}` : `Copied ${label}`) : isZh ? '复制失败' : 'Copy failed',
    )
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isZh ? '供应商备餐限时投影' : 'Vendor Prep Projection'}
      description={`${vendorName} · ${batchNo} · ${isZh ? '仅展示聚合备餐量，隐藏个人姓名与补贴' : 'Aggregated counts only, no employee PII'}`}
      maxWidthClassName="max-w-xl"
      footer={
        onRevoke ? (
          <button
            type="button"
            disabled={revoking}
            onClick={async () => {
              setRevoking(true)
              try {
                await onRevoke()
                onOpenChange(false)
              } finally {
                setRevoking(false)
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90 disabled:opacity-50"
          >
            <ShieldOff className="h-3.5 w-3.5" />
            <span>{isZh ? '立即撤销链接' : 'Revoke Link'}</span>
          </button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Dual-tab segmented control (concentric radius 12 / 10 / p-0.5) */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{isZh ? '链接与二维码' : 'Link & QR'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{isZh ? '嵌入网站 (?embed=1)' : 'Embed (?embed=1)'}</span>
          </button>
        </div>

        {tab === 'link' ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4">
              <QrCodeImage value={shareUrl} size={172} alt={batchNo} />
              <p className="text-xs text-[var(--text-3)]">
                {isZh ? '有效期至：' : 'Expires: '}
                <span className="tabular-nums text-[var(--text-2)]">
                  {formatDateTimeShort(expiresAt)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="ln-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void copyText(shareUrl, isZh ? '链接' : 'URL')}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ln-hover-primary"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{isZh ? '复制' : 'Copy'}</span>
              </button>
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] px-2.5 text-[var(--text-2)] ln-hover-button"
                title={isZh ? '新窗口打开' : 'Open'}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {isZh ? '主题' : 'Theme'}
                </label>
                <AppSelect
                  value={embedTheme}
                  onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                  options={[
                    { value: 'auto', label: isZh ? '跟随系统' : 'Auto' },
                    { value: 'light', label: isZh ? '浅色' : 'Light' },
                    { value: 'dark', label: isZh ? '深色' : 'Dark' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {isZh ? '语言' : 'Language'}
                </label>
                <AppSelect
                  value={embedLang}
                  onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                  options={[
                    { value: '', label: isZh ? '自动' : 'Auto' },
                    { value: 'zh', label: '中文' },
                    { value: 'en', label: 'English' },
                  ]}
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex h-8 pointer-coarse:h-10 cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={hideHeader}
                    onChange={(e) => setHideHeader(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{isZh ? '隐藏顶部栏' : 'Hide Header'}</span>
                </label>
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  iframe HTML
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(`${iframeCode}\n${resizeScript}`, isZh ? '嵌入代码' : 'Embed code')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  <span>{isZh ? '复制全部代码' : 'Copy Snippet'}</span>
                </button>
              </div>
              <textarea
                readOnly
                rows={4}
                value={`${iframeCode}\n${resizeScript}`}
                className="ln-textarea font-mono text-xs"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
