import { useEffect, useState } from 'react'
import { Copy, Link2, Code2, ShieldCheck } from 'lucide-react'
import QRCode from 'qrcode'
import { Modal } from '@/components/Modal'
import { createShareLink, toggleShareLink } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { formatTimeInZone, useT } from '@/lib/i18n'
import type { ShareLink } from '@/lib/types'

interface ShareLinkModalProps {
  open: boolean
  onClose: () => void
  taskId: string
  orderNo: string
  timezone: string
  existingLinks: ShareLink[]
  onUpdated: () => void
}

export default function ShareLinkModal({
  open,
  onClose,
  taskId,
  orderNo,
  timezone,
  existingLinks,
  onUpdated,
}: ShareLinkModalProps) {
  const { locale } = useT()
  const { theme } = useHost()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [expireHours, setExpireHours] = useState(72)
  const [creating, setCreating] = useState(false)
  const [activeLink, setActiveLink] = useState<ShareLink | null>(null)
  const [qrUrl, setQrUrl] = useState('')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)

  useEffect(() => {
    if (open) {
      setActiveLink(existingLinks[0] ?? null)
      setEmbedTheme(theme)
    }
  }, [open, existingLinks, theme])

  const shareUrl = activeLink
    ? `${window.location.origin}/apps/fieldservice/?share=${encodeURIComponent(activeLink.token)}&lang=${locale}`
    : ''

  const embedUrl = activeLink
    ? `${window.location.origin}/apps/fieldservice/?share=${encodeURIComponent(activeLink.token)}&embed=1&hideHeader=1&theme=${embedTheme}&lang=${locale}`
    : ''

  const iframeCode = embedUrl
    ? `<iframe src="${embedUrl}" style="width:100%;min-height:460px;border:0;background:transparent;color-scheme:${embedTheme}" loading="lazy"></iframe>`
    : ''

  useEffect(() => {
    if (!shareUrl || !open) {
      setQrUrl('')
      return
    }
    let cancelled = false
    QRCode.toDataURL(shareUrl, { width: 168, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [shareUrl, open])

  async function handleCreate(enableNow: boolean) {
    setCreating(true)
    try {
      const link = await createShareLink(taskId, enableNow, expireHours)
      setActiveLink(link)
      onUpdated()
      await showToast(
        'success',
        locale === 'zh'
          ? enableNow
            ? '已创建并启用客户只读分享链接'
            : '已创建默认关闭的分享草稿链接'
          : 'Share link created',
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setCreating(false)
    }
  }

  async function handleToggle(link: ShareLink) {
    try {
      const updated = await toggleShareLink(link.token, !link.enabled)
      setActiveLink(updated)
      onUpdated()
      await showToast(
        'success',
        updated.enabled
          ? locale === 'zh'
            ? '公开只读链接已启用'
            : 'Link enabled'
          : locale === 'zh'
            ? '公开只读链接已关闭'
            : 'Link disabled',
      )
    } catch (e) {
      await showToast('error', String(e))
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      await showToast('success', locale === 'zh' ? '已复制到剪贴板' : 'Copied')
    } catch {
      await showToast('error', locale === 'zh' ? '复制失败' : 'Copy failed')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? `客户受限分享 · ${orderNo}` : `Customer Share · ${orderNo}`}
      subtitle={
        locale === 'zh'
          ? '公开链接默认关闭，严格限定当前工单与报告副本，支持设置有效期'
          : 'Disabled by default; strictly scoped to this order & report copy'
      }
      footer={
        <button type="button" onClick={onClose} className="fs-btn-secondary">
          {locale === 'zh' ? '关闭' : 'Close'}
        </button>
      }
    >
      <div className="space-y-4">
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
            {locale === 'zh' ? '链接与二维码' : 'Link & QR'}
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
            {locale === 'zh' ? '嵌入网站' : 'Embed iframe'}
          </button>
        </div>

        <div className="flex items-start gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <span>
            {locale === 'zh'
              ? '客户仅可查看本单服务进度、签字记录与已签发报告副本，绝不暴露其他站点或内部调度信息。'
              : 'Customers only see this order progress, sign-off records, and issued report copies.'}
          </span>
        </div>

        {!activeLink ? (
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '有效期（小时）' : 'Expires in (hours)'}
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={expireHours}
                onChange={(e) => setExpireHours(Number(e.target.value) || 72)}
                className="fs-input w-24"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreate(false)}
                className="fs-btn-secondary"
              >
                {locale === 'zh' ? '生成链接（默认关闭）' : 'Generate (Disabled)'}
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreate(true)}
                className="fs-btn-primary"
              >
                {locale === 'zh' ? '生成并立即启用' : 'Generate & Enable'}
              </button>
            </div>
          </div>
        ) : tab === 'link' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text)]">
                  {activeLink.enabled
                    ? locale === 'zh'
                      ? '公开访问已启用'
                      : 'Public access enabled'
                    : locale === 'zh'
                      ? '公开访问已关闭（安全默认）'
                      : 'Public access disabled'}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '有效期至：' : 'Expires: '}
                  {formatTimeInZone(activeLink.expiresAt, timezone)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleToggle(activeLink)}
                className={activeLink.enabled ? 'fs-btn-danger' : 'fs-btn-primary'}
              >
                {activeLink.enabled
                  ? locale === 'zh'
                    ? '关闭链接'
                    : 'Disable'
                  : locale === 'zh'
                    ? '启用链接'
                    : 'Enable'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input readOnly value={shareUrl} className="fs-input flex-1 text-xs" />
              <button
                type="button"
                onClick={() => copyText(shareUrl)}
                className="fs-btn-secondary shrink-0"
              >
                <Copy className="h-3.5 w-3.5" />
                {locale === 'zh' ? '复制' : 'Copy'}
              </button>
            </div>

            {qrUrl && (
              <div className="flex flex-col items-center rounded-xl bg-[var(--block-2)] p-4">
                <img
                  src={qrUrl}
                  alt="Share QR Code"
                  className="h-40 w-40 rounded-lg bg-white p-2"
                />
                <span className="mt-2 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '客户扫码即可查看服务报告副本'
                    : 'Scan to view authorized service report copy'}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '嵌入主题：' : 'Embed Theme:'}
              </span>
              <button
                type="button"
                onClick={() => setEmbedTheme('light')}
                className={`rounded-lg px-2.5 py-1 text-xs ${
                  embedTheme === 'light'
                    ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setEmbedTheme('dark')}
                className={`rounded-lg px-2.5 py-1 text-xs ${
                  embedTheme === 'dark'
                    ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                Dark
              </button>
            </div>
            <textarea
              readOnly
              rows={4}
              value={iframeCode}
              className="fs-textarea font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => copyText(iframeCode)}
              className="fs-btn-primary"
            >
              <Copy className="h-3.5 w-3.5" />
              {locale === 'zh' ? '复制嵌入代码' : 'Copy iframe Code'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
