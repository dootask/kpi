import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FileSignature,
  MapPin,
  RefreshCw,
  User,
} from 'lucide-react'
import { QrCodeCanvas } from '@/components/QrCodeCanvas'
import { SignaturePad } from '@/components/SignaturePad'
import { NdaStatusBadge, VisitStatusBadge } from '@/components/StatusBadge'
import { ApiError, visitorsApi } from '@/lib/api'
import { buildPublicUrl, parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { PublicVisitPass } from '@/lib/types'

export function PublicPassPage({ token }: { token: string }) {
  const { t } = useLocale()
  const embedRootRef = useRef<HTMLDivElement | null>(null)
  const [embedParams, setEmbedParams] = useState(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : {
          embed: false,
          hideHeader: false,
          theme: null as 'light' | 'dark' | null,
          lang: null as 'zh' | 'en' | null,
        },
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    const root = document.documentElement
    if (parsed.theme) {
      root.classList.remove('light', 'dark')
      root.classList.add(parsed.theme)
      root.style.colorScheme = parsed.theme
    }
    if (parsed.embed) {
      root.classList.add('vs-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [token])

  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = embedRootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const reportHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0 && next !== lastHeight) {
        lastHeight = next
        window.parent.postMessage(
          { type: 'dootask:visitors:resize', height: next },
          '*',
        )
      }
    }

    const scheduleReport = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportHeight, 50)
    }

    reportHeight()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleReport)
      ro.observe(el)
    }
    window.addEventListener('resize', scheduleReport)
    return () => {
      if (timer) clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', scheduleReport)
    }
  }, [embedParams.embed])

  const [visit, setVisit] = useState<PublicVisitPass | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [sigData, setSigData] = useState('')
  const [signing, setSigning] = useState(false)
  const [signErr, setSignErr] = useState('')

  const loadPass = useCallback(async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await visitorsApi.getPublicPass(token)
      setVisit(res.visit)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : '通行证不存在或已失效',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadPass()
  }, [loadPass])

  const handleSignSubmit = async () => {
    if (!visit || !sigData) return
    setSigning(true)
    setSignErr('')
    try {
      const res = await visitorsApi.signPublicPassNda(
        token,
        sigData,
        visit.visitorName,
      )
      setVisit(res.visit)
      setSigData('')
    } catch (err) {
      setSignErr(err instanceof ApiError ? err.message : '提交签名失败')
    } finally {
      setSigning(false)
    }
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const qrUrl = visit
    ? buildPublicUrl(
        origin,
        `/public/pass/${encodeURIComponent(visit.passToken)}`,
      )
    : ''

  return (
    <div
      ref={embedRootRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 sm:p-3 overflow-x-clip'
          : 'min-h-dvh bg-[var(--canvas)] py-6 px-4 vs-safe-bottom overflow-x-clip'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'mx-auto max-w-lg'}>
        {loading && !visit ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : errorMsg || !visit ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--danger-text)]" />
            <div className="text-base font-semibold text-[var(--text)]">
              {errorMsg || '通行证不存在'}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--block)] p-5 sm:p-6 space-y-5">
              {!embedParams.hideHeader ? (
                <div className="flex items-center justify-between gap-2 border-b border-[var(--separator)] pb-3.5">
                  <div>
                    <h1 className="text-base font-semibold text-[var(--text)]">
                      {t('publicPassTitle')}
                    </h1>
                    <p className="text-xs text-[var(--text-3)]">
                      {visit.visitorName}
                      {visit.visitorCompany ? ` · ${visit.visitorCompany}` : ''}
                    </p>
                  </div>
                  <VisitStatusBadge status={visit.status} />
                </div>
              ) : null}

              {visit.status === 'pending' ? (
                <div className="rounded-2xl bg-[var(--warning-soft)] p-5 text-center space-y-2">
                  <Clock className="mx-auto h-8 w-8 text-[var(--warning-text)]" />
                  <div className="text-sm font-semibold text-[var(--warning-text)]">
                    {t('publicPassWaitingTitle')}
                  </div>
                  <p className="text-xs text-[var(--text-2)]">
                    {t('publicPassWaitingDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadPass()}
                    className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t('publicPassRefreshStatus')}</span>
                  </button>
                </div>
              ) : visit.status === 'rejected' || visit.status === 'cancelled' ? (
                <div className="rounded-2xl bg-[var(--danger-soft)] p-5 text-center space-y-1.5">
                  <AlertCircle className="mx-auto h-8 w-8 text-[var(--danger-text)]" />
                  <div className="text-sm font-semibold text-[var(--danger-text)]">
                    {visit.status === 'rejected'
                      ? t('publicPassRejectedTitle')
                      : t('publicPassCancelledTitle')}
                  </div>
                  {visit.rejectReason ? (
                    <p className="text-xs text-[var(--text-2)]">
                      {visit.rejectReason}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col items-center rounded-2xl bg-[var(--block-2)] p-5 text-center space-y-3">
                  <QrCodeCanvas
                    value={qrUrl}
                    size={188}
                    showDownload
                    downloadName={`visitor-pass-${visit.passCode}.png`}
                  />
                  <div className="space-y-0.5">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('passCodeLabel')}
                    </div>
                    <div className="font-mono text-2xl font-bold tracking-widest text-[var(--primary-text)] select-all">
                      {visit.passCode}
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-2)]">
                    {t('publicPassShowAtGate')}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="flex items-start gap-2">
                  <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <div>
                    <div className="text-[var(--text-3)]">{t('fieldHost')}</div>
                    <div className="font-medium text-[var(--text)]">
                      {visit.hostName}
                      {visit.hostDept ? ` · ${visit.hostDept}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldExpectedAt')}
                    </div>
                    <div className="font-medium text-[var(--text)] tabular-nums">
                      {visit.expectedAt.replace('T', ' ')}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldLocation')}
                    </div>
                    <div className="font-medium text-[var(--text)]">
                      {visit.receptionLocation || '-'}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <FileSignature className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <div>
                    <div className="text-[var(--text-3)]">{t('colNda')}</div>
                    <div className="mt-0.5">
                      <NdaStatusBadge
                        requireNda={visit.requireNda}
                        ndaSigned={visit.ndaSigned}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 入场保密协议（NDA）阅读与手写签名板 */}
            {visit.requireNda &&
            visit.status !== 'rejected' &&
            visit.status !== 'cancelled' ? (
              <div className="rounded-2xl bg-[var(--block)] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                    <FileSignature className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{visit.ndaTitle || t('ndaSectionTitle')}</span>
                  </div>
                  <NdaStatusBadge
                    requireNda={visit.requireNda}
                    ndaSigned={visit.ndaSigned}
                  />
                </div>

                <div className="max-h-48 overflow-y-auto rounded-xl bg-[var(--block-2)] p-3.5 text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                  {visit.ndaContent}
                </div>

                {visit.ndaSigned ? (
                  <div className="space-y-2.5 rounded-xl bg-[var(--primary-soft)] p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--primary-text)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        {t('ndaSigned')} ·{' '}
                        {visit.ndaSignedAt
                          ? visit.ndaSignedAt.slice(0, 19).replace('T', ' ')
                          : ''}
                      </span>
                    </div>
                    {visit.ndaSignatureData ? (
                      <div className="flex items-center justify-center rounded-xl bg-white p-3">
                        <img
                          src={visit.ndaSignatureData}
                          alt="NDA Signature"
                          className="max-h-24 w-auto object-contain"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {signErr ? (
                      <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                        {signErr}
                      </div>
                    ) : null}
                    <SignaturePad onChange={setSigData} height={156} />
                    <button
                      type="button"
                      disabled={!sigData || signing}
                      onClick={handleSignSubmit}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white transition-colors vs-hover-primary disabled:opacity-40"
                    >
                      {signing ? t('saving') : t('ndaSubmitSign')}
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
