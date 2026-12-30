import { useEffect, useState } from 'react'
import { Check, Copy, Link2, Code2 } from 'lucide-react'
import QRCode from 'qrcode'
import { createShareLink } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ShareLink, Submittal } from '@/lib/types'
import { Modal } from '@/components/Modal'

interface Props {
  open: boolean
  onClose: () => void
  submittal: Submittal | null
  existingLinks: ShareLink[]
  onCreated: () => void
}

export default function ShareLinkModal({
  open,
  onClose,
  submittal,
  existingLinks,
  onCreated,
}: Props) {
  const { locale, t } = useI18n()
  const { theme } = useHost()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [recipientLabel, setRecipientLabel] = useState('')
  const [expiresHours, setExpiresHours] = useState(72)
  const [activeToken, setActiveToken] = useState('')
  const [qrUrl, setQrUrl] = useState('')
  const [creating, setCreating] = useState(false)
  const [copied, setCopied] = useState(false)

  const latestActive = existingLinks.find((l) => !l.revoked)
  const token = activeToken || latestActive?.token || ''

  const shareUrl = token
    ? `${window.location.origin}/apps/submittal/?share=${encodeURIComponent(token)}&theme=${theme}&lang=${locale}`
    : ''
  const embedUrl = token
    ? `${window.location.origin}/apps/submittal/?share=${encodeURIComponent(token)}&embed=1&hideHeader=1&theme=${theme}&lang=${locale}`
    : ''
  const iframeSnippet = embedUrl
    ? `<iframe src="${embedUrl}" style="width:100%;min-height:480px;border:0;color-scheme:${theme};" allowtransparency="true"></iframe>`
    : ''

  useEffect(() => {
    if (!shareUrl) {
      setQrUrl('')
      return
    }
    QRCode.toDataURL(shareUrl, { width: 168, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''))
  }, [shareUrl])

  const handleGenerate = async () => {
    if (!submittal) return
    setCreating(true)
    try {
      const link = await createShareLink(submittal.id, {
        revisionId: submittal.currentRevisionId,
        recipientLabel: recipientLabel.trim() || (locale === 'zh' ? '外部受控收件人' : 'External Recipient'),
        expiresHours,
      })
      setActiveToken(link.token)
      onCreated()
      await showToast('success', locale === 'zh' ? '已生成受控外部分享链接' : 'Scoped share link created')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setCreating(false)
    }
  }

  const copyText = async (val: string) => {
    if (!val) return
    try {
      await navigator.clipboard.writeText(val)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
      await showToast('success', locale === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard')
    } catch {
      await showToast('warning', locale === 'zh' ? '请手动复制' : 'Copy manually')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? '受控外部分享与嵌入' : 'Controlled Share & Embed'}
      subtitle={
        submittal
          ? `${submittal.submittalNo} · ${submittal.projectName} (${submittal.currentRevisionCode})`
          : ''
      }
      footer={
        <button type="button" onClick={onClose} className="sub-btn-secondary">
          {t('close')}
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
            {locale === 'zh' ? '嵌入网站' : 'Embed'}
          </button>
        </div>

        <p className="text-xs text-[var(--text-3)]">
          {locale === 'zh'
            ? '公开链接默认关闭，创建后仅允许外部收件人只读查看本项目的当前报审信息，到期自动失效。'
            : 'Public links are disabled by default. External recipients can only view this scoped submittal until expiration.'}
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <input
            className="sub-input sm:col-span-2"
            value={recipientLabel}
            onChange={(e) => setRecipientLabel(e.target.value)}
            placeholder={locale === 'zh' ? '收件单位/人员备注' : 'Recipient label'}
          />
          <input
            type="number"
            min={1}
            max={720}
            className="sub-input"
            value={expiresHours}
            onChange={(e) => setExpiresHours(Number(e.target.value) || 72)}
            placeholder="72h"
          />
        </div>
        <button
          type="button"
          disabled={creating}
          onClick={handleGenerate}
          className="sub-btn-primary w-full"
        >
          {creating
            ? t('loading')
            : locale === 'zh'
              ? '生成新的限时分享链接'
              : 'Generate Expiring Share Link'}
        </button>

        {token && tab === 'link' && (
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-center gap-2">
              <input readOnly className="sub-input flex-1 text-xs" value={shareUrl} />
              <button
                type="button"
                onClick={() => copyText(shareUrl)}
                className="sub-btn-secondary shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            {qrUrl && (
              <div className="flex justify-center pt-1">
                <img
                  src={qrUrl}
                  alt="Share QR"
                  className="h-36 w-36 rounded-xl bg-white p-2"
                />
              </div>
            )}
          </div>
        )}

        {token && tab === 'embed' && (
          <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
            <textarea
              readOnly
              rows={4}
              className="sub-textarea font-mono text-xs"
              value={iframeSnippet}
            />
            <button
              type="button"
              onClick={() => copyText(iframeSnippet)}
              className="sub-btn-secondary w-full"
            >
              <Copy className="h-3.5 w-3.5" />
              {locale === 'zh' ? '复制嵌入代码' : 'Copy iframe snippet'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
