import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Code2, Copy, QrCode, ShieldCheck } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useI18n } from '@/lib/i18n'
import { useHost } from '@/lib/dootask'

interface ShareEmbedModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collectionId: string
  collectionName: string
}

export function ShareEmbedModal({
  open,
  onOpenChange,
  collectionId,
  collectionName,
}: ShareEmbedModalProps) {
  const { locale, t } = useI18n()
  const { theme } = useHost()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copied, setCopied] = useState(false)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
  const docUrl = `${origin}${basePath}/?embed=1&collectionId=${encodeURIComponent(collectionId)}&theme=${embedTheme}&lang=${locale}`
  const iframeCode = `<iframe src="${docUrl}" style="width:100%;min-height:480px;border:0;background:transparent;color-scheme:${embedTheme};" allow="clipboard-write" loading="lazy"></iframe>`

  useEffect(() => {
    setEmbedTheme(theme)
  }, [theme])

  useEffect(() => {
    if (!open || !docUrl) return
    QRCode.toDataURL(docUrl, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [open, docUrl])

  const copyText = (txt: string) => {
    void navigator.clipboard?.writeText(txt)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareDocs')}
      description={collectionName}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {locale === 'zh'
              ? '仅限已登录成员查看脱敏只读文档，不暴露可执行环境、转发通道或任何个人敏感值。'
              : 'Login-gated read-only redacted docs only; never exposes live environments or secrets.'}
          </span>
        </div>

        {/* Concentric Segmented Tabs */}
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
            <QrCode className="h-3.5 w-3.5" />
            {locale === 'zh' ? '链接与二维码' : 'Link & QR'}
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
            {locale === 'zh' ? '嵌入代码' : 'Embed iframe'}
          </button>
        </div>

        {tab === 'link' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <input type="text" readOnly value={docUrl} className="al-input font-mono text-xs" />
              <button
                type="button"
                onClick={() => copyText(docUrl)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? t('copied') : t('copy')}
              </button>
            </div>
            {qrDataUrl && (
              <div className="flex flex-col items-center justify-center rounded-xl bg-[var(--block-2)] p-4">
                <img
                  src={qrDataUrl}
                  alt="Read-only API Docs QR"
                  className="h-44 w-44 rounded-lg bg-white p-2"
                />
                <span className="mt-2 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '扫码登录后查看只读接口文档' : 'Scan after sign-in to view read-only API docs'}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-2)]">{locale === 'zh' ? '嵌入主题：' : 'Theme:'}</span>
              {(['light', 'dark'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setEmbedTheme(m)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    embedTheme === m
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <textarea
              rows={4}
              readOnly
              value={iframeCode}
              className="al-textarea font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => copyText(iframeCode)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t('copied') : locale === 'zh' ? '复制嵌入代码' : 'Copy iframe Code'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
