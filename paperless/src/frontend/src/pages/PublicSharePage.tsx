import { useEffect, useRef, useState } from 'react'
import { FileCheck2, KeyRound, ShieldAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { useEmbedResize } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { PublicShareView } from '@/lib/types'

export function PublicSharePage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const sp = new URLSearchParams(window.location.search)
  const isEmbed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1' || isEmbed

  useEmbedResize(rootRef, isEmbed)

  const [view, setView] = useState<PublicShareView | null>(null)
  const [passcode, setPasscode] = useState('')
  const [errMsg, setErrMsg] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    setErrMsg('')
    api
      .getPublicShare(token, isEmbed)
      .then((res) => setView(res))
      .catch((err) => setErrMsg((err as Error).message || t('publicUnavailable')))
      .finally(() => setLoading(false))
  }, [token, isEmbed, t])

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!passcode.trim()) return
    setErrMsg('')
    try {
      const res = await api.verifyPublicShare(token, passcode.trim(), isEmbed)
      setView(res)
    } catch (err) {
      setErrMsg((err as Error).message)
    }
  }

  return (
    <div
      ref={rootRef}
      className={
        isEmbed
          ? 'w-full bg-transparent p-2 text-[var(--text)]'
          : 'mx-auto min-h-full max-w-3xl px-4 py-6 text-[var(--text)]'
      }
    >
      {!hideHeader && (
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563eb] text-white">
            <FileCheck2 className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold">{t('appName')}</div>
            <div className="text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '受控水印证照查验副本'
                : 'Authorized Watermarked Verification Copy'}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : errMsg && !view?.needs_passcode ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] p-10 text-center">
          <ShieldAlert className="h-8 w-8 text-[var(--danger-text)]" />
          <div className="text-sm font-semibold text-[var(--text)]">
            {t('publicUnavailable')}
          </div>
        </div>
      ) : view?.needs_passcode ? (
        <form
          onSubmit={handleVerify}
          className="mx-auto max-w-sm space-y-3 rounded-2xl bg-[var(--block)] p-6"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{t('publicPasscodeTitle')}</span>
          </div>
          <p className="text-xs text-[var(--text-3)]">{view.label}</p>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={t('publicPasscodePlaceholder')}
            className="pl-input"
          />
          {errMsg && (
            <div className="text-xs text-[var(--danger-text)]">{errMsg}</div>
          )}
          <button
            type="submit"
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] text-xs font-medium text-white pl-hover-primary"
          >
            {t('publicVerifyBtn')}
          </button>
        </form>
      ) : view?.document ? (
        <div className="relative overflow-hidden rounded-2xl bg-[var(--block)] p-5">
          {/* Dynamic diagonal watermark */}
          <div className="pl-watermark-overlay" aria-hidden="true">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="-rotate-24 whitespace-nowrap text-xs font-semibold text-[var(--text)]"
              >
                {view.watermark_text}
              </div>
            ))}
          </div>

          <div className="relative z-[1] space-y-4">
            <div className="border-b border-[var(--separator)] pb-3">
              <div className="font-mono text-xs text-[var(--text-3)]">
                {view.document.doc_no} · {view.label}
              </div>
              <h1 className="mt-1 text-base font-bold text-[var(--text)]">
                {view.document.title}
              </h1>
            </div>

            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[var(--text-3)]">
                  {locale === 'zh' ? '证照编号' : 'Certificate No.'}
                </dt>
                <dd className="mt-0.5 font-mono font-medium">
                  {view.document.cert_no || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-3)]">
                  {locale === 'zh' ? '法人主体' : 'Legal Entity'}
                </dt>
                <dd className="mt-0.5 font-medium">
                  {view.document.legal_entity || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-3)]">
                  {locale === 'zh' ? '颁发机关' : 'Issuing Authority'}
                </dt>
                <dd className="mt-0.5">{view.document.issuer || '—'}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-3)]">
                  {locale === 'zh' ? '有效期' : 'Validity'}
                </dt>
                <dd className="mt-0.5 tabular-nums">
                  {view.document.issue_date || '—'} →{' '}
                  {view.document.is_permanent
                    ? t('permanent')
                    : view.document.expiry_date || '—'}
                </dd>
              </div>
            </dl>

            {view.pages && view.pages.length > 0 && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {locale === 'zh' ? '已核验页面摘要' : 'Verified Page Excerpts'}
                </div>
                {view.pages.map((p) => (
                  <div
                    key={p.page_no}
                    className="rounded-xl bg-[var(--fill-subtle)] p-3 text-xs"
                  >
                    <div className="mb-1 font-mono text-[11px] text-[var(--text-3)]">
                      Page {p.page_no} ({p.source})
                    </div>
                    <div className="whitespace-pre-wrap text-[var(--text)]">
                      {p.text_content ||
                        (locale === 'zh'
                          ? '（本页为扫描图像，暂无文本摘录）'
                          : '(Scanned image page without extracted text)')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-[var(--separator)] pt-3 text-[11px] text-[var(--text-3)]">
              {t('publicWatermarkNote')}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
