import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, Clock, Copy, Download, Eye, Flame } from 'lucide-react'
import { BrandIcon } from '@/components/BrandIcon'
import { getPublicSnippet, revealPublicSnippet } from '@/lib/api'
import { applyDocumentTheme, copyToClipboard, downloadTextFile, showToast } from '@/lib/dootask'
import { observeEmbedAutoHeight, parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import type { SnippetDetail } from '@/lib/types'

export function PublicSnippetPage({ token }: { token: string }) {
  const { t } = useI18n()
  const embedParams = useMemo(
    () => parseEmbedSearchParams(window.location.search),
    [],
  )
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [snippet, setSnippet] = useState<SnippetDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [revealing, setRevealing] = useState(false)
  const [burnedNow, setBurnedNow] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
    if (embedParams.embed) {
      document.documentElement.classList.add('tb-embed')
    }
  }, [embedParams])

  useEffect(() => {
    if (!embedParams.embed) return
    return observeEmbedAutoHeight(rootRef.current)
  }, [embedParams.embed, snippet, error, loading])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    getPublicSnippet(token)
      .then(({ snippet: data }) => {
        if (!cancelled) setSnippet(data)
      })
      .catch((e) => {
        if (!cancelled) {
          setError(
            (e as Error).message ||
              t('片段不存在、未公开或已过期销毁', 'Snippet not found or expired'),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token, t])

  const handleReveal = async () => {
    setRevealing(true)
    try {
      const { snippet: data, burned } = await revealPublicSnippet(token)
      setSnippet(data)
      if (burned) setBurnedNow(true)
    } catch (e) {
      setError((e as Error).message || t('片段已被销毁或过期', 'Snippet already burned or expired'))
    } finally {
      setRevealing(false)
    }
  }

  const handleCopy = async () => {
    if (!snippet?.content) return
    const ok = await copyToClipboard(snippet.content)
    if (ok) {
      setCopied(true)
      void showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  const lines = useMemo(() => (snippet?.content ? snippet.content.split('\n') : []), [snippet?.content])

  const containerClass = embedParams.embed
    ? 'w-full p-2'
    : 'mx-auto flex min-h-full max-w-4xl flex-col px-4 py-6 sm:px-6 sm:py-10'

  return (
    <div ref={rootRef} className={containerClass}>
      {!embedParams.hideHeader && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandIcon size={28} />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-[var(--text)]">
                {snippet?.title || t('公开代码片段', 'Public Snippet')}
              </div>
              {snippet && (
                <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-[var(--text-3)]">
                  <span className="font-mono uppercase">{snippet.language}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3 w-3" />
                    {t('过期于', 'Expires')} {new Date(snippet.expiresAt).toLocaleString()}
                  </span>
                </div>
              )}
            </div>
          </div>
          {snippet && !snippet.requiresReveal && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white tb-hover-primary"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{t('复制', 'Copy')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    snippet.content,
                    `${snippet.title.replace(/[^\w\u4e00-\u9fff.-]+/g, '_') || 'snippet'}.txt`,
                  )
                }
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] tb-hover-fill"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('下载', 'Download')}</span>
              </button>
            </div>
          )}
        </header>
      )}

      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        {loading ? (
          <div className="px-6 py-16 text-center text-sm text-[var(--text-3)]">
            {t('正在加载片段...', 'Loading snippet...')}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <AlertCircle className="h-8 w-8 text-[var(--danger-text)]" />
            <div className="text-sm font-medium text-[var(--text)]">{error}</div>
            <p className="text-xs text-[var(--text-3)]">
              {t(
                '链接可能已超过有效期、被作者撤销或已被阅后销毁。',
                'The link may have expired, been revoked, or burned after reading.',
              )}
            </p>
          </div>
        ) : snippet?.requiresReveal ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Flame className="h-6 w-6" />
            </span>
            <h2 className="text-base font-semibold text-[var(--text)]">
              {snippet.title}
            </h2>
            <p className="max-w-md text-xs leading-relaxed text-[var(--text-2)]">
              {t(
                '这是一条「阅后即焚」限时片段。点击下方按钮后将显示完整内容，并立即从服务器永久删除。',
                'This is a burn-after-reading snippet. Clicking Reveal will display the content once and permanently destroy it.',
              )}
            </p>
            <button
              type="button"
              disabled={revealing}
              onClick={() => void handleReveal()}
              className="mt-1 inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-5 text-xs font-medium text-white tb-hover-primary disabled:opacity-50"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>
                {revealing
                  ? t('读取中...', 'Revealing...')
                  : t('确认查看内容（查看后销毁）', 'Reveal Content (Burns Immediately)')}
              </span>
            </button>
          </div>
        ) : snippet ? (
          <div>
            {burnedNow && (
              <div className="border-b border-[var(--separator)] bg-[var(--warning-soft)] px-4 py-2 text-xs text-[var(--warning-text)]">
                {t(
                  '该片段已从服务器永久销毁，刷新或关闭页面后将无法再次查看，请及时复制保存。',
                  'This snippet has been permanently destroyed on the server. Copy it now before leaving.',
                )}
              </div>
            )}
            {embedParams.hideHeader && (
              <div className="flex items-center justify-between border-b border-[var(--separator)] px-3.5 py-2 text-xs">
                <span className="font-mono uppercase text-[var(--text-3)]">
                  {snippet.language}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{t('复制', 'Copy')}</span>
                </button>
              </div>
            )}
            <div className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">
              {lines.map((line, i) => (
                <div key={i} className="flex gap-4">
                  <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-4)] select-none">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre text-[var(--text)]">
                    {line || ' '}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
