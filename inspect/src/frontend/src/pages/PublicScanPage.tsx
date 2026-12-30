import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import { formatDateTimeShort } from '@/components/InspectBadges'
import {
  fetchPublicScanPoint,
  submitPublicScanApi,
  uploadPublicScanPhoto,
} from '@/lib/api'
import { showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { burnPhotoWatermark } from '@/lib/watermark'
import type { PublicScanPayload, TemplateItem } from '@/lib/types'

interface LocalPhoto {
  fileId: string
  localPreviewUrl: string
  filename: string
}

interface AnswerDraft {
  value: string
  status?: 'normal' | 'abnormal'
  note: string
}

function isNumberAbnormal(item: TemplateItem, rawValue: string): boolean {
  if (item.itemType !== 'number' || rawValue.trim() === '') return false
  const num = Number(rawValue)
  if (!Number.isFinite(num)) return true
  if (item.minValue !== null && num < item.minValue) return true
  if (item.maxValue !== null && num > item.maxValue) return true
  return false
}

export function PublicScanPage({ code }: { code: string }) {
  const { t } = useLocale()
  const { hostUser } = useDooTask()

  const [data, setData] = useState<PublicScanPayload | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [inspectorName, setInspectorName] = useState('')
  const [verifyCode, setVerifyCode] = useState('')
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({})
  const [photos, setPhotos] = useState<Array<LocalPhoto>>([])
  const [remark, setRemark] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [receipt, setReceipt] = useState<{
    recordId: string
    result: 'normal' | 'abnormal'
    abnormalCount: number
    checkedAt: string
    ticketNo?: string
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (hostUser?.nickname && !inspectorName) {
      setInspectorName(hostUser.nickname)
    }
  }, [hostUser?.nickname, inspectorName])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErrorMsg(null)
    void fetchPublicScanPoint(code)
      .then((res) => {
        if (cancelled) return
        setData(res)
        const init: Record<string, AnswerDraft> = {}
        for (const item of res.template.items) {
          init[item.id] = {
            value:
              item.itemType === 'status'
                ? 'normal'
                : item.itemType === 'checkbox'
                  ? 'false'
                  : '',
            note: '',
          }
        }
        setAnswers(init)
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg((err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [code])

  const abnormalCount = useMemo(() => {
    if (!data) return 0
    let count = 0
    for (const item of data.template.items) {
      const d = answers[item.id]
      if (!d) continue
      if (item.itemType === 'status' && d.value === 'abnormal') count += 1
      else if (item.itemType === 'number' && isNumberAbnormal(item, d.value))
        count += 1
      else if (item.itemType === 'checkbox' && d.status === 'abnormal')
        count += 1
      else if (item.itemType === 'text' && d.status === 'abnormal') count += 1
    }
    return count
  }, [data, answers])

  function handleMarkAllNormal() {
    if (!data) return
    setAnswers((prev) => {
      const next: Record<string, AnswerDraft> = { ...prev }
      for (const item of data.template.items) {
        if (item.itemType === 'status') {
          next[item.id] = { ...(next[item.id] ?? { note: '' }), value: 'normal', status: 'normal' }
        } else if (item.itemType === 'checkbox') {
          next[item.id] = { ...(next[item.id] ?? { note: '' }), value: 'true', status: 'normal' }
        } else if (item.itemType === 'number' && !next[item.id]?.value) {
          const prevReading = data.lastNumericReadings[item.id]
          if (prevReading !== undefined) {
            next[item.id] = {
              ...(next[item.id] ?? { note: '' }),
              value: String(prevReading),
            }
          }
        }
      }
      return next
    })
    void showToast('success', '已快速勾选常规检查项为正常')
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !data) return
    if (data.point.requireVerifyCode && !hostUser && !verifyCode.trim()) {
      await showToast('warning', '请先输入设备贴纸上的防伪校验码，再拍摄上传照片')
      return
    }
    setUploading(true)
    try {
      const watermarked = await burnPhotoWatermark(file, {
        pointName: data.point.pointName,
        pointCode: data.point.pointCode,
        inspectorName:
          inspectorName.trim() || hostUser?.nickname || '扫码巡检员',
        tag: '现场巡检留证',
      })
      const localPreviewUrl = URL.createObjectURL(watermarked)
      const res = await uploadPublicScanPhoto(code, watermarked, verifyCode)
      setPhotos((prev) => [
        ...prev,
        {
          fileId: res.fileId,
          localPreviewUrl,
          filename: res.filename,
        },
      ])
      await showToast('success', '水印现场照上传成功')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!data) return
    if (data.point.requireVerifyCode && !hostUser && !verifyCode.trim()) {
      await showToast('warning', '请输入防伪校验码')
      return
    }
    if (
      data.template.requirePhotoOnAbnormal &&
      abnormalCount > 0 &&
      photos.length === 0
    ) {
      await showToast('warning', t('photoRequiredHint'))
      return
    }
    setSubmitting(true)
    try {
      const payloadAnswers = data.template.items.map((item) => {
        const d = answers[item.id] ?? { value: '', note: '' }
        return {
          itemId: item.id,
          value: d.value,
          status: d.status,
          note: d.note,
        }
      })
      const res = await submitPublicScanApi(code, {
        verifyCode: verifyCode.trim(),
        inspectorName: inspectorName.trim() || hostUser?.nickname || '',
        answers: payloadAnswers,
        photos: photos.map((p) => p.fileId),
        remark: remark.trim(),
      })
      setReceipt({
        recordId: res.recordId,
        result: res.result,
        abnormalCount: res.abnormalCount,
        checkedAt: res.checkedAt,
        ticketNo: res.ticketNo,
      })
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--canvas)] px-4 py-6">
        <div className="mx-auto max-w-lg space-y-3">
          <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      </div>
    )
  }

  if (errorMsg || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-4">
        <div className="w-full max-w-md space-y-3 rounded-2xl bg-[var(--block)] p-6 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-[var(--danger-text)]" />
          <h2 className="text-base font-semibold text-[var(--text)]">
            无法加载巡检点位
          </h2>
          <p className="text-sm text-[var(--text-2)]">
            {errorMsg || '二维码无效或已过期'}
          </p>
        </div>
      </div>
    )
  }

  if (receipt) {
    const isAb = receipt.result === 'abnormal'
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-4">
        <div className="w-full max-w-md space-y-4 rounded-2xl bg-[var(--block)] p-6 text-center">
          {isAb ? (
            <AlertTriangle className="mx-auto h-12 w-12 text-[var(--warning-text)]" />
          ) : (
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--brand)]" />
          )}
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--text)]">
              {isAb ? t('scanAbnormalTitle') : t('scanSuccessTitle')}
            </h2>
            <p className="text-xs text-[var(--text-2)]">
              {data.point.pointName}（{data.point.pointCode}）
            </p>
          </div>
          <div className="space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3.5 text-left text-xs text-[var(--text-2)]">
            <div className="flex justify-between">
              <span>打卡时间</span>
              <span className="font-medium text-[var(--text)]">
                {formatDateTimeShort(receipt.checkedAt)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>巡检结果</span>
              <span
                className={`font-semibold ${
                  isAb ? 'text-[var(--danger-text)]' : 'text-[var(--primary-text)]'
                }`}
              >
                {isAb ? `异常（${receipt.abnormalCount} 项）` : '全部正常'}
              </span>
            </div>
            {receipt.ticketNo && (
              <div className="flex justify-between">
                <span>自动生成工单</span>
                <span className="font-semibold text-[var(--danger-text)]">
                  {receipt.ticketNo}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  const { point, template, lastNumericReadings } = data

  return (
    <div className="min-h-screen bg-[var(--canvas)] px-4 py-4 pb-24">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mx-auto max-w-lg space-y-4"
      >
        {/* 顶部点位卡片 */}
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                <ShieldCheck className="h-3 w-3" />
                {point.pointCode} · {t(`freq_${point.frequency}`)}
              </div>
              <h1 className="mt-1.5 text-lg font-bold leading-snug text-[var(--text)]">
                {point.pointName}
              </h1>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                point.lastStatus === 'abnormal'
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : point.lastStatus === 'normal'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
              }`}
            >
              {point.lastStatus === 'abnormal'
                ? '上次异常'
                : point.lastStatus === 'normal'
                  ? '上次正常'
                  : '首次巡检'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {point.area}
              {point.location ? ` · ${point.location}` : ''}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {t('lastChecked')}：{formatDateTimeShort(point.lastCheckedAt)}
            </span>
          </div>

          {point.cooldownRemainingSec > 0 && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs font-medium text-[var(--warning-text)]">
              防重复打卡冷却中：约 {Math.ceil(point.cooldownRemainingSec / 60)}{' '}
              分钟后可再次提交
            </div>
          )}

          {/* 一键全部正常大按钮 */}
          <button
            type="button"
            onClick={handleMarkAllNormal}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-soft)] text-sm font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
          >
            <CheckCheck className="h-4 w-4" />
            {t('allNormalBtn')}
          </button>
        </div>

        {/* 巡检人与防伪校验码 */}
        {(!hostUser || point.requireVerifyCode) && (
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
            {!hostUser && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  巡检人姓名
                </label>
                <input
                  className="ins-input"
                  value={inspectorName}
                  onChange={(e) => setInspectorName(e.target.value)}
                  placeholder={t('inspectorNamePlaceholder')}
                />
              </div>
            )}
            {point.requireVerifyCode && !hostUser && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--warning-text)]">
                  防伪校验码 *
                </label>
                <input
                  className="ins-input"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder={t('verifyCodePlaceholder')}
                  required
                />
              </div>
            )}
          </div>
        )}

        {/* 检查表逐项填报 */}
        <div className="space-y-3">
          <div className="px-1 text-xs font-semibold text-[var(--text-2)]">
            检查表：{template.name}（{template.items.length} 项）
          </div>

          {template.items.map((item, idx) => {
            const draft = answers[item.id] ?? { value: '', note: '' }
            const numAb = isNumberAbnormal(item, draft.value)
            const prevVal = lastNumericReadings[item.id]
            const parsedNum =
              item.itemType === 'number' && draft.value.trim() !== ''
                ? Number(draft.value)
                : NaN
            const delta =
              Number.isFinite(parsedNum) && prevVal !== undefined
                ? Math.round((parsedNum - prevVal) * 100) / 100
                : null

            return (
              <div
                key={item.id}
                className={`space-y-2.5 rounded-2xl bg-[var(--block)] p-4 ${
                  numAb || draft.value === 'abnormal'
                    ? 'ring-1 ring-inset ring-[var(--danger)]'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text)]">
                      {idx + 1}. {item.label}
                      {item.required && (
                        <span className="ml-1 text-[var(--danger-text)]">*</span>
                      )}
                    </div>
                    {item.hint && (
                      <div className="mt-0.5 text-xs text-[var(--text-3)]">
                        {item.hint}
                      </div>
                    )}
                  </div>
                  {numAb && (
                    <span className="shrink-0 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
                      {t('outOfRange')}
                    </span>
                  )}
                </div>

                {item.itemType === 'status' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, value: 'normal', status: 'normal' },
                          }))
                        }
                        className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-medium transition ${
                          draft.value !== 'abnormal'
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        <Check className="h-4 w-4" />
                        {t('statusNormal')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, value: 'abnormal', status: 'abnormal' },
                          }))
                        }
                        className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-medium transition ${
                          draft.value === 'abnormal'
                            ? 'bg-[var(--danger)] text-white'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        <AlertTriangle className="h-4 w-4" />
                        {t('statusAbnormal')}
                      </button>
                    </div>
                    {draft.value === 'abnormal' && (
                      <input
                        className="ins-input"
                        value={draft.note}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, note: e.target.value },
                          }))
                        }
                        placeholder="请简述异常现象（如：异响、漏液、指针偏低）"
                      />
                    )}
                  </div>
                )}

                {item.itemType === 'number' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        className="ins-input flex-1"
                        value={draft.value}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, value: e.target.value },
                          }))
                        }
                        placeholder={`请输入读数${item.unit ? ` (${item.unit})` : ''}`}
                        required={item.required}
                      />
                      {item.unit && (
                        <span className="shrink-0 text-xs font-semibold text-[var(--text-2)]">
                          {item.unit}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                      <span>
                        {t('normalRange')}：{item.minValue ?? '—'} –{' '}
                        {item.maxValue ?? '—'} {item.unit}
                      </span>
                      {prevVal !== undefined && (
                        <span className="font-medium text-[var(--text-2)]">
                          {t('prevReading')} {prevVal}
                          {item.unit}
                          {delta !== null && (
                            <span
                              className={`ml-1.5 font-semibold ${
                                numAb
                                  ? 'text-[var(--danger-text)]'
                                  : 'text-[var(--primary-text)]'
                              }`}
                            >
                              ({t('deltaLabel')} {delta >= 0 ? `+${delta}` : delta}
                              {item.unit})
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {item.itemType === 'checkbox' && (
                  <button
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        [item.id]: {
                          ...draft,
                          value: draft.value === 'true' ? 'false' : 'true',
                          status: 'normal',
                        },
                      }))
                    }
                    className={`flex h-10 w-full items-center gap-2.5 rounded-xl px-3.5 text-sm font-medium transition ${
                      draft.value === 'true'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-md border ${
                        draft.value === 'true'
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--separator)] bg-[var(--block)]'
                      }`}
                    >
                      {draft.value === 'true' && <Check className="h-3.5 w-3.5" />}
                    </span>
                    {draft.value === 'true' ? '已现场确认符合要求' : '点击勾选确认'}
                  </button>
                )}

                {item.itemType === 'text' && (
                  <textarea
                    className="ins-textarea"
                    value={draft.value}
                    onChange={(e) =>
                      setAnswers((prev) => ({
                        ...prev,
                        [item.id]: { ...draft, value: e.target.value },
                      }))
                    }
                    placeholder="填写现场说明..."
                    required={item.required}
                  />
                )}
              </div>
            )
          })}
        </div>

        {/* 真实水印现场照上传 */}
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[var(--text)]">
                现场水印留证照片（{photos.length}）
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('watermarkHint')}
              </div>
            </div>
            {template.requirePhotoOnAbnormal && abnormalCount > 0 && (
              <span className="shrink-0 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
                异常必拍
              </span>
            )}
          </div>

          {template.forceCamera && (
            <div className="rounded-lg bg-[var(--info-soft)] px-3 py-1.5 text-[11px] text-[var(--info-text)]">
              {t('forceCameraHint')}
            </div>
          )}

          {photos.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {photos.map((p) => (
                <div
                  key={p.fileId}
                  className="relative aspect-square overflow-hidden rounded-xl bg-[var(--fill)]"
                >
                  <img
                    src={p.localPreviewUrl}
                    alt={p.filename}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPhotos((prev) =>
                        prev.filter((x) => x.fileId !== p.fileId),
                      )
                    }
                    className="absolute top-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture={template.forceCamera ? 'environment' : undefined}
            onChange={(e) => void handlePhotoSelected(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-subtle)] text-sm font-medium text-[var(--text)] transition ins-hover-fill disabled:opacity-50"
          >
            {uploading ? (
              <Upload className="h-4 w-4 animate-bounce" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            {uploading ? '水印绘制与上传中...' : t('takePhoto')}
          </button>
        </div>

        {/* 整体备注 */}
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            巡检备注
          </label>
          <textarea
            className="ins-textarea"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder={t('remarkPlaceholder')}
          />
        </div>

        {/* 固定底部提交按钮 */}
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--separator)] bg-[var(--block)]/95 px-4 pt-3 pb-[calc(12px+var(--safe-area-bottom,0px))] backdrop-blur">
          <div className="mx-auto flex max-w-lg items-center gap-3">
            <div className="text-xs">
              {abnormalCount > 0 ? (
                <span className="font-semibold text-[var(--danger-text)]">
                  已检出 {abnormalCount} 项异常
                </span>
              ) : (
                <span className="font-medium text-[var(--primary-text)]">
                  当前全部正常
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting || point.cooldownRemainingSec > 0}
              className={`h-11 flex-1 rounded-xl text-sm font-semibold text-white transition disabled:opacity-50 ${
                abnormalCount > 0
                  ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                  : 'bg-[var(--brand)] ins-hover-primary'
              }`}
            >
              {submitting
                ? t('submitting')
                : abnormalCount > 0
                  ? '提交异常并自动派单'
                  : t('submitScan')}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
