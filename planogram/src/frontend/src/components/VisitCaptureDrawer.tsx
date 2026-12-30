import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Send,
  ShieldAlert,
  SquareDashed,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { AuthImage } from '@/components/AuthImage'
import { Drawer } from '@/components/Drawer'
import { PlanogramShelfView } from '@/components/PlanogramShelfView'
import {
  ApiError,
  api,
  loadOfflineDrafts,
  saveOfflineDraft,
  uploadEvidencePhoto,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  DisplayItem,
  OfflineCheckDraft,
  PhotoEvidence,
  PlanVersion,
  Visit,
  VisitCheck,
} from '@/lib/types'

interface VisitCaptureDrawerProps {
  open: boolean
  visitId: string | null
  userId: number
  activePlans: PlanVersion[]
  items: DisplayItem[]
  onClose: () => void
  onChanged: () => void
}

export default function VisitCaptureDrawer({
  open,
  visitId,
  userId,
  activePlans,
  items,
  onClose,
  onChanged,
}: VisitCaptureDrawerProps) {
  const { t } = useI18n()
  const [visit, setVisit] = useState<Visit | null>(null)
  const [draftChecks, setDraftChecks] = useState<OfflineCheckDraft['checks']>([])
  const [selectedSlot, setSelectedSlot] = useState('')
  const [busy, setBusy] = useState(false)
  const [conflict409, setConflict409] = useState<string | null>(null)
  const [exemptionReason, setExemptionReason] = useState('')
  const [reassignTargetPlan, setReassignTargetPlan] = useState('')
  const [reassignReason, setReassignReason] = useState('旧方案已紧急撤回，切换至新标准版重新巡店')
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploadKind, setUploadKind] = useState<'overview' | 'detail'>('detail')

  const displayVisit = useFrozenSnapshot(visit, open)

  const itemsMap = useMemo(() => {
    const m: Record<string, DisplayItem> = {}
    for (const it of items) m[it.id] = it
    return m
  }, [items])

  const loadVisit = async (id: string) => {
    try {
      const v = await api.getVisit(id)
      setVisit(v)
      setConflict409(v.status === 'paused' ? v.pause_reason || t('conflictBannerDesc') : null)
      const offlineMap = loadOfflineDrafts(userId)
      const localDraft = offlineMap[id]
      if (localDraft && !localDraft.synced && localDraft.checks.length > 0) {
        setDraftChecks(localDraft.checks)
      } else {
        setDraftChecks(
          (v.checks || []).map((c) => ({
            slot_key: c.slot_key,
            result: c.result,
            actual_facings: c.actual_facings,
            reason: c.reason,
            photos: c.photos || [],
          })),
        )
      }
      setSelectedSlot((prev) => prev || v.checks?.[0]?.slot_key || '')
      if (activePlans.length > 0 && !reassignTargetPlan) {
        setReassignTargetPlan(activePlans[0].id)
      }
    } catch (e) {
      void showToast('error', (e as Error).message)
    }
  }

  useEffect(() => {
    if (open && visitId) {
      void loadVisit(visitId)
    }
  }, [open, visitId])

  const checksBySlot = useMemo(() => {
    const m: Record<string, VisitCheck> = {}
    for (const c of displayVisit?.checks || []) {
      const draft = draftChecks.find((d) => d.slot_key === c.slot_key)
      m[c.slot_key] = draft
        ? {
            ...c,
            result: draft.result,
            actual_facings: draft.actual_facings,
            reason: draft.reason,
            photos: draft.photos,
          }
        : c
    }
    return m
  }, [displayVisit, draftChecks])

  const currentServerCheck = displayVisit?.checks?.find(
    (c) => c.slot_key === selectedSlot,
  )
  const currentDraft = draftChecks.find((d) => d.slot_key === selectedSlot)
  const editable =
    displayVisit?.status === 'in_progress' || displayVisit?.status === 'assigned'

  const updateCurrentDraft = (
    patch: Partial<OfflineCheckDraft['checks'][number]>,
  ) => {
    setDraftChecks((prev) =>
      prev.map((c) => (c.slot_key === selectedSlot ? { ...c, ...patch } : c)),
    )
  }

  const handleSaveLocalOffline = (synced = false, conflictMsg?: string) => {
    if (!visit) return
    const res = saveOfflineDraft(userId, {
      visit_id: visit.id,
      plan_version_id: visit.plan_version_id,
      saved_at: new Date().toISOString(),
      synced,
      conflict_message: conflictMsg,
      bytes_estimate: 0,
      checks: draftChecks,
    })
    if (!res.ok) {
      void showToast('error', '本机弱网缓存达到 100 MB 上限，请清理已同步项后再暂存')
    } else if (!synced) {
      void showToast('info', '已暂存至本机弱网草稿队列（按当前账号隔离）')
    }
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !visit || !currentDraft) return
    setBusy(true)
    try {
      const uploaded = await uploadEvidencePhoto({
        file,
        storeId: visit.store_id,
        regionId: visit.region_id,
        capturedAt: new Date(file.lastModified || Date.now()).toISOString(),
        capturedSource: 'device_clock',
      })
      const nextPhoto: PhotoEvidence = {
        file_id: uploaded.id,
        kind: uploadKind,
        captured_at: uploaded.captured_at,
        captured_source: uploaded.captured_source,
        exif_policy: uploaded.exif_policy,
        annotations: [],
        download_url: uploaded.download_url,
        original_url: uploaded.original_url,
      }
      updateCurrentDraft({ photos: [...currentDraft.photos, nextPhoto] })
      if (uploaded.quota_warning) {
        void showToast(
          'warning',
          `工作区附件存储已使用 ${uploaded.quota_usage_pct}%，请留意配额`,
        )
      } else {
        void showToast('success', `照片已上传，${t('exifStripped')}`)
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const addQuickAnnotation = (photoIndex: number) => {
    if (!currentDraft) return
    const nextPhotos = currentDraft.photos.map((p, i) => {
      if (i !== photoIndex) return p
      return {
        ...p,
        annotations: [
          ...p.annotations,
          {
            x: 0.15,
            y: 0.25,
            w: 0.45,
            h: 0.35,
            label: `${selectedSlot} 异常区域`,
          },
        ],
      }
    })
    updateCurrentDraft({ photos: nextPhotos })
    void showToast('info', '已添加归一化 [0..1] 缺陷框选标注')
  }

  const handleSyncToServer = async (andSubmit: boolean) => {
    if (!visit) return
    if (andSubmit) {
      const ok = await confirmAction({
        title: t('submitVisit'),
        content:
          '提交巡店单后，服务端将校验所有必查槽位照片完整性（无图必查槽将标为待核验不计通过），确认提交？',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const saved = await api.saveChecks(visit.id, {
        expected_version: visit.version,
        plan_version_id: visit.plan_version_id,
        checks: draftChecks,
      })
      if (andSubmit) {
        const submitted = await api.submitVisit(saved.id, saved.version)
        setVisit(submitted)
        handleSaveLocalOffline(true)
        void showToast(
          'success',
          `巡店单已提交，原始合规率 ${submitted.raw_compliance_pct.toFixed(2)}%`,
        )
      } else {
        setVisit(saved)
        handleSaveLocalOffline(true)
        void showToast('success', '槽位草稿与照片已同步至服务端')
      }
      setConflict409(null)
      onChanged()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict409(err.message)
        handleSaveLocalOffline(false, err.message)
        void showToast('warning', '检测到 409 撤版/版本冲突：已为您保留本机未同步草稿')
      } else {
        void showToast('error', (err as Error).message)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleReviewVisit = async (decision: 'approve' | 'return') => {
    if (!visit) return
    const ok = await confirmAction({
      title: decision === 'approve' ? t('reviewApprove') : t('reviewReturn'),
      content:
        decision === 'approve'
          ? '确认审核通过并针对不符/待核验槽位自动创建陈列整改问题单？'
          : '确认退回门店执行员重新拍照核对？',
      okType: decision === 'approve' ? 'primary' : 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await api.reviewVisit(
        visit.id,
        decision,
        visit.version,
        decision === 'approve' ? '督导审核完成，自动转整改跟进' : '请补拍清晰局部图',
      )
      setVisit(updated)
      void showToast(
        'success',
        decision === 'approve' ? '审核完成，差异已生成整改单' : '已退回门店修改',
      )
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRequestExemption = async () => {
    if (!currentServerCheck || !exemptionReason.trim()) {
      void showToast('warning', '请填写不适用豁免理由')
      return
    }
    setBusy(true)
    try {
      await api.requestExemption(currentServerCheck.id, exemptionReason.trim())
      setExemptionReason('')
      void showToast('success', '豁免申请已提交总部审批（门店不可自批）')
      if (visitId) await loadVisit(visitId)
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleReassign = async () => {
    if (!visit || !reassignTargetPlan || !reassignReason.trim()) return
    const ok = await confirmAction({
      title: t('reassignVisit'),
      content: '确认记录旧任务终结原因，并基于所选新版本创建全新巡店任务？',
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.reassignVisit(visit.id, {
        reason: reassignReason.trim(),
        target_plan_version_id: reassignTargetPlan,
        expected_version: visit.version,
      })
      setVisit(res.new_visit)
      setConflict409(null)
      void showToast('success', '旧任务已终结，已按新标准版创建新巡店任务')
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        displayVisit
          ? `${displayVisit.store_name} · ${displayVisit.fixture_code}`
          : t('tabCapture')
      }
      subtitle={
        displayVisit
          ? `${displayVisit.plan_code} v${displayVisit.plan_version_no} · 原始 ${displayVisit.raw_compliance_pct.toFixed(2)}% / 整改后 ${displayVisit.post_fix_compliance_pct.toFixed(2)}%`
          : undefined
      }
      widthClass="md:max-w-[820px]"
      footer={
        displayVisit ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {editable ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveLocalOffline(false)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  <span>{t('saveOfflineDraft')}</span>
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {editable ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSyncToServer(false)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t('syncNow')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSyncToServer(true)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t('submitVisit')}</span>
                  </button>
                </>
              ) : null}
              {displayVisit.allowed_actions.includes('review_approve') ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReviewVisit('return')}
                    className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                  >
                    {t('reviewReturn')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReviewVisit('approve')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{t('reviewApprove')}</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {displayVisit ? (
        <div className="space-y-5">
          {/* 409 Conflict / Paused Banner (PL-05) */}
          {conflict409 || displayVisit.status === 'paused' ? (
            <div className="space-y-3 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">{t('conflictBannerTitle')}</div>
                  <p className="mt-0.5 opacity-90">
                    {conflict409 || t('conflictBannerDesc')}
                  </p>
                </div>
              </div>
              {displayVisit.allowed_actions.includes('reassign') &&
              activePlans.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 border-t border-[var(--danger)]/20 pt-3 sm:grid-cols-3">
                  <AppSelect
                    value={reassignTargetPlan}
                    onValueChange={setReassignTargetPlan}
                    options={activePlans.map((p) => ({
                      value: p.id,
                      label: `${p.code} v${p.version_no} (${p.name})`,
                    }))}
                  />
                  <input
                    className="pg-input"
                    value={reassignReason}
                    onChange={(e) => setReassignReason(e.target.value)}
                    placeholder="旧任务终结原因"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReassign}
                    className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white"
                  >
                    {t('reassignVisit')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Frozen planogram SVG + slot selector */}
          <PlanogramShelfView
            fixture={displayVisit.fixture}
            placements={displayVisit.plan_version?.placements || []}
            itemsMap={itemsMap}
            selectedSlotKey={selectedSlot}
            onSelectSlot={setSelectedSlot}
            checksBySlot={checksBySlot}
            editable={false}
          />

          {/* Selected slot audit editor */}
          {currentServerCheck && currentDraft ? (
            <div className="space-y-4 border-t border-[var(--separator)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">
                    槽位核对：{currentServerCheck.slot_key} · {currentServerCheck.item_name}
                  </div>
                  <div className="text-xs text-[var(--text-3)]">
                    标准排面：{currentServerCheck.target_facings} ·{' '}
                    {currentServerCheck.required ? '必查槽位（缺图自动标待核验）' : '常规槽位'}
                  </div>
                </div>
                {currentServerCheck.exemption ? (
                  <span className="rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--info-text)]">
                    豁免状态：{currentServerCheck.exemption.status}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    巡检判定
                  </label>
                  <AppSelect
                    disabled={!editable}
                    value={currentDraft.result}
                    onValueChange={(v) =>
                      updateCurrentDraft({
                        result: v as VisitCheck['result'],
                      })
                    }
                    options={[
                      { value: 'pass', label: t('resPass') },
                      { value: 'fail', label: t('resFail') },
                      { value: 'unverified', label: t('resUnverified') },
                      { value: 'not_applicable', label: `${t('resNotApplicable')}（需总部审批）` },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    实测排面
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!editable}
                    className="pg-input"
                    value={currentDraft.actual_facings}
                    onChange={(e) =>
                      updateCurrentDraft({
                        actual_facings: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    差异原因
                  </label>
                  <AppSelect
                    disabled={!editable}
                    value={currentDraft.reason}
                    onValueChange={(v) => updateCurrentDraft({ reason: v })}
                    placeholder="无差异"
                    options={[
                      { value: '', label: '无差异' },
                      { value: 'out_of_stock', label: t('reasonOutOfStock') },
                      { value: 'misplaced', label: t('reasonMisplaced') },
                      { value: 'insufficient_facings', label: t('reasonInsufficientFacings') },
                      { value: 'damaged_material', label: t('reasonDamagedMaterial') },
                    ]}
                  />
                </div>
              </div>

              {/* Photo evidence list & upload */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    现场取证照片（{currentDraft.photos.length}）· {t('exifStripped')}
                  </div>
                  {editable ? (
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handlePhotoUpload}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setUploadKind('overview')
                          fileInputRef.current?.click()
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{t('overviewPhoto')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setUploadKind('detail')
                          fileInputRef.current?.click()
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white pg-hover-primary"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{t('detailPhoto')}</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                {currentDraft.photos.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2.5 text-xs text-[var(--warning-text)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      该槽位暂无照片证据。若为必查槽位，提交后服务端将自动记为「待核验」而不计入通过。
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {currentDraft.photos.map((pho, idx) => (
                      <div
                        key={`${pho.file_id}-${idx}`}
                        className="overflow-hidden rounded-xl bg-[var(--block-2)] p-2.5"
                      >
                        <AuthImage
                          src={pho.download_url}
                          alt={pho.kind}
                          annotations={pho.annotations}
                          className="h-36 w-full rounded-lg object-cover"
                        />
                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                          <span>
                            {pho.kind === 'overview' ? t('overviewPhoto') : t('detailPhoto')} ·{' '}
                            {pho.captured_source || 'device_clock'}
                          </span>
                          {editable ? (
                            <button
                              type="button"
                              onClick={() => addQuickAnnotation(idx)}
                              className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)] hover:underline"
                            >
                              <SquareDashed className="h-3 w-3" />
                              <span>{t('addAnnotation')}</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Request exemption when needed */}
              {!currentServerCheck.exemption ? (
                <div className="flex flex-col gap-2 border-t border-[var(--separator)] pt-3 sm:flex-row">
                  <input
                    className="pg-input flex-1"
                    value={exemptionReason}
                    onChange={(e) => setExemptionReason(e.target.value)}
                    placeholder="如因立柱遮挡或设备改造确属不适用，填写理由提交总部审批…"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRequestExemption}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                  >
                    {t('requestExemption')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  )
}
