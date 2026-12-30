import { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Code2, Copy, ExternalLink, Link2 } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { AppSelect } from '@/components/AppSelect'
import { useI18n } from '@/lib/i18n'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicSnippetUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface ShareSnippetTarget {
  title: string
  shareToken: string
  burnAfterRead: boolean
}

export interface ShareSnippetModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  target: ShareSnippetTarget | null
}

export function ShareSnippetModal({
  open,
  onOpenChange,
  target,
}: ShareSnippetModalProps) {
  const { locale, t } = useI18n()
  const display = useFrozenSnapshot(target, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')
  const [hideHeader, setHideHeader] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''

  const publicUrl = useMemo(() => {
    if (!display) return ''
    return buildPublicSnippetUrl(origin, display.shareToken)
  }, [origin, display])

  const iframeCode = useMemo(() => {
    if (!display) return ''
    return buildEmbedIframeCode(origin, display.shareToken, {
      theme: embedTheme,
      lang: embedLang,
      hideHeader,
    })
  }, [origin, display, embedTheme, embedLang, hideHeader])

  useEffect(() => {
    if (!open) return
    setTab('link')
  }, [open])

  useEffect(() => {
    if (!publicUrl) {
      setQrDataUrl('')
      return
    }
    let cancelled = false
    QRCode.toDataURL(publicUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [publicUrl])

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyToClipboard(value)
    if (ok) {
      setCopiedKey(key)
      void showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('分享公开片段', 'Share Public Snippet')}
      description={display?.title}
      maxWidthClass="max-w-lg"
      zIndexClassName="z-[75]"
    >
      {display && (
        <div className="space-y-4">
          {/* 同心圆角双 Tab：外轨 rounded-[12px] p-0.5 + 内项 rounded-[10px] h-[28px] */}
          <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('链接与二维码', 'Link & QR Code')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('嵌入网站', 'Embed Website')}</span>
            </button>
          </div>

          {display.burnAfterRead && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              {t(
                '该片段已启用「阅后即焚」：阅读者打开链接后需点击确认才会展示内容并立即销毁。',
                'Burn-after-read enabled: recipients must click Reveal to view the content once, after which it is permanently destroyed.',
              )}
            </div>
          )}

          {tab === 'link' ? (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('免登录只读链接', 'Public Read-only Link')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={publicUrl}
                    className="tb-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy('url', publicUrl)}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white tb-hover-primary transition-colors"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('复制', 'Copy')}</span>
                  </button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 md:h-8 w-10 md:w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                    title={t('新窗口预览', 'Preview in new tab')}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-[var(--block-2)] py-4">
                  <div className="rounded-xl bg-white p-2.5">
                    <img
                      src={qrDataUrl}
                      alt="Snippet QR Code"
                      className="h-40 w-40"
                    />
                  </div>
                  <span className="text-xs text-[var(--text-3)]">
                    {t('扫码直接查看公开片段', 'Scan to open public snippet')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('主题外观', 'Theme')}
                  </label>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      { value: 'auto', label: t('跟随访客系统', 'Auto') },
                      { value: 'light', label: t('浅色模式', 'Light') },
                      { value: 'dark', label: t('深色模式', 'Dark') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('界面语言', 'Language')}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                    options={[
                      { value: '', label: t('自动识别', 'Auto') },
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)] select-none">
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                <span>
                  {t(
                    '隐藏顶部标题栏（纯代码内容嵌入，自动上报高度）',
                    'Hide header bar (compact code embed with auto-height)',
                  )}
                </span>
              </label>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('iframe 嵌入代码', 'iframe Embed Code')}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCopy('iframe', iframeCode)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[var(--primary-text)] hover:underline"
                  >
                    {copiedKey === 'iframe' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('复制代码', 'Copy Code')}</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={iframeCode}
                  className="tb-textarea font-mono text-xs"
                />
                <p className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '支持父页面监听 postMessage({ type: "dootask:toolbox:resize", height }) 实现高度自适应。'
                    : 'Parent pages can listen for postMessage({ type: "dootask:toolbox:resize", height }) to auto-resize.'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
