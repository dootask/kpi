import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Car,
  CheckCircle2,
  Package,
  Phone,
  Send,
  User,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { QrCodeCanvas } from '@/components/QrCodeCanvas'
import { ApiError, visitorsApi } from '@/lib/api'
import {
  appendEmbedParams,
  buildPublicUrl,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { PublicHostItem, PublicVisitPass } from '@/lib/types'

function defaultExpectedAt(): string {
  const now = new Date()
  now.setHours(now.getHours() + 1, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

export function PublicRegisterPage() {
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
  }, [])

  // iframe 嵌入模式下监听容器高度变化（50ms 防抖），向父窗口上报 dootask:visitors:resize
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

  const [loading, setLoading] = useState(true)
  const [enabled, setEnabled] = useState(true)
  const [hosts, setHosts] = useState<Array<PublicHostItem>>([])
  const [defaultLocation, setDefaultLocation] = useState('')

  // Form fields
  const [visitorName, setVisitorName] = useState('')
  const [visitorPhone, setVisitorPhone] = useState('')
  const [visitorCompany, setVisitorCompany] = useState('')
  const [visitorIdNo, setVisitorIdNo] = useState('')
  const [selectedHostId, setSelectedHostId] = useState('')
  const [manualHostName, setManualHostName] = useState('')
  const [purpose, setPurpose] = useState('')
  const [expectedAt, setExpectedAt] = useState(defaultExpectedAt)
  const [companionCount, setCompanionCount] = useState(1)
  const [plateNumber, setPlateNumber] = useState('')
  const [belongings, setBelongings] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [submitted, setSubmitted] = useState<PublicVisitPass | null>(null)

  useEffect(() => {
    let cancelled = false
    visitorsApi
      .getPublicConfig()
      .then((res) => {
        if (!cancelled) {
          setEnabled(res.publicRegisterEnabled)
          setHosts(res.hosts)
          setDefaultLocation(res.defaultLocation)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    const pickedHost = hosts.find((h) => String(h.userid) === selectedHostId)
    const hostUserid = pickedHost?.userid ?? 0
    const hostName = pickedHost?.nickname || manualHostName.trim()
    const hostDept = pickedHost?.dept || ''

    if (!visitorName.trim() || !visitorPhone.trim() || !expectedAt.trim()) {
      setErrorMsg('请完整填写姓名、手机号与预计到访时间')
      return
    }
    if (!hostUserid && !hostName) {
      setErrorMsg('请选择或填写被访人')
      return
    }

    setSubmitting(true)
    try {
      const res = await visitorsApi.submitPublicRegister({
        visitorName: visitorName.trim(),
        visitorPhone: visitorPhone.trim(),
        visitorCompany: visitorCompany.trim(),
        visitorIdNo: visitorIdNo.trim(),
        purpose: purpose.trim(),
        expectedAt: expectedAt.trim(),
        companionCount,
        plateNumber: plateNumber.trim(),
        belongings: belongings.trim(),
        hostUserid,
        hostName,
        hostDept,
        notes: notes.trim(),
      })
      setSubmitted(res.visit)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '提交失败',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const passPageHref = submitted
    ? appendEmbedParams(
        `/apps/visitors/public/pass/${encodeURIComponent(submitted.passToken)}`,
        embedParams,
      )
    : ''
  const passQrUrl = submitted
    ? buildPublicUrl(
        origin,
        `/public/pass/${encodeURIComponent(submitted.passToken)}`,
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
      <div className={embedParams.embed ? 'w-full' : 'mx-auto max-w-xl'}>
        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : !enabled ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--warning-text)]" />
            <h1 className="text-base font-semibold text-[var(--text)]">
              {t('publicDisabledTitle')}
            </h1>
            <p className="text-xs text-[var(--text-2)]">
              {t('publicDisabledDesc')}
            </p>
          </div>
        ) : submitted ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 sm:p-8 text-center space-y-5">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--brand)]" />
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-[var(--text)]">
                {t('publicRegisterSuccessTitle')}
              </h1>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-2)]">
                {submitted.status === 'approved'
                  ? t('publicRegisterSuccessApproved')
                  : t('publicRegisterSuccessPending')}
              </p>
            </div>

            {submitted.passCode ? (
              <div className="mx-auto flex max-w-xs flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] p-4">
                <QrCodeCanvas value={passQrUrl} size={156} />
                <div className="space-y-0.5">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('passCodeLabel')}
                  </div>
                  <div className="font-mono text-lg font-bold tracking-wider text-[var(--primary-text)] select-all">
                    {submitted.passCode}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex flex-col items-center gap-2.5 pt-1 sm:flex-row sm:justify-center">
              <a
                href={passPageHref}
                className="inline-flex h-10 md:h-9 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary whitespace-nowrap"
              >
                <span>{t('publicViewPassBtn')}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(null)
                  setVisitorName('')
                  setVisitorPhone('')
                  setVisitorCompany('')
                  setPurpose('')
                  setPlateNumber('')
                  setBelongings('')
                  setNotes('')
                }}
                className="inline-flex h-10 md:h-9 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                {t('publicRegisterAnother')}
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[var(--block)] p-5 sm:p-6 space-y-5">
            {!embedParams.hideHeader ? (
              <div className="flex items-start gap-3 border-b border-[var(--separator)] pb-4">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B8A7E] text-white">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 128 128"
                    fill="none"
                    className="h-6 w-6"
                  >
                    <rect
                      x="49"
                      y="16"
                      width="30"
                      height="10"
                      rx="5"
                      fill="#FFFFFF"
                    />
                    <rect
                      x="28"
                      y="30"
                      width="72"
                      height="80"
                      rx="14"
                      fill="#FFFFFF"
                    />
                    <circle cx="53" cy="60" r="9.5" fill="#2B8A7E" />
                    <path
                      d="M38 86C38 77.8 44.5 72.5 53 72.5C61.5 72.5 68 77.8 68 86"
                      fill="#2B8A7E"
                    />
                    <rect
                      x="73"
                      y="54"
                      width="16"
                      height="16"
                      rx="3.5"
                      fill="#2B8A7E"
                    />
                    <rect
                      x="77"
                      y="58"
                      width="8"
                      height="8"
                      rx="1.5"
                      fill="#FFFFFF"
                    />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <h1 className="text-base font-semibold text-[var(--text)]">
                    {t('publicRegisterTitle')}
                  </h1>
                  <p className="mt-0.5 text-xs text-[var(--text-2)]">
                    {t('publicRegisterSubtitle')}
                    {defaultLocation ? ` · ${defaultLocation}` : ''}
                  </p>
                </div>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg ? (
                <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3.5 py-3 text-xs text-[var(--danger-text)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldVisitorName')}{' '}
                    <span className="text-[var(--danger-text)]">*</span>
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      required
                      value={visitorName}
                      onChange={(e) => setVisitorName(e.target.value)}
                      placeholder="请输入您的真实姓名"
                      className="vs-input with-icon"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldVisitorPhone')}{' '}
                    <span className="text-[var(--danger-text)]">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="tel"
                      required
                      value={visitorPhone}
                      onChange={(e) => setVisitorPhone(e.target.value)}
                      placeholder="用于前台核验联系"
                      className="vs-input with-icon"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldVisitorCompany')}
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={visitorCompany}
                      onChange={(e) => setVisitorCompany(e.target.value)}
                      placeholder="所在公司或机构名称"
                      className="vs-input with-icon"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldVisitorIdNo')}
                  </label>
                  <input
                    type="text"
                    value={visitorIdNo}
                    onChange={(e) => setVisitorIdNo(e.target.value)}
                    placeholder="证件号或后四位（选填）"
                    className="vs-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {hosts.length > 0 ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      {t('publicRegisterHostSelect')}{' '}
                      <span className="text-[var(--danger-text)]">*</span>
                    </label>
                    <AppSelect
                      value={selectedHostId}
                      onValueChange={setSelectedHostId}
                      placeholder={t('publicRegisterHostPlaceholder')}
                      options={hosts.map((h) => ({
                        value: String(h.userid),
                        label: h.dept ? `${h.nickname} · ${h.dept}` : h.nickname,
                      }))}
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {hosts.length > 0
                      ? t('publicRegisterHostManual')
                      : `${t('fieldHost')} *`}
                  </label>
                  <input
                    type="text"
                    value={manualHostName}
                    onChange={(e) => setManualHostName(e.target.value)}
                    placeholder="若不在列表中可直接填写姓名"
                    className="vs-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldExpectedAt')}{' '}
                    <span className="text-[var(--danger-text)]">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={expectedAt}
                    onChange={(e) => setExpectedAt(e.target.value)}
                    className="vs-input"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldCompanionCount')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={companionCount}
                    onChange={(e) =>
                      setCompanionCount(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="vs-input tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldPurpose')}
                </label>
                <input
                  type="text"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="如：业务拜访、项目技术交流、设备交付"
                  className="vs-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldPlateNumber')}
                  </label>
                  <div className="relative">
                    <Car className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={plateNumber}
                      onChange={(e) => setPlateNumber(e.target.value)}
                      placeholder="如需进园停车请填写"
                      className="vs-input with-icon"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldBelongings')}
                  </label>
                  <div className="relative">
                    <Package className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={belongings}
                      onChange={(e) => setBelongings(e.target.value)}
                      placeholder="笔记本电脑、样品或测试仪器"
                      className="vs-input with-icon"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldNotes')}
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="其他需提前告知接待人员的说明"
                  className="vs-textarea"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white transition-colors vs-hover-primary disabled:opacity-50"
              >
                <Send className="h-4 w-4 shrink-0" />
                <span>
                  {submitting
                    ? t('publicRegisterSubmitting')
                    : t('publicRegisterSubmit')}
                </span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
