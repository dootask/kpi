import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  KeyRound,
  PenTool,
  Save,
  Send,
  ShieldAlert,
  Stamp,
  XCircle,
} from 'lucide-react'
import {
  declineExternal,
  declineInternal,
  fetchBinaryBlob,
  listSeals,
  requestExternalOTP,
  requestSealGrant,
  saveExternalDraft,
  saveInternalDraft,
  submitExternalSign,
  submitInternalSign,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import {
  renderPdfPages,
  renderTextToPngDataUrl,
  type RenderedPdfPage,
} from '@/lib/pdf-render'
import { SignaturePadModal } from '@/components/SignaturePadModal'
import { AppSelect } from '@/components/AppSelect'
import type { Envelope, EnvelopeField, Recipient, Seal } from '@/lib/types'

interface SigningWorkspaceProps {
  mode: 'internal' | 'external'
  envelope: Envelope
  recipient: Recipient
  externalToken?: string
  embedReadOnly?: boolean
  onBack?: () => void
  onCompleted: (updated?: Envelope) => void
}

interface LocalFieldState {
  valueText: string
  valueBool: boolean
  imageDataUrl: string
  sealId: string
  sealGrantId: string
}

export function SigningWorkspace({
  mode,
  envelope,
  recipient,
  externalToken,
  embedReadOnly = false,
  onBack,
  onCompleted,
}: SigningWorkspaceProps) {
  const { t } = useI18n()
  const [pages, setPages] = useState<RenderedPdfPage[]>([])
  const [loadingPdf, setLoadingPdf] = useState(true)
  const [consent, setConsent] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpDemoHint, setOtpDemoHint] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [sigFieldId, setSigFieldId] = useState<string | null>(null)
  const [seals, setSeals] = useState<Seal[]>([])
  const [selectedSealId, setSelectedSealId] = useState('')
  const [declineOpen, setDeclineOpen] = useState(false)
  const [declineReason, setDeclineReason] = useState('')
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const myFields = useMemo(
    () => (envelope.fields ?? []).filter((f) => f.recipientId === recipient.id),
    [envelope.fields, recipient.id],
  )

  const [values, setValues] = useState<Record<string, LocalFieldState>>(() => {
    const init: Record<string, LocalFieldState> = {}
    for (const f of envelope.fields ?? []) {
      const today = new Date().toISOString().slice(0, 10)
      const defaultTxt =
        f.valueText ||
        f.prefillValue ||
        (f.fieldType === 'date' ? today : f.fieldType === 'name' ? recipient.name : '')
      init[f.id] = {
        valueText: defaultTxt,
        valueBool: Boolean(f.valueBool),
        imageDataUrl: f.imageDataUrl ?? '',
        sealId: f.sealId ?? '',
        sealGrantId: f.sealGrantId ?? '',
      }
    }
    return init
  })

  useBackLayer(Boolean(onBack), () => onBack?.(), { escape: false })

  useEffect(() => {
    let active = true
    setLoadingPdf(true)
    const pdfPath =
      mode === 'external' && externalToken
        ? `/ext/sign/${encodeURIComponent(externalToken)}/pdf`
        : `/envelopes/${envelope.id}/pdf?kind=${envelope.status === 'completed' ? 'final' : 'source'}`
    fetchBinaryBlob(pdfPath, { auth: mode === 'internal' })
      .then((b) => b.arrayBuffer())
      .then((buf) => renderPdfPages(buf, 1.35))
      .then((res) => {
        if (active) setPages(res)
      })
      .catch(() => {
        if (active) void showToast('error', '加载签署 PDF 失败')
      })
      .finally(() => {
        if (active) setLoadingPdf(false)
      })

    if (mode === 'internal' && myFields.some((f) => f.fieldType === 'seal')) {
      listSeals()
        .then((list) => {
          if (!active) return
          setSeals(list)
          if (list[0]) setSelectedSealId(list[0].id)
        })
        .catch(() => {})
    }
    return () => {
      active = false
    }
  }, [envelope.id, envelope.status, mode, externalToken, myFields])

  const approvedGrantForRecipient = (sealId?: string) =>
    (envelope.sealGrants ?? []).find(
      (g) =>
        g.recipientId === recipient.id &&
        g.status === 'approved' &&
        (!sealId || g.sealId === sealId),
    )

  const isFieldFilled = (f: EnvelopeField): boolean => {
    const v = values[f.id]
    if (!v) return false
    switch (f.fieldType) {
      case 'signature':
        return Boolean(v.imageDataUrl)
      case 'seal':
        return Boolean(v.sealGrantId || approvedGrantForRecipient(v.sealId || selectedSealId))
      case 'checkbox':
        return Boolean(v.valueBool)
      default:
        return v.valueText.trim().length > 0
    }
  }

  const requiredFields = myFields.filter((f) => f.required)
  const missingRequired = requiredFields.filter((f) => !isFieldFilled(f))
  const canSign =
    !embedReadOnly &&
    recipient.status === 'pending' &&
    (envelope.status === 'sent' || envelope.status === 'in_progress')

  const jumpToNextRequired = () => {
    const next = missingRequired[0] ?? requiredFields[0]
    if (!next) return
    const el = fieldRefs.current[next.id]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const buildPayloadValues = () =>
    myFields.map((f) => {
      const v = values[f.id] ?? {
        valueText: '',
        valueBool: false,
        imageDataUrl: '',
        sealId: '',
        sealGrantId: '',
      }
      let img = v.imageDataUrl
      // For text/name/date fields, generate high-DPI CJK PNG so Chinese text stamps crisply on PDF
      if (
        (f.fieldType === 'text' || f.fieldType === 'name' || f.fieldType === 'date') &&
        v.valueText.trim()
      ) {
        img = renderTextToPngDataUrl(v.valueText.trim())
      }
      let sealId = v.sealId
      let sealGrantId = v.sealGrantId
      if (f.fieldType === 'seal') {
        const grant = approvedGrantForRecipient(sealId || selectedSealId)
        if (grant) {
          sealId = grant.sealId
          sealGrantId = grant.id
        }
      }
      return {
        fieldId: f.id,
        valueText: v.valueText,
        valueBool: v.valueBool,
        imageDataUrl: img,
        sealId,
        sealGrantId,
      }
    })

  const handleSaveDraft = async () => {
    setSavingDraft(true)
    try {
      const payload = buildPayloadValues()
      if (mode === 'external' && externalToken) {
        await saveExternalDraft(externalToken, payload)
      } else {
        await saveInternalDraft(envelope.id, payload)
      }
      void showToast('success', '已暂存当前填写进度')
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setSavingDraft(false)
    }
  }

  const handleRequestSealApproval = async () => {
    const sid = selectedSealId || seals[0]?.id
    if (!sid) {
      void showToast('warning', '请先在印章管理中配置印章')
      return
    }
    try {
      const grant = await requestSealGrant({
        envelopeId: envelope.id,
        sealId: sid,
        recipientId: recipient.id,
        note: `申请对 ${envelope.envelopeNo} (摘要 ${envelope.sourceSha256.slice(0, 12)}…) 授权用印`,
      })
      void showToast(
        'success',
        grant.status === 'approved'
          ? '保管人已按当前文件摘要直接授权用印'
          : '已向印章保管人发送按摘要用印申请，待审批后可用',
      )
      onCompleted()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    }
  }

  const handleSubmit = async () => {
    if (!consent) {
      void showToast('warning', '请先勾选明示同意电子签署条款')
      return
    }
    if (missingRequired.length > 0) {
      void showToast('warning', `还有 ${missingRequired.length} 项必填字段未完成`)
      jumpToNextRequired()
      return
    }
    setSubmitting(true)
    try {
      const payloadValues = buildPayloadValues()
      let updated: Envelope
      if (mode === 'external' && externalToken) {
        updated = await submitExternalSign(externalToken, {
          consentAccepted: true,
          consentText: t('consentLabel'),
          passcode,
          otpCode,
          values: payloadValues,
        })
      } else {
        updated = await submitInternalSign(envelope.id, {
          consentAccepted: true,
          consentText: t('consentLabel'),
          values: payloadValues,
        })
      }
      void showToast('success', '签署已提交')
      onCompleted(updated)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDecline = async () => {
    if (!declineReason.trim()) {
      void showToast('warning', '请填写拒签原因')
      return
    }
    const ok = await confirmAction({
      title: '确认拒签',
      content: '拒签将立即终止整份签约信封且不可撤销，后续签署人将被阻止继续签署。确认拒签？',
      okType: 'danger',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      if (mode === 'external' && externalToken) {
        await declineExternal(externalToken, declineReason.trim())
        onCompleted()
      } else {
        const updated = await declineInternal(envelope.id, declineReason.trim())
        onCompleted(updated)
      }
      void showToast('info', '已提交拒签')
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setSubmitting(false)
      setDeclineOpen(false)
    }
  }

  const authLabel =
    recipient.authLevel === 'internal_host'
      ? t('authInternal')
      : recipient.authLevel === 'external_otp'
        ? t('authOtp')
        : t('authPasscode')

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Compact Header */}
      <div className="es-header flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t('back')}
            </button>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {envelope.title}
            </h1>
            <p className="truncate text-xs text-[var(--text-3)]">
              {envelope.envelopeNo} · {envelope.pageCount} 页 · 认证级别：{authLabel}
            </p>
          </div>
        </div>
        {canSign && (
          <div className="flex shrink-0 items-center gap-1.5">
            {missingRequired.length > 0 && (
              <button
                type="button"
                onClick={jumpToNextRequired}
                className="es-btn-secondary !h-[var(--capsule-height,30px)] !text-xs"
              >
                <ArrowDown className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                {t('jumpNextRequired')} ({missingRequired.length})
              </button>
            )}
            <button
              type="button"
              disabled={savingDraft}
              onClick={handleSaveDraft}
              className="es-btn-secondary !h-[var(--capsule-height,30px)] !text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('saveDraft')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Embed mode read-only banner */}
      {embedReadOnly && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-4 py-2.5 text-xs text-[var(--info-text)] md:mx-6">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{t('embedReadOnlyNotice')}</span>
          </div>
          <a
            href={window.location.href.replace(/[?&]embed=1/g, '')}
            target="_top"
            rel="noopener noreferrer"
            className="es-btn-primary !h-7 !px-3 !text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('openTopToSign')}
          </a>
        </div>
      )}

      {/* Already Completed / Waiting Banner */}
      {!canSign && !embedReadOnly && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-4 py-2.5 text-xs font-medium text-[var(--primary-text)] md:mx-6">
          <FileCheck2 className="h-4 w-4 shrink-0" />
          {envelope.status === 'completed'
            ? '本文件已完成全部签署与防篡改合成。'
            : recipient.status === 'signed'
              ? '您已完成本轮签署，正在等待其他签署人完成。'
              : recipient.status === 'waiting'
                ? '正在等待前一顺序的签署人完成，完成后将自动开放给您签署。'
                : `当前信封状态：${envelope.status}`}
        </div>
      )}

      {/* Main Scrollable PDF Pages */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 md:px-6">
        <div className="mx-auto flex max-w-[840px] flex-col gap-5">
          {loadingPdf ? (
            <div className="flex h-64 items-center justify-center rounded-2xl bg-[var(--block)] text-sm text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : (
            pages.map((pg) => {
              const pageFields = myFields.filter((f) => f.page === pg.pageNumber)
              return (
                <div
                  key={pg.pageNumber}
                  className="relative overflow-hidden rounded-2xl bg-white shadow-sm"
                >
                  <img
                    src={pg.dataUrl}
                    alt={`Page ${pg.pageNumber}`}
                    className="block h-auto w-full select-none pointer-events-none"
                  />

                  {pageFields.map((f) => {
                    const val = values[f.id]
                    const filled = isFieldFilled(f)
                    const approvedGrant =
                      f.fieldType === 'seal'
                        ? approvedGrantForRecipient(val?.sealId || selectedSealId)
                        : undefined
                    return (
                      <div
                        key={f.id}
                        ref={(el) => {
                          fieldRefs.current[f.id] = el
                        }}
                        style={{
                          left: `${f.x * 100}%`,
                          top: `${f.y * 100}%`,
                          width: `${f.w * 100}%`,
                          height: `${f.h * 100}%`,
                        }}
                        className={`absolute flex items-center justify-center rounded border-2 transition-colors ${
                          filled
                            ? 'border-[#84C56A] bg-[#84C56A]/10'
                            : 'border-[#2F7AE5] bg-[#2F7AE5]/15'
                        }`}
                      >
                        {f.fieldType === 'signature' && (
                          <button
                            type="button"
                            disabled={!canSign}
                            onClick={() => setSigFieldId(f.id)}
                            className="flex h-full w-full items-center justify-center overflow-hidden p-0.5 text-xs font-medium text-[#1F2329]"
                          >
                            {val?.imageDataUrl ? (
                              <img
                                src={val.imageDataUrl}
                                alt="Signature"
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-white/90 px-2 py-0.5 text-[11px] shadow-xs">
                                <PenTool className="h-3 w-3 text-[#347D1A]" />
                                点击签字
                              </span>
                            )}
                          </button>
                        )}

                        {f.fieldType === 'seal' && (
                          <div className="flex h-full w-full flex-col items-center justify-center p-1 text-center text-[11px] text-[#1F2329]">
                            {approvedGrant ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#84C56A]/20 px-2 py-0.5 font-medium text-[#347D1A]">
                                <Stamp className="h-3 w-3" />
                                {approvedGrant.sealName || '已授权印章'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!canSign || mode === 'external'}
                                onClick={handleRequestSealApproval}
                                className="inline-flex items-center gap-1 rounded bg-white/95 px-2 py-1 text-[11px] font-medium text-[#A05E00] shadow-xs"
                              >
                                <Stamp className="h-3 w-3" />
                                {mode === 'external' ? '需内部保管人授权' : t('requestSealGrant')}
                              </button>
                            )}
                          </div>
                        )}

                        {f.fieldType === 'checkbox' && (
                          <input
                            type="checkbox"
                            disabled={!canSign}
                            checked={Boolean(val?.valueBool)}
                            onChange={(e) =>
                              setValues((prev) => ({
                                ...prev,
                                [f.id]: { ...prev[f.id], valueBool: e.target.checked },
                              }))
                            }
                            className="h-5 w-5 cursor-pointer accent-[#84C56A]"
                          />
                        )}

                        {(f.fieldType === 'text' || f.fieldType === 'name' || f.fieldType === 'date') && (
                          <input
                            type={f.fieldType === 'date' ? 'date' : 'text'}
                            disabled={!canSign}
                            maxLength={f.maxLength || 120}
                            value={val?.valueText ?? ''}
                            placeholder={f.label}
                            onChange={(e) =>
                              setValues((prev) => ({
                                ...prev,
                                [f.id]: { ...prev[f.id], valueText: e.target.value },
                              }))
                            }
                            className="h-full w-full bg-white/85 px-1.5 text-xs text-[#1F2329] outline-none"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Bottom Sticky Sign Action Bar */}
      {canSign && (
        <div className="shrink-0 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom,0px))] md:px-6">
          <div className="mx-auto flex max-w-[840px] flex-col gap-3">
            {/* External passcode / OTP gate + optional seal selector */}
            <div className="flex flex-wrap items-center gap-3">
              {mode === 'external' && recipient.hasPasscode && (
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[var(--text-3)]" />
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="请输入发起方另送口令"
                    className="es-input !w-48"
                  />
                </div>
              )}
              {mode === 'external' && recipient.authLevel === 'external_otp' && externalToken && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="6 位验证码"
                    className="es-input !w-36"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const r = await requestExternalOTP(externalToken)
                        setOtpDemoHint(r.demoCode ? `验证码：${r.demoCode}` : '验证码已发送')
                        void showToast('success', '验证码已下发')
                      } catch (err) {
                        void showToast('error', String(err instanceof Error ? err.message : err))
                      }
                    }}
                    className="es-btn-secondary !text-xs"
                  >
                    获取验证码
                  </button>
                  {otpDemoHint && (
                    <span className="text-xs font-mono text-[var(--primary-text)]">{otpDemoHint}</span>
                  )}
                </div>
              )}
              {mode === 'internal' && seals.length > 0 && myFields.some((f) => f.fieldType === 'seal') && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-2)]">选择印章：</span>
                  <div className="w-44">
                    <AppSelect
                      value={selectedSealId}
                      onValueChange={setSelectedSealId}
                      options={seals.map((s) => ({ value: s.id, label: s.name }))}
                    />
                  </div>
                </div>
              )}
            </div>

            {declineOpen && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--danger-soft)] p-3">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                <input
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder={t('declineReasonPrompt')}
                  className="es-input flex-1 !bg-[var(--block)]"
                />
                <button
                  type="button"
                  onClick={() => setDeclineOpen(false)}
                  className="es-btn-secondary"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDecline}
                  className="es-btn-danger"
                >
                  确认拒签
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-xs text-[var(--text-2)]">
                <span className="flex h-5 shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">{t('consentLabel')}</span>
              </label>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setDeclineOpen((v) => !v)}
                  className="es-btn-danger"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {t('declineSign')}
                </button>
                <button
                  type="button"
                  disabled={submitting || !consent}
                  onClick={handleSubmit}
                  className="es-btn-primary"
                >
                  {submitting ? (
                    <CheckCircle2 className="h-3.5 w-3.5 animate-pulse" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {t('submitSign')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <SignaturePadModal
        open={sigFieldId !== null}
        title="手写或上传签名"
        onClose={() => setSigFieldId(null)}
        onConfirm={(dataUrl) => {
          if (sigFieldId) {
            setValues((prev) => ({
              ...prev,
              [sigFieldId]: { ...prev[sigFieldId], imageDataUrl: dataUrl },
            }))
          }
          setSigFieldId(null)
        }}
      />
    </div>
  )
}
