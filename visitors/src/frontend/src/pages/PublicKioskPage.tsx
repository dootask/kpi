import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Car,
  Check,
  CheckCircle2,
  FileSignature,
  Pause,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import { QrCodeCanvas } from '@/components/QrCodeCanvas'
import { SignaturePad } from '@/components/SignaturePad'
import { ApiError, visitorsApi } from '@/lib/api'
import { buildPublicUrl, parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type {
  CompanionDraft,
  PublicHostItem,
  PublicVisitPass,
} from '@/lib/types'

export function PublicKioskPage() {
  const { t, locale } = useLocale()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [loading, setLoading] = useState(true)
  const [kioskEnabled, setKioskEnabled] = useState(true)
  const [requireNda, setRequireNda] = useState(true)
  const [defaultLocation, setDefaultLocation] = useState('')
  const [ndaTitle, setNdaTitle] = useState('')
  const [ndaContent, setNdaContent] = useState('')
  const [hosts, setHosts] = useState<Array<PublicHostItem>>([])
  const [clock, setClock] = useState('')

  // Step 1 form state
  const [visitorName, setVisitorName] = useState('')
  const [visitorPhone, setVisitorPhone] = useState('')
  const [visitorCompany, setVisitorCompany] = useState('')
  const [purpose, setPurpose] = useState('')
  const [plateNumber, setPlateNumber] = useState('')
  const [companions, setCompanions] = useState<Array<CompanionDraft>>([])
  const [hostSearch, setHostSearch] = useState('')
  const [selectedHostId, setSelectedHostId] = useState<number>(0)
  const [manualHostName, setManualHostName] = useState('')

  // Step 2 NDA state
  const [signatureData, setSignatureData] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // Step 3 result & 10s auto-reset countdown
  const [result, setResult] = useState<PublicVisitPass | null>(null)
  const [countdown, setCountdown] = useState(10)
  const [timerPaused, setTimerPaused] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    const root = document.documentElement
    if (parsed.theme) {
      root.classList.remove('light', 'dark')
      root.classList.add(parsed.theme)
      root.style.colorScheme = parsed.theme
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [])

  useEffect(() => {
    const updateClock = () => {
      const d = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      setClock(
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
      )
    }
    updateClock()
    const id = setInterval(updateClock, 15_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    visitorsApi
      .getPublicConfig()
      .then((res) => {
        if (!cancelled) {
          setKioskEnabled(res.kioskEnabled)
          setRequireNda(res.defaultRequireNda)
          setDefaultLocation(res.defaultLocation)
          setNdaTitle(res.ndaTitle)
          setNdaContent(res.ndaContent)
          setHosts(res.hosts)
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

  const resetKiosk = () => {
    setStep(1)
    setVisitorName('')
    setVisitorPhone('')
    setVisitorCompany('')
    setPurpose('')
    setPlateNumber('')
    setCompanions([])
    setHostSearch('')
    setSelectedHostId(0)
    setManualHostName('')
    setSignatureData('')
    setErrorMsg('')
    setResult(null)
    setCountdown(10)
    setTimerPaused(false)
  }

  // 10-second auto-reset countdown on Step 3
  useEffect(() => {
    if (step !== 3 || timerPaused) return
    if (countdown <= 0) {
      resetKiosk()
      return
    }
    const timer = setTimeout(() => {
      setCountdown((c) => c - 1)
    }, 1000)
    return () => clearTimeout(timer)
  }, [step, countdown, timerPaused])

  const filteredHosts = useMemo(() => {
    const q = hostSearch.trim().toLowerCase()
    if (!q) return hosts
    return hosts.filter(
      (h) =>
        h.nickname.toLowerCase().includes(q) ||
        h.dept.toLowerCase().includes(q),
    )
  }, [hosts, hostSearch])

  const selectedHost = hosts.find((h) => h.userid === selectedHostId) ?? null

  const goStep2 = () => {
    setErrorMsg('')
    if (!visitorName.trim() || !visitorPhone.trim()) {
      setErrorMsg(
        locale === 'en'
          ? 'Please enter your name and phone number.'
          : '请先填写访客姓名与联系手机号',
      )
      return
    }
    if (!selectedHost && !manualHostName.trim()) {
      setErrorMsg(
        locale === 'en'
          ? 'Please select or enter your host.'
          : '请选择或输入您要拜访的人员姓名',
      )
      return
    }
    setStep(2)
  }

  const handleSubmit = async () => {
    setErrorMsg('')
    if (requireNda && !signatureData) {
      setErrorMsg(
        locale === 'en'
          ? 'Please sign the confidentiality agreement before submitting.'
          : '请先在下方手写签名板完成签字后再提交',
      )
      return
    }
    setSubmitting(true)
    try {
      const cleanedCompanions = companions
        .map((c) => ({
          name: c.name.trim(),
          phone: c.phone.trim(),
          idNo: c.idNo.trim(),
        }))
        .filter((c) => c.name !== '')

      const res = await visitorsApi.submitKioskRegister({
        visitorName: visitorName.trim(),
        visitorPhone: visitorPhone.trim(),
        visitorCompany: visitorCompany.trim(),
        purpose: purpose.trim(),
        plateNumber: plateNumber.trim(),
        companions: cleanedCompanions,
        companionCount: 1 + cleanedCompanions.length,
        hostUserid: selectedHost?.userid ?? 0,
        hostName: selectedHost?.nickname || manualHostName.trim(),
        hostDept: selectedHost?.dept || '',
        signatureData: signatureData || undefined,
        signerName: visitorName.trim(),
      })
      setResult(res.visit)
      setCountdown(10)
      setTimerPaused(false)
      setStep(3)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '提交登记失败',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const passQrUrl = result
    ? buildPublicUrl(
        origin,
        `/public/pass/${encodeURIComponent(result.passToken)}`,
      )
    : ''

  const stepsMeta = [
    { num: 1 as const, label: t('kioskStep1') },
    { num: 2 as const, label: t('kioskStep2') },
    { num: 3 as const, label: t('kioskStep3') },
  ]

  return (
    <div className="min-h-dvh w-full bg-[var(--canvas)] text-[var(--text)] flex flex-col">
      {/* Kiosk 顶部条 */}
      <header className="shrink-0 px-5 pt-4 pb-3 md:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B8A7E] text-white select-none">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 128 128"
                fill="none"
                className="h-6 w-6"
              >
                <rect x="49" y="16" width="30" height="10" rx="5" fill="#FFFFFF" />
                <rect x="28" y="30" width="72" height="80" rx="14" fill="#FFFFFF" />
                <circle cx="53" cy="60" r="9.5" fill="#2B8A7E" />
                <path
                  d="M38 86C38 77.8 44.5 72.5 53 72.5C61.5 72.5 68 77.8 68 86"
                  fill="#2B8A7E"
                />
                <rect x="73" y="54" width="16" height="16" rx="3.5" fill="#2B8A7E" />
                <rect x="77" y="58" width="8" height="8" rx="1.5" fill="#FFFFFF" />
              </svg>
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold leading-tight text-[var(--text)]">
                {t('kioskTitle')}
              </h1>
              <p className="truncate text-xs text-[var(--text-2)]">
                {defaultLocation ? `${defaultLocation} · ` : ''}
                {t('kioskSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {clock ? (
              <span className="hidden sm:inline-block font-mono text-xs font-medium text-[var(--text-2)] tabular-nums">
                {clock}
              </span>
            ) : null}
            {/* 双语触控切换胶囊 */}
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => setAppLocale('zh')}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                  locale === 'zh'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  locale === 'zh' ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setAppLocale('en')}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                  locale === 'en'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  locale === 'en' ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                EN
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 3 步触控向导指示器 */}
      <div className="shrink-0 px-5 pb-4 md:px-8">
        <div className="mx-auto grid max-w-5xl grid-cols-3 gap-2.5">
          {stepsMeta.map((s) => {
            const done = step > s.num
            const active = step === s.num
            return (
              <div
                key={s.num}
                className={`flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 transition-colors ${
                  active
                    ? 'bg-[var(--block)] ring-2 ring-[var(--brand)] ring-inset'
                    : done
                      ? 'bg-[var(--primary-soft)]'
                      : 'bg-[var(--block)] opacity-65'
                }`}
              >
                <span
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                    done || active
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {done ? <Check className="h-4 w-4" /> : s.num}
                </span>
                <span className="truncate text-xs sm:text-sm font-semibold text-[var(--text)]">
                  {s.label}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* 主操作区 */}
      <main className="flex-1 px-5 pb-8 md:px-8">
        <div className="mx-auto max-w-5xl">
          {loading ? (
            <div className="rounded-2xl bg-[var(--block)] p-16 text-center text-sm text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : !kioskEnabled ? (
            <div className="rounded-2xl bg-[var(--block)] p-12 text-center space-y-2">
              <AlertCircle className="mx-auto h-10 w-10 text-[var(--warning-text)]" />
              <div className="text-base font-semibold text-[var(--text)]">
                {t('kioskDisabledTitle')}
              </div>
              <div className="text-xs text-[var(--text-2)]">
                {t('kioskDisabledDesc')}
              </div>
            </div>
          ) : step === 1 ? (
            <div className="rounded-2xl bg-[var(--block)] p-5 md:p-7 space-y-5">
              {errorMsg ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-text)]">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* 左侧：主访客与团体随行、车牌信息 */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-2)]">
                        {t('fieldVisitorName')}{' '}
                        <span className="text-[var(--danger-text)]">*</span>
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                        <input
                          type="text"
                          value={visitorName}
                          onChange={(e) => setVisitorName(e.target.value)}
                          placeholder={locale === 'en' ? 'Full name' : '请输入您的姓名'}
                          className="vs-input !h-12 !rounded-xl !text-base pl-10"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-2)]">
                        {t('fieldVisitorPhone')}{' '}
                        <span className="text-[var(--danger-text)]">*</span>
                      </label>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                        <input
                          type="tel"
                          value={visitorPhone}
                          onChange={(e) => setVisitorPhone(e.target.value)}
                          placeholder="13800138000"
                          className="vs-input !h-12 !rounded-xl !text-base pl-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-2)]">
                        {t('fieldVisitorCompany')}
                      </label>
                      <div className="relative">
                        <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                        <input
                          type="text"
                          value={visitorCompany}
                          onChange={(e) => setVisitorCompany(e.target.value)}
                          placeholder={
                            locale === 'en' ? 'Company / Organization' : '所在公司或单位名称'
                          }
                          className="vs-input !h-12 !rounded-xl !text-base pl-10"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-2)]">
                        {t('fieldPlateNumber')}
                      </label>
                      <div className="relative">
                        <Car className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                        <input
                          type="text"
                          value={plateNumber}
                          onChange={(e) => setPlateNumber(e.target.value)}
                          placeholder="沪A·D86219"
                          className="vs-input !h-12 !rounded-xl !text-base pl-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text-2)]">
                      {t('fieldPurpose')}
                    </label>
                    <input
                      type="text"
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      placeholder={
                        locale === 'en'
                          ? 'Business meeting / Technical review / Delivery'
                          : '商务洽谈 / 项目交流 / 设备维护'
                      }
                      className="vs-input !h-12 !rounded-xl !text-base"
                    />
                  </div>

                  {/* 团体随行人员快录区 */}
                  <div className="rounded-2xl bg-[var(--block-2)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-[var(--primary-text)]" />
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {t('companionsSectionTitle')} ({1 + companions.length}{' '}
                          {t('peopleUnit')})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCompanions((prev) => [
                            ...prev,
                            { name: '', phone: '', idNo: '' },
                          ])
                        }
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('companionAddBtn')}</span>
                      </button>
                    </div>

                    {companions.length > 0 ? (
                      <div className="space-y-2">
                        {companions.map((c, idx) => (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
                          >
                            <input
                              type="text"
                              value={c.name}
                              onChange={(e) =>
                                setCompanions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, name: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder={t('companionNamePlaceholder')}
                              className="vs-input !h-10 !bg-[var(--block)] flex-1"
                            />
                            <input
                              type="tel"
                              value={c.phone}
                              onChange={(e) =>
                                setCompanions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, phone: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder={t('companionPhonePlaceholder')}
                              className="vs-input !h-10 !bg-[var(--block)] flex-1"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCompanions((prev) =>
                                  prev.filter((_, i) => i !== idx),
                                )
                              }
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger-text)]"
                              aria-label={t('delete')}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* 右侧：搜索选择被访人大按钮卡片 */}
                <div className="flex flex-col space-y-3 rounded-2xl bg-[var(--block-2)] p-4 lg:col-span-5">
                  <label className="text-xs font-semibold text-[var(--text-2)]">
                    {t('publicRegisterHostSelect')}{' '}
                    <span className="text-[var(--danger-text)]">*</span>
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder={t('kioskHostSearchPlaceholder')}
                      className="vs-input !h-11 !rounded-xl !bg-[var(--block)] pl-10"
                    />
                  </div>

                  <div className="grid max-h-[220px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-1">
                    {filteredHosts.map((h) => {
                      const active = selectedHostId === h.userid
                      return (
                        <button
                          key={h.userid}
                          type="button"
                          onClick={() => {
                            setSelectedHostId(h.userid)
                            setManualHostName('')
                          }}
                          className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                            active
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-2 ring-[var(--brand)] ring-inset'
                              : 'bg-[var(--block)] text-[var(--text)] vs-hover-block'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">
                              {h.nickname}
                            </div>
                            {h.dept ? (
                              <div className="truncate text-xs text-[var(--text-3)]">
                                {h.dept}
                              </div>
                            ) : null}
                          </div>
                          {active ? (
                            <Check className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>

                  <div className="pt-1 space-y-1.5 border-t border-[var(--separator)]">
                    <label className="text-[11px] font-medium text-[var(--text-3)]">
                      {t('publicRegisterHostManual')}
                    </label>
                    <input
                      type="text"
                      value={manualHostName}
                      onChange={(e) => {
                        setManualHostName(e.target.value)
                        if (e.target.value.trim()) setSelectedHostId(0)
                      }}
                      placeholder={
                        locale === 'en' ? 'Enter host name' : '直接输入被访人姓名'
                      }
                      className="vs-input !h-11 !rounded-xl !bg-[var(--block)]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={goStep2}
                  className="inline-flex h-13 min-w-[220px] items-center justify-center gap-2 rounded-2xl bg-[var(--brand)] px-6 text-base font-semibold text-white transition-colors vs-hover-primary"
                >
                  <span>{t('kioskNextStep')}</span>
                  <ArrowRight className="h-5 w-5 shrink-0" />
                </button>
              </div>
            </div>
          ) : step === 2 ? (
            <div className="rounded-2xl bg-[var(--block)] p-5 md:p-7 space-y-5">
              {errorMsg ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-text)]">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              <div className="flex items-center gap-2.5">
                <FileSignature className="h-5 w-5 text-[var(--primary-text)]" />
                <h2 className="text-base font-bold text-[var(--text)]">
                  {ndaTitle || t('ndaSectionTitle')}
                </h2>
              </div>

              <div className="max-h-48 overflow-y-auto rounded-2xl bg-[var(--block-2)] p-4 text-sm leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                {ndaContent}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t('ndaSignHint')}（{visitorName}）
                </div>
                <SignaturePad onChange={setSignatureData} height={200} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('')
                    setStep(1)
                  }}
                  className="inline-flex h-12 items-center gap-2 rounded-2xl bg-[var(--fill-button)] px-5 text-sm font-semibold text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span>{t('kioskPrevStep')}</span>
                </button>

                <button
                  type="button"
                  disabled={submitting || (requireNda && !signatureData)}
                  onClick={() => void handleSubmit()}
                  className="inline-flex h-13 min-w-[240px] items-center justify-center gap-2 rounded-2xl bg-[var(--brand)] px-6 text-base font-semibold text-white transition-colors vs-hover-primary disabled:opacity-45"
                >
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>
                    {submitting
                      ? t('publicRegisterSubmitting')
                      : t('kioskSubmitBtn')}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--block)] p-6 md:p-10 text-center space-y-6">
              <CheckCircle2 className="mx-auto h-14 w-14 text-[var(--brand)]" />
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-[var(--text)]">
                  {result?.status === 'approved'
                    ? t('kioskDoneApprovedTitle')
                    : t('kioskDonePendingTitle')}
                </h2>
                <p className="mx-auto max-w-lg text-sm text-[var(--text-2)]">
                  {t('kioskDoneHint')}
                </p>
              </div>

              {result ? (
                <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl bg-[var(--block-2)] p-6">
                  {result.passCode ? (
                    <>
                      <QrCodeCanvas value={passQrUrl} size={184} />
                      <div className="space-y-1">
                        <div className="text-xs text-[var(--text-3)]">
                          {t('passCodeLabel')}
                        </div>
                        <div className="font-mono text-2xl font-bold tracking-widest text-[var(--primary-text)]">
                          {result.passCode}
                        </div>
                      </div>
                    </>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                    <span>
                      <strong>{result.visitorName}</strong>
                      {result.companionCount > 1
                        ? ` (${result.companionCount}${t('peopleUnit')})`
                        : ''}
                    </span>
                    <span>
                      {t('fieldHost')}：{result.hostName}
                    </span>
                    {result.plateNumber ? <span>{result.plateNumber}</span> : null}
                  </div>
                </div>
              ) : null}

              <div className="space-y-3">
                <div className="text-sm font-medium text-[var(--text-2)] tabular-nums">
                  {t('kioskAutoResetPrefix')}{' '}
                  <strong className="text-base text-[var(--primary-text)]">
                    {countdown}
                  </strong>{' '}
                  {t('kioskAutoResetSuffix')}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setTimerPaused((p) => !p)}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)]"
                  >
                    <Pause className="h-4 w-4 shrink-0" />
                    <span>{timerPaused ? '继续倒计时' : t('kioskPauseResetBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetKiosk}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-6 text-sm font-semibold text-white vs-hover-primary"
                  >
                    <RotateCcw className="h-4 w-4 shrink-0" />
                    <span>{t('kioskResetNowBtn')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
