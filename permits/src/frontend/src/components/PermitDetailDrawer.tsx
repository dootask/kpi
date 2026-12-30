import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Flame,
  History,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
  Wind,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  PermitStatusBadge,
  PermitTypeIcon,
  RiskBadge,
  UserAvatar,
} from '@/components/PermitBadges'
import { UserPicker } from '@/components/UserPicker'
import {
  activatePermit,
  closePermit,
  extendPermit,
  fetchAuditPack,
  handoverPermit,
  issuePermit,
  recordGasTest,
  resumePermit,
  revokePermit,
  riskReviewPermit,
  signPermit,
  submitPermit,
  suspendPermit,
  uploadPermitAttachment,
  upsertIsolation,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  createHostTaskSafe,
  showToast,
} from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import {
  ENERGY_LABELS,
  ISO_STATUS_LABELS,
  ROLE_LABELS,
  formatTimeRangeShort,
  formatUtcToLocal,
  useLocale,
} from '@/lib/i18n'
import type { MeInfo, PermitDetail } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

export type DetailTab = 'overview' | 'risks' | 'loto' | 'gas' | 'print' | 'audit'

interface PermitDetailDrawerProps {
  open: boolean
  detail: PermitDetail | null
  me: MeInfo | null
  initialTab?: DetailTab
  highlightIsolationId?: string
  onClose: () => void
  onUpdated: (next: PermitDetail) => void
  onSelectVersion: (id: string) => void
}

export default function PermitDetailDrawer({
  open,
  detail,
  me,
  initialTab = 'overview',
  highlightIsolationId = '',
  onClose,
  onUpdated,
  onSelectVersion,
}: PermitDetailDrawerProps) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  // Freeze display content during exit transition; always show current detail when open
  const frozen = useFrozenSnapshot(detail, open)

  const [tab, setTab] = useState<DetailTab>('overview')
  const [busy, setBusy] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')

  // Inline forms state
  const [signRole, setSignRole] = useState('safety_officer')
  const [signComment, setSignComment] = useState('')
  const [newHazardDesc, setNewHazardDesc] = useState('')
  const [newControlTitle, setNewControlTitle] = useState('')
  const [isoTag, setIsoTag] = useState('')
  const [isoEnergy, setIsoEnergy] = useState('electrical')
  const [isoMethod, setIsoMethod] = useState('分闸断电上锁挂牌（LOTO）')
  const [isoLockNo, setIsoLockNo] = useState('')
  const [gasO2, setGasO2] = useState('20.8')
  const [gasLel, setGasLel] = useState('0.0')
  const [gasH2s, setGasH2s] = useState('0.0')
  const [gasCo, setGasCo] = useState('1.0')
  const [gasDetector, setGasDetector] = useState('MSA-ALTAIR-4XR-09')
  const [gasValidUntil, setGasValidUntil] = useState('')
  const [suspendReason, setSuspendReason] = useState('')
  const [reconfirmNote, setReconfirmNote] = useState('')
  const [extendEndAt, setExtendEndAt] = useState('')
  const [extendReason, setExtendReason] = useState('')
  const [handoverType, setHandoverType] = useState<'shift_handover' | 'personnel_change'>('shift_handover')
  const [handoverRole, setHandoverRole] = useState('guardian')
  const [handoverTarget, setHandoverTarget] = useState({ userid: 0, name: '' })
  const [handoverSummary, setHandoverSummary] = useState('')
  const [closePeople, setClosePeople] = useState(true)
  const [closeTools, setCloseTools] = useState(true)
  const [recordResidual, setRecordResidual] = useState(false)
  const [residualNote, setResidualNote] = useState('')
  const [revokeReason, setRevokeReason] = useState('')
  const [actionPanel, setActionPanel] = useState<
    '' | 'suspend' | 'resume' | 'extend' | 'handover' | 'close' | 'revoke'
  >('')

  const permit = frozen?.permit

  // Generate real QR code for verifyCode
  useEffect(() => {
    if (!permit?.verifyCode) {
      setQrDataUrl('')
      return
    }
    const verifyUrl = `${window.location.origin}/apps/permits/?verify=${encodeURIComponent(permit.verifyCode)}`
    QRCode.toDataURL(verifyUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''))
  }, [permit?.verifyCode])

  // Sync sensible defaults when opening a new permit
  useEffect(() => {
    if (open && detail) {
      setTab(initialTab)
      setActionPanel('')
      setGasValidUntil(detail.permit.plannedEndAt.slice(0, 16))
      setExtendEndAt(detail.permit.maxValidUntil.slice(0, 16))
      if (detail.missingRoles.length > 0) {
        setSignRole(detail.missingRoles[0])
      }
    }
  }, [open, detail?.permit.id, initialTab])

  // Scroll highlighted LOTO point into view when deep-linked
  useEffect(() => {
    if (!open || tab !== 'loto' || !highlightIsolationId) return
    const timer = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-isolation-id="${CSS.escape(highlightIsolationId)}"]`,
      )
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, 120)
    return () => clearTimeout(timer)
  }, [open, tab, highlightIsolationId])

  // Reset tab after complete unmount
  useEffect(() => {
    if (!rendered) {
      setTab('overview')
      setActionPanel('')
    }
  }, [rendered])

  if (!rendered || !frozen || !permit) return null

  const readOnly = !permit.isLatest
  const isTerminal =
    permit.status === 'closed' ||
    permit.status === 'expired' ||
    permit.status === 'revoked'

  async function runAction(
    fn: () => Promise<PermitDetail>,
    successMsg: string,
  ) {
    setBusy(true)
    try {
      const next = await fn()
      onUpdated(next)
      setActionPanel('')
      await showToast('success', successMsg)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('操作失败', 'Action failed'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleIssue() {
    const ok = await confirmAction({
      title: t('确认正式签发作业许可？', 'Confirm Permit Issuance?'),
      content: t(
        `即将正式签发 ${permit!.permitNo}（${permit!.areaName} · ${permit!.permitTypeName}）。签发后将锁定风险控制清单并允许现场激活开工。`,
        `Officially issue ${permit!.permitNo} (${permit!.areaName}). This locks risk controls and authorizes on-site activation.`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    await runAction(
      () => issuePermit(permit!.id, {}, `issue-${permit!.id}-${permit!.revisionLock}`),
      t('作业许可已正式签发', 'Permit officially issued'),
    )
  }

  async function handleActivate() {
    const ok = await confirmAction({
      title: t('确认现场激活开工？', 'Confirm On-Site Activation?'),
      content: t(
        '请确认 PPE 佩戴齐全、现场天气与环境达标、隔离点与气体检测有效。',
        'Confirm PPE, weather/site conditions, LOTO isolations, and gas tests are verified.',
      ),
    })
    if (!ok) return
    await runAction(
      () => activatePermit(permit!.id, { ppeChecked: true, weatherOk: true }),
      t('许可已激活，进入作业中状态', 'Permit activated'),
    )
  }

  async function handleSuspendSubmit() {
    if (!suspendReason.trim()) {
      await showToast('warning', t('请填写暂停原因', 'Enter suspension reason'))
      return
    }
    const ok = await confirmAction({
      title: t('确认暂停作业许可？', 'Suspend Active Permit?'),
      content: t(
        `暂停原因：${suspendReason.trim()}。若暂停超过 ${frozen!.permitType.suspendReconfirmMinutes} 分钟，复工前必须重新安全确认。`,
        `Reason: ${suspendReason.trim()}. Suspensions over ${frozen!.permitType.suspendReconfirmMinutes} min require reconfirmation.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    await runAction(
      () => suspendPermit(permit!.id, { reason: suspendReason.trim() }),
      t('已暂停作业许可', 'Permit suspended'),
    )
    setSuspendReason('')
  }

  async function handleResumeSubmit() {
    const ok = await confirmAction({
      title: t('确认恢复作业？', 'Resume Work Permit?'),
      content: t(
        '请确认现场风险、通风与气体检测已重新复核合格。',
        'Confirm hazards, ventilation, and gas readings have been re-verified.',
      ),
    })
    if (!ok) return
    await runAction(
      () =>
        resumePermit(permit!.id, {
          reconfirmed: true,
          reconfirmNote: reconfirmNote.trim() || '现场安全与气体检测复核通过',
        }),
      t('许可已复核恢复作业', 'Permit resumed'),
    )
    setReconfirmNote('')
  }

  async function handleExtendSubmit() {
    if (!extendEndAt || !extendReason.trim()) {
      await showToast(
        'warning',
        t('请填写延期结束时间与原因', 'Enter new end time and reason'),
      )
      return
    }
    const ok = await confirmAction({
      title: t('确认办理版本化延期？', 'Confirm Versioned Extension?'),
      content: t(
        '延期将生成新版本许可（V+1），当前版本自动转为只读存档。',
        'Extending creates a new permit version (V+1) and freezes the current version read-only.',
      ),
    })
    if (!ok) return
    const iso = extendEndAt.endsWith('Z')
      ? extendEndAt
      : new Date(extendEndAt).toISOString()
    await runAction(
      () =>
        extendPermit(
          permit!.id,
          { newEndAt: iso, reason: extendReason.trim() },
          `ext-${permit!.id}-${Date.now()}`,
        ),
      t('延期成功，已生成新版本许可', 'Extended to new permit version'),
    )
    setExtendReason('')
  }

  async function handleHandoverSubmit() {
    if (!handoverSummary.trim()) {
      await showToast('warning', t('请填写交接/变更说明', 'Enter handover summary'))
      return
    }
    if (handoverType === 'personnel_change' && !handoverTarget.name.trim()) {
      await showToast('warning', t('请选择接替人员', 'Select replacement member'))
      return
    }
    await runAction(
      () =>
        handoverPermit(permit!.id, {
          handoverType,
          roleChanged: handoverRole,
          toUserId: handoverTarget.userid,
          toUserName: handoverTarget.name,
          summary: handoverSummary.trim(),
        }),
      handoverType === 'personnel_change'
        ? t('已完成人员替换并生成新版本许可', 'Personnel replaced; new version created')
        : t('已记录班组交接日志', 'Shift handover logged'),
    )
    setHandoverSummary('')
  }

  async function handleCloseSubmit() {
    const unremovedCount = frozen!.isolations.filter(
      (i) => i.status !== 'removed',
    ).length
    const ok = await confirmAction({
      title: t('确认关闭归档作业许可？', 'Close and Archive Permit?'),
      content:
        unremovedCount > 0
          ? t(
              `仍有 ${unremovedCount} 个隔离点未拆除，将以遗留风险记录方式关闭归档。`,
              `${unremovedCount} isolation point(s) remain unremoved and will be logged as residual risk.`,
            )
          : t(
              '确认所有作业人员、工器具已清点撤离且隔离点已拆除恢复，关闭后不可再次修改。',
              'Confirm personnel, tools, and isolations are cleared. Closed permits are immutable.',
            ),
      okType: unremovedCount > 0 ? 'warning' : 'primary',
    })
    if (!ok) return
    await runAction(
      () =>
        closePermit(
          permit!.id,
          {
            peopleCleared: closePeople,
            toolsCleared: closeTools,
            recordResidualRisk: recordResidual,
            residualRiskNote: residualNote.trim(),
          },
          `close-${permit!.id}-${permit!.revisionLock}`,
        ),
      t('作业许可已关闭归档', 'Permit closed and archived'),
    )
  }

  async function handleRevokeSubmit() {
    if (!revokeReason.trim()) {
      await showToast('warning', t('请填写作废原因', 'Enter revocation reason'))
      return
    }
    const ok = await confirmAction({
      title: t('确认立即作废该作业许可？', 'Revoke Permit Immediately?'),
      content: t(
        `作废 ${permit!.permitNo} 后现场必须立即停止作业，此操作不可撤销。`,
        `Revoking ${permit!.permitNo} halts work immediately and cannot be undone.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    await runAction(
      () => revokePermit(permit!.id, { reason: revokeReason.trim() }),
      t('作业许可已作废', 'Permit revoked'),
    )
    setRevokeReason('')
  }

  async function handleExportAuditPack() {
    try {
      const pack = await fetchAuditPack(permit!.id)
      const blob = new Blob([JSON.stringify(pack, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${permit!.permitNo}_audit_pack.json`
      a.click()
      URL.revokeObjectURL(url)
      await showToast('success', t('已导出审计归档包', 'Audit pack exported'))
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('导出失败', 'Export failed'),
      )
    }
  }

  async function handleCreateFollowupTask() {
    const ok = await createHostTaskSafe({
      title: `[${permit!.permitNo}] ${permit!.title}`,
      lines: [
        `区域：${permit!.projectName} · ${permit!.areaName}`,
        `类型：${permit!.permitTypeName} | 状态：${permit!.status}`,
        `时间窗：${formatTimeRangeShort(permit!.plannedStartAt, permit!.plannedEndAt, permit!.timezone)}`,
        `监护人：${permit!.guardianName} | 安全员：${permit!.safetyOfficerName}`,
      ],
      owners: [permit!.safetyOfficerId, permit!.guardianId].filter((n) => n > 0),
    })
    if (!ok) {
      await showToast(
        'info',
        t('当前为独立预览模式，请在工作台宿主页创建任务', 'Task creation requires workspace host'),
      )
    }
  }

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: t('联签与流转', 'Workflow') },
    { id: 'risks', label: t('风险控制', 'Risks') },
    { id: 'loto', label: t(`隔离 (${frozen.isolations.length})`, `LOTO (${frozen.isolations.length})`) },
    { id: 'gas', label: t(`气测 (${frozen.gasTests.length})`, `Gas (${frozen.gasTests.length})`) },
    { id: 'print', label: t('核验与打印', 'QR & Print') },
    { id: 'audit', label: t('审计记录', 'Audit') },
  ]

  return (
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-z={zIndex}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ptw-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="ptw-drawer-panel relative z-10 flex h-full w-full max-w-[780px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        data-state={state}
      >
        {/* Header: close button strictly on left */}
        <div className="ptw-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ptw-hover-fill transition-colors"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="truncate text-[15px] font-semibold text-[var(--text)] tabular-nums">
                {permit.permitNo}
              </span>
              <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-[var(--fill)] px-1.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                V{permit.version}
              </span>
              <PermitStatusBadge status={permit.status} />
              <RiskBadge risk={permit.riskLevel} />
            </div>
            <p className="truncate text-xs text-[var(--text-3)]">
              {permit.projectName} · {permit.areaName} ·{' '}
              {locale === 'zh' ? permit.permitTypeName : permit.permitTypeNameEn}
            </p>
          </div>
        </div>

        {/* Concentric rounded segmented sub-tabs */}
        <div className="shrink-0 px-4 pb-2 md:px-5">
          <div className="flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 ptw-no-scrollbar">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] shrink-0 items-center justify-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Scrollable body — single surface bg-[var(--block)], flat sections separated cleanly */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 md:px-5 space-y-4">
          {readOnly && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <div className="flex items-center gap-2">
                <Lock className="size-4 shrink-0" />
                <span>
                  {t(
                    `历史版本（V${permit.version}）仅支持只读查阅，请切换至最新版本执行操作。`,
                    `Historical version (V${permit.version}) is read-only. Switch to latest version to take action.`,
                  )}
                </span>
              </div>
              {frozen.versions[0] && (
                <button
                  type="button"
                  onClick={() => onSelectVersion(frozen.versions[0].id)}
                  className="shrink-0 rounded-lg bg-[var(--block)] px-2.5 py-1 font-medium text-[var(--text)]"
                >
                  {t(`切至 V${frozen.versions[0].version}`, `Open V${frozen.versions[0].version}`)}
                </button>
              )}
            </div>
          )}

          {frozen.conflicts.length > 0 && !permit.conflictWaived && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {t(
                  `检测到同区域互斥作业冲突：${frozen.conflicts.map((c) => c.permitNo).join('、')}`,
                  `Area-time conflict detected with: ${frozen.conflicts.map((c) => c.permitNo).join(', ')}`,
                )}
              </span>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-4">
              {/* Summary grid */}
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {permit.title}
                </h3>
                {permit.description && (
                  <p className="text-xs leading-relaxed text-[var(--text-2)]">
                    {permit.description}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs md:grid-cols-4">
                <div>
                  <div className="text-[var(--text-3)]">{t('有效时间窗', 'Valid Window')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)] tabular-nums">
                    {formatTimeRangeShort(
                      permit.plannedStartAt,
                      permit.plannedEndAt,
                      permit.timezone,
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('最长延期上限', 'Max Validity')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)] tabular-nums">
                    {formatUtcToLocal(permit.maxValidUntil, permit.timezone)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('设备 / 班组', 'Equipment / Team')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)] truncate">
                    {permit.equipmentName || '—'} · {permit.workTeam || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('资质与应急', 'Qualification / Emergency')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)] truncate tabular-nums">
                    {permit.qualificationNo || '—'} · {permit.emergencyContact} {permit.emergencyPhone}
                  </div>
                </div>
              </div>

              {/* Key roles & sign-off checklist */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <UserCheck className="size-4 text-[var(--primary-text)]" />
                    <span>
                      {t('多角色联签状态', 'Multi-Role Sign-Off')} (
                      {permit.signedRoleCount}/{frozen.permitType.requiredRoles.length})
                    </span>
                  </div>
                  {frozen.missingRoles.length > 0 && (
                    <span className="text-xs text-[var(--warning-text)]">
                      {t('缺签：', 'Missing: ')}
                      {frozen.missingRoles
                        .map((r) => ROLE_LABELS[r]?.[locale] ?? r)
                        .join('、')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {frozen.permitType.requiredRoles.map((role) => {
                    const sig = frozen.signatures.find(
                      (s) => s.role === role && s.decision === 'approved',
                    )
                    const assigneeName =
                      role === 'applicant'
                        ? permit.applicantName
                        : role === 'guardian'
                          ? permit.guardianName
                          : role === 'site_lead'
                            ? permit.siteLeadName
                            : permit.safetyOfficerName
                    const assigneeId =
                      role === 'applicant'
                        ? permit.applicantId
                        : role === 'guardian'
                          ? permit.guardianId
                          : role === 'site_lead'
                            ? permit.siteLeadId
                            : permit.safetyOfficerId
                    return (
                      <div
                        key={role}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] text-[var(--text-3)]">
                            {ROLE_LABELS[role]?.[locale] ?? role}
                          </div>
                          <div className="mt-1">
                            <UserAvatar
                              userid={sig ? sig.signerId : assigneeId}
                              name={sig ? sig.signerName : assigneeName || '—'}
                              size={20}
                              clickable
                            />
                          </div>
                        </div>
                        {sig ? (
                          <div className="text-right">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                              <Check className="size-3" />
                              {t('已签', 'Signed')}
                            </span>
                            <div className="mt-0.5 text-[10px] text-[var(--text-3)] tabular-nums">
                              {formatUtcToLocal(sig.signedAt, permit.timezone).slice(5)}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                            {t('待联签', 'Pending')}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Quick Sign Form when pre-issue */}
                {!readOnly &&
                  (permit.status === 'draft' ||
                    permit.status === 'submitted' ||
                    permit.status === 'risk_review' ||
                    permit.status === 'awaiting_signoff') && (
                    <div className="flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:flex-row sm:items-center">
                      <div className="w-full sm:w-36 shrink-0">
                        <AppSelect
                          value={signRole}
                          onValueChange={setSignRole}
                          options={frozen.permitType.requiredRoles.map((r) => ({
                            value: r,
                            label: ROLE_LABELS[r]?.[locale] ?? r,
                          }))}
                        />
                      </div>
                      <input
                        type="text"
                        value={signComment}
                        onChange={(e) => setSignComment(e.target.value)}
                        placeholder={t('现场联签核验意见…', 'On-site sign-off comment…')}
                        className="ptw-input flex-1"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              signPermit(permit.id, {
                                role: signRole,
                                decision: 'approved',
                                onSiteVerified: true,
                                comment: signComment.trim() || '现场确认合格',
                              }),
                            t('联签已记录', 'Signature recorded'),
                          )
                        }
                        className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-3.5" />
                        <span>{t('现场签字批准', 'Sign & Approve')}</span>
                      </button>
                    </div>
                  )}
              </div>

              {/* Version chain switcher */}
              {frozen.versions.length > 1 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('版本链（延期/人员替换自动派生）', 'Version History')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {frozen.versions.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onSelectVersion(v.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                          v.id === permit.id
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)] ptw-hover-fill'
                        }`}
                      >
                        <span>
                          V{v.version} {v.isLatest ? t('最新', 'Latest') : t('只读', 'Read-only')}
                        </span>
                        {v.supersedeReason && (
                          <span className="text-[10px] opacity-75">
                            ({v.supersedeReason})
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Contextual sub-action panels */}
              {actionPanel === 'suspend' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--warning-soft)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--warning-text)]">
                    {t('暂停作业许可', 'Suspend Permit')}
                  </div>
                  <input
                    type="text"
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                    placeholder={t(
                      '填写暂停原因（如风机异响、雷雨预警、工艺变更）',
                      'Reason for suspension',
                    )}
                    className="ptw-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--block)] px-3 py-1.5 text-xs text-[var(--text-2)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSuspendSubmit()}
                      className="rounded-lg bg-[var(--warning)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('确认暂停', 'Confirm Suspend')}
                    </button>
                  </div>
                </div>
              )}

              {actionPanel === 'resume' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--primary-soft)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--primary-text)]">
                    {t(
                      '复工前重新确认（暂停超 2 小时强制复核）',
                      'Pre-Resume Reconfirmation (>2h threshold)',
                    )}
                  </div>
                  <input
                    type="text"
                    value={reconfirmNote}
                    onChange={(e) => setReconfirmNote(e.target.value)}
                    placeholder={t(
                      '填写现场通风、气体复测与隔离复核结果',
                      'Enter re-verification summary',
                    )}
                    className="ptw-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--block)] px-3 py-1.5 text-xs text-[var(--text-2)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResumeSubmit()}
                      className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('确认复核并复工', 'Reconfirm & Resume')}
                    </button>
                  </div>
                </div>
              )}

              {actionPanel === 'extend' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t(
                      `办理许可延期（上限：${formatUtcToLocal(permit.maxValidUntil, permit.timezone)}）`,
                      `Extend Permit (Max: ${formatUtcToLocal(permit.maxValidUntil, permit.timezone)})`,
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="datetime-local"
                      value={extendEndAt}
                      onChange={(e) => setExtendEndAt(e.target.value)}
                      className="ptw-input"
                    />
                    <input
                      type="text"
                      value={extendReason}
                      onChange={(e) => setExtendReason(e.target.value)}
                      placeholder={t('填写延期理由', 'Extension reason')}
                      className="ptw-input"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--fill-button)] px-3 py-1.5 text-xs text-[var(--text)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExtendSubmit()}
                      className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('生成延期新版本', 'Create Extended Version')}
                    </button>
                  </div>
                </div>
              )}

              {actionPanel === 'handover' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('班组交接 / 人员替换', 'Shift Handover / Personnel Replacement')}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <AppSelect
                      value={handoverType}
                      onValueChange={(v) =>
                        setHandoverType(
                          v === 'personnel_change' ? 'personnel_change' : 'shift_handover',
                        )
                      }
                      options={[
                        { value: 'shift_handover', label: t('班组交接记录', 'Shift Handover') },
                        {
                          value: 'personnel_change',
                          label: t('人员替换（自动生成新版本）', 'Personnel Change (New Version)'),
                        },
                      ]}
                    />
                    {handoverType === 'personnel_change' && (
                      <AppSelect
                        value={handoverRole}
                        onValueChange={setHandoverRole}
                        options={[
                          { value: 'guardian', label: t('替换监护人', 'Guardian') },
                          { value: 'site_lead', label: t('替换施工负责人', 'Site Lead') },
                          { value: 'safety_officer', label: t('替换安全员', 'Safety Officer') },
                        ]}
                      />
                    )}
                  </div>
                  {handoverType === 'personnel_change' && (
                    <UserPicker
                      userid={handoverTarget.userid}
                      name={handoverTarget.name}
                      placeholder={t('选择接替人员', 'Select replacement')}
                      onChange={setHandoverTarget}
                    />
                  )}
                  <input
                    type="text"
                    value={handoverSummary}
                    onChange={(e) => setHandoverSummary(e.target.value)}
                    placeholder={t('填写交接内容与未尽安全事项', 'Handover summary & open items')}
                    className="ptw-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--fill-button)] px-3 py-1.5 text-xs text-[var(--text)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleHandoverSubmit()}
                      className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('提交交接', 'Save Handover')}
                    </button>
                  </div>
                </div>
              )}

              {actionPanel === 'close' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('完工清点与关闭归档', 'Clearance & Permit Closure')}
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={closePeople}
                        onChange={(e) => setClosePeople(e.target.checked)}
                        className="size-4 accent-[var(--brand)]"
                      />
                      <span>{t('作业人员全部清点撤离', 'All personnel cleared')}</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={closeTools}
                        onChange={(e) => setCloseTools(e.target.checked)}
                        className="size-4 accent-[var(--brand)]"
                      />
                      <span>{t('工器具与火源全部清点', 'Tools & ignition sources cleared')}</span>
                    </label>
                  </div>
                  {frozen.isolations.some((i) => i.status !== 'removed') && (
                    <div className="space-y-2 rounded-lg bg-[var(--warning-soft)] p-2.5 text-xs">
                      <label className="flex items-start gap-2 cursor-pointer text-[var(--warning-text)]">
                        <span className="flex h-5 items-center">
                          <input
                            type="checkbox"
                            checked={recordResidual}
                            onChange={(e) => setRecordResidual(e.target.checked)}
                            className="size-4 accent-[var(--brand)]"
                          />
                        </span>
                        <span className="leading-5">
                          {t(
                            `尚有 ${frozen.isolations.filter((i) => i.status !== 'removed').length} 个隔离点未拆除，将其转为遗留风险记录并归档`,
                            `${frozen.isolations.filter((i) => i.status !== 'removed').length} unremoved isolation(s): convert to residual risk record`,
                          )}
                        </span>
                      </label>
                      {recordResidual && (
                        <input
                          type="text"
                          value={residualNote}
                          onChange={(e) => setResidualNote(e.target.value)}
                          placeholder={t(
                            '填写遗留风险隔离状态与后续责任班组（必填）',
                            'Enter residual risk handling note (required)',
                          )}
                          className="ptw-input"
                        />
                      )}
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--fill-button)] px-3 py-1.5 text-xs text-[var(--text)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCloseSubmit()}
                      className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('确认关闭归档', 'Close Permit')}
                    </button>
                  </div>
                </div>
              )}

              {actionPanel === 'revoke' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--danger-soft)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--danger-text)]">
                    {t('作废作业许可', 'Revoke Permit')}
                  </div>
                  <input
                    type="text"
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    placeholder={t('填写强制作废原因（必填）', 'Enter revocation reason')}
                    className="ptw-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPanel('')}
                      className="rounded-lg bg-[var(--block)] px-3 py-1.5 text-xs text-[var(--text-2)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRevokeSubmit()}
                      className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('确认作废', 'Confirm Revoke')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'risks' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {t('辨识风险清单', 'Identified Hazards')} ({frozen.hazards.length})
                  </h4>
                </div>
                <div className="space-y-1.5">
                  {frozen.hazards.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-start justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[var(--text-3)] mr-2">
                          {h.code}
                        </span>
                        <span className="text-[var(--text)]">{h.description}</span>
                      </div>
                      <RiskBadge risk={h.severity} />
                    </div>
                  ))}
                </div>
                {!readOnly && !isTerminal && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newHazardDesc}
                      onChange={(e) => setNewHazardDesc(e.target.value)}
                      placeholder={t('补充新的风险辨识项…', 'Add hazard description…')}
                      className="ptw-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={busy || !newHazardDesc.trim()}
                      onClick={() => {
                        const desc = newHazardDesc.trim()
                        setNewHazardDesc('')
                        void runAction(
                          () =>
                            riskReviewPermit(permit.id, {
                              addHazard: {
                                code: `HZ-0${frozen.hazards.length + 1}`,
                                description: desc,
                                severity: 'high',
                              },
                            }),
                          t('已添加风险项', 'Hazard added'),
                        )
                      }}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{t('添加', 'Add')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {t('必需安全控制措施', 'Mandatory Controls')} (
                    {permit.controlCompletedCount}/{permit.controlRequiredCount})
                  </h4>
                  {!readOnly && !isTerminal && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () =>
                            riskReviewPermit(permit.id, {
                              completeAllControls: true,
                              advanceToSignoff: true,
                            }),
                          t('全部控制项已核验完成', 'All controls verified'),
                        )
                      }
                      className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      {t('全部勾选核验', 'Verify All')}
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {frozen.controls.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-start gap-2.5 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs cursor-pointer"
                    >
                      <span className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          checked={c.completed}
                          disabled={readOnly || isTerminal || busy}
                          onChange={(e) =>
                            void runAction(
                              () =>
                                riskReviewPermit(permit.id, {
                                  controls: [
                                    { id: c.id, completed: e.target.checked },
                                  ],
                                }),
                              t('已更新控制措施状态', 'Control updated'),
                            )
                          }
                          className="size-4 accent-[var(--brand)]"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`leading-5 ${
                            c.completed
                              ? 'text-[var(--text)]'
                              : 'text-[var(--text)] font-medium'
                          }`}
                        >
                          {c.title}
                        </div>
                        {c.verifiedByName && (
                          <div className="text-[11px] text-[var(--text-3)]">
                            {t('核验人', 'Verified by')}: {c.verifiedByName} ·{' '}
                            {formatUtcToLocal(c.verifiedAt, permit.timezone)}
                          </div>
                        )}
                      </div>
                    </label>
                  ))}
                </div>
                {!readOnly && !isTerminal && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newControlTitle}
                      onChange={(e) => setNewControlTitle(e.target.value)}
                      placeholder={t('补充新的安全控制措施…', 'Add control item…')}
                      className="ptw-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={busy || !newControlTitle.trim()}
                      onClick={() => {
                        const ct = newControlTitle.trim()
                        setNewControlTitle('')
                        void runAction(
                          () =>
                            riskReviewPermit(permit.id, {
                              addControl: { title: ct, required: true },
                            }),
                          t('已添加控制措施', 'Control added'),
                        )
                      }}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{t('添加', 'Add')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'loto' && (
            <div className="space-y-4">
              {/* Conservation bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                  <Lock className="size-4 text-[var(--primary-text)]" />
                  <span>
                    {t('隔离点守恒校验', 'LOTO Conservation')}:{' '}
                    <span className="tabular-nums">
                      planned({frozen.isolationConservation.planned}) = pending(
                      {frozen.isolationConservation.pending}) + verified(
                      {frozen.isolationConservation.verified}) + failed(
                      {frozen.isolationConservation.failed}) + removed(
                      {frozen.isolationConservation.removed})
                    </span>
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                  <Check className="size-3" />
                  {frozen.isolationConservation.conserved
                    ? t('守恒一致', 'Conserved')
                    : t('异常', 'Mismatch')}
                </span>
              </div>

              <div className="space-y-2">
                {frozen.isolations.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('暂无隔离挂牌点位', 'No isolation points registered')}
                  </p>
                ) : (
                  frozen.isolations.map((iso) => (
                    <div
                      key={iso.id}
                      data-isolation-id={iso.id}
                      className={`rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-2 transition-shadow ${
                        highlightIsolationId === iso.id
                          ? 'ring-1 ring-[var(--brand)]'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono font-semibold text-[var(--text)]">
                            {iso.pointNo}
                          </span>
                          <span className="font-medium text-[var(--text)] truncate">
                            {iso.equipmentTag}
                          </span>
                          <span className="text-[var(--text-3)]">
                            {ENERGY_LABELS[iso.energyType]?.[locale] ?? iso.energyType}
                          </span>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            iso.status === 'verified'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : iso.status === 'removed'
                                ? 'bg-[var(--fill)] text-[var(--text-2)]'
                                : iso.status === 'failed'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                  : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          }`}
                        >
                          {ISO_STATUS_LABELS[iso.status]?.[locale] ?? iso.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)]">
                        <span>{t('方式', 'Method')}: {iso.isolationMethod}</span>
                        <span className="tabular-nums">
                          {t('挂牌号', 'Lock Tag')}: {iso.lockTagNo}
                        </span>
                        {iso.verifiedByName && (
                          <span>
                            {t('核验人', 'Verified')}: {iso.verifiedByName}
                          </span>
                        )}
                        {iso.residualRiskRecorded && (
                          <span className="text-[var(--warning-text)] font-medium">
                            {t('遗留风险', 'Residual Risk')}: {iso.residualRiskNote}
                          </span>
                        )}
                      </div>
                      {!readOnly && !isTerminal && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {iso.status !== 'verified' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    upsertIsolation(permit.id, {
                                      id: iso.id,
                                      status: 'verified',
                                    }),
                                  t(`${iso.pointNo} 已完成零能量核验`, `${iso.pointNo} verified`),
                                )
                              }
                              className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)]"
                            >
                              {t('零能量核验', 'Verify Zero Energy')}
                            </button>
                          )}
                          {iso.status !== 'removed' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    upsertIsolation(permit.id, {
                                      id: iso.id,
                                      status: 'removed',
                                    }),
                                  t(`${iso.pointNo} 已拆除恢复`, `${iso.pointNo} removed`),
                                )
                              }
                              className="rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]"
                            >
                              {t('拆除挂牌', 'Remove Lock')}
                            </button>
                          )}
                          {iso.status !== 'failed' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    upsertIsolation(permit.id, {
                                      id: iso.id,
                                      status: 'failed',
                                    }),
                                  t(`${iso.pointNo} 已标记隔离异常`, `${iso.pointNo} marked failed`),
                                )
                              }
                              className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--danger-text)]"
                            >
                              {t('标记失败', 'Mark Failed')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {!readOnly && !isTerminal && (
                <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('新增隔离挂牌点位', 'Add Isolation Point')}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={isoTag}
                      onChange={(e) => setIsoTag(e.target.value)}
                      placeholder={t('设备/阀门位号（如 B1-AP3 空开）', 'Equipment / Valve tag')}
                      className="ptw-input"
                    />
                    <AppSelect
                      value={isoEnergy}
                      onValueChange={setIsoEnergy}
                      options={Object.entries(ENERGY_LABELS).map(([k, v]) => ({
                        value: k,
                        label: v[locale],
                      }))}
                    />
                    <input
                      type="text"
                      value={isoMethod}
                      onChange={(e) => setIsoMethod(e.target.value)}
                      placeholder={t('隔离方式', 'Isolation method')}
                      className="ptw-input"
                    />
                    <input
                      type="text"
                      value={isoLockNo}
                      onChange={(e) => setIsoLockNo(e.target.value)}
                      placeholder={t('锁具/挂牌编号（如 LOTO-B1-210）', 'Lock tag no.')}
                      className="ptw-input"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy || !isoTag.trim()}
                      onClick={() => {
                        const tag = isoTag.trim()
                        setIsoTag('')
                        void runAction(
                          () =>
                            upsertIsolation(permit.id, {
                              equipmentTag: tag,
                              energyType: isoEnergy,
                              isolationMethod: isoMethod.trim(),
                              lockTagNo: isoLockNo.trim(),
                              status: 'planned',
                            }),
                          t('已登记隔离点位', 'Isolation point added'),
                        )
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary disabled:opacity-50"
                    >
                      <Plus className="size-3.5" />
                      <span>{t('登记隔离点', 'Add Isolation')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'gas' && (
            <div className="space-y-4">
              <div className="space-y-2">
                {frozen.gasTests.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('暂无气体检测记录', 'No gas tests recorded')}
                  </p>
                ) : (
                  frozen.gasTests.map((gt) => (
                    <div
                      key={gt.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                          <Wind className="size-4 text-[var(--primary-text)]" />
                          <span className="tabular-nums">
                            {formatUtcToLocal(gt.testedAt, permit.timezone)}
                          </span>
                          <span className="text-[var(--text-3)]">· {gt.detectorNo}</span>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            gt.result === 'pass'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          }`}
                        >
                          {gt.result === 'pass'
                            ? t('合格 PASS', 'PASS')
                            : t('超标 FAIL', 'FAIL')}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 tabular-nums">
                        <div className="rounded-lg bg-[var(--block)] px-2.5 py-2">
                          <div className="text-[10px] text-[var(--text-3)]">O₂ (19.5–23.5%)</div>
                          <div className="text-sm font-semibold text-[var(--text)]">
                            {gt.oxygenPct}%
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--block)] px-2.5 py-2">
                          <div className="text-[10px] text-[var(--text-3)]">LEL (&lt;10%)</div>
                          <div className="text-sm font-semibold text-[var(--text)]">
                            {gt.lelPct}%
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--block)] px-2.5 py-2">
                          <div className="text-[10px] text-[var(--text-3)]">H₂S (&lt;10ppm)</div>
                          <div className="text-sm font-semibold text-[var(--text)]">
                            {gt.h2sPpm} ppm
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--block)] px-2.5 py-2">
                          <div className="text-[10px] text-[var(--text-3)]">CO (&lt;25ppm)</div>
                          <div className="text-sm font-semibold text-[var(--text)]">
                            {gt.coPpm} ppm
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--text-3)]">
                        <span>
                          {t('检测人', 'Tester')}: {gt.testerName}
                          {gt.note ? ` · ${gt.note}` : ''}
                        </span>
                        <span className="tabular-nums">
                          {t('有效期至', 'Valid until')}:{' '}
                          {formatUtcToLocal(gt.validUntil, permit.timezone)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {!readOnly && !isTerminal && (
                <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t(
                      '录入气体检测记录（有效期不得早于作业开始时间）',
                      'Record Gas Test (valid until >= planned start)',
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">O₂ (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={gasO2}
                        onChange={(e) => setGasO2(e.target.value)}
                        className="ptw-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">LEL (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={gasLel}
                        onChange={(e) => setGasLel(e.target.value)}
                        className="ptw-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">H₂S (ppm)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={gasH2s}
                        onChange={(e) => setGasH2s(e.target.value)}
                        className="ptw-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">CO (ppm)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={gasCo}
                        onChange={(e) => setGasCo(e.target.value)}
                        className="ptw-input"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={gasDetector}
                      onChange={(e) => setGasDetector(e.target.value)}
                      placeholder={t('检测仪编号', 'Detector No.')}
                      className="ptw-input"
                    />
                    <input
                      type="datetime-local"
                      value={gasValidUntil}
                      onChange={(e) => setGasValidUntil(e.target.value)}
                      className="ptw-input"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const validIso = gasValidUntil.endsWith('Z')
                          ? gasValidUntil
                          : new Date(gasValidUntil).toISOString()
                        void runAction(
                          () =>
                            recordGasTest(permit.id, {
                              oxygenPct: Number(gasO2),
                              lelPct: Number(gasLel),
                              h2sPpm: Number(gasH2s),
                              coPpm: Number(gasCo),
                              detectorNo: gasDetector.trim(),
                              validUntil: validIso,
                            }),
                          t('气体检测记录已保存', 'Gas test recorded'),
                        )
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary disabled:opacity-50"
                    >
                      <Wind className="size-3.5" />
                      <span>{t('保存气体检测', 'Save Gas Test')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'print' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 ptw-no-print">
                <div className="text-xs text-[var(--text-2)]">
                  {t('核验码', 'Verify Code')}:{' '}
                  <span className="font-mono font-semibold text-[var(--text)]">
                    {permit.verifyCode}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportAuditPack()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ptw-hover-fill"
                  >
                    <Download className="size-3.5" />
                    <span>{t('导出审计包', 'Audit Pack')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ptw-hover-primary"
                  >
                    <Printer className="size-3.5" />
                    <span>{t('打印 A4 许可证', 'Print A4 Sheet')}</span>
                  </button>
                </div>
              </div>

              {/* A4 Printable Permit Sheet */}
              <div className="ptw-print-area rounded-xl bg-[var(--block-2)] p-4 space-y-4 text-xs">
                <div className="ptw-print-section flex items-start justify-between gap-4 border-b border-[var(--separator)] pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <PermitTypeIcon code={permit.permitTypeCode} className="size-4 text-[var(--primary-text)]" />
                      <h3 className="text-base font-bold text-[var(--text)]">
                        {t('高风险作业许可证', 'HIGH-RISK WORK PERMIT')} · {permit.permitNo}
                      </h3>
                    </div>
                    <p className="text-[var(--text-2)]">
                      {permit.projectName} · {permit.areaName} · V{permit.version}
                    </p>
                    <p className="font-medium text-[var(--text)]">{permit.title}</p>
                    <p className="text-[var(--text-3)] tabular-nums">
                      {t('有效时间窗', 'Valid Window')}:{' '}
                      {formatUtcToLocal(permit.plannedStartAt, permit.timezone)} ~{' '}
                      {formatUtcToLocal(permit.plannedEndAt, permit.timezone)} ({permit.timezone})
                    </p>
                  </div>
                  {qrDataUrl ? (
                    <div className="shrink-0 text-center">
                      <img
                        src={qrDataUrl}
                        alt={permit.verifyCode}
                        className="h-24 w-24 rounded-lg bg-white p-1"
                      />
                      <div className="mt-1 font-mono text-[10px] text-[var(--text-3)]">
                        {permit.verifyCode}
                      </div>
                    </div>
                  ) : (
                    <QrCode className="size-16 text-[var(--text-3)]" />
                  )}
                </div>

                <div className="ptw-print-section grid grid-cols-2 gap-2">
                  <div>{t('申请人', 'Applicant')}: {permit.applicantName}</div>
                  <div>{t('监护人', 'Guardian')}: {permit.guardianName}</div>
                  <div>{t('施工负责人', 'Site Lead')}: {permit.siteLeadName}</div>
                  <div>{t('安全员', 'Safety Officer')}: {permit.safetyOfficerName}</div>
                </div>

                <div className="ptw-print-section space-y-1">
                  <div className="font-semibold text-[var(--text)]">
                    {t('隔离挂牌清单 (LOTO)', 'LOTO Isolations')} ({frozen.isolations.length})
                  </div>
                  {frozen.isolations.map((i) => (
                    <div key={i.id} className="flex justify-between gap-2 text-[11px]">
                      <span>
                        {i.pointNo} · {i.equipmentTag} ({i.lockTagNo})
                      </span>
                      <span>{i.status}</span>
                    </div>
                  ))}
                </div>

                <div className="ptw-print-section space-y-1">
                  <div className="font-semibold text-[var(--text)]">
                    {t('气体检测读数', 'Gas Readings')}
                  </div>
                  {frozen.gasTests.length === 0 ? (
                    <div className="text-[var(--text-3)]">—</div>
                  ) : (
                    frozen.gasTests.map((g) => (
                      <div key={g.id} className="tabular-nums text-[11px]">
                        O₂ {g.oxygenPct}% · LEL {g.lelPct}% · H₂S {g.h2sPpm}ppm · CO {g.coPpm}ppm ({g.result})
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-4">
              {/* Attachments */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {t('现场照片与附件（下载二次鉴权）', 'Attachments (Auth-Protected)')} (
                    {frozen.attachments.length})
                  </h4>
                  {!readOnly && (
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] ptw-hover-fill">
                      <Upload className="size-3.5" />
                      <span>{t('上传照片/附件', 'Upload')}</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (!f) return
                          void (async () => {
                            try {
                              await uploadPermitAttachment(permit.id, f, 'isolation_photo')
                              await showToast('success', t('附件已安全上传', 'Uploaded'))
                              onSelectVersion(permit.id)
                            } catch (err) {
                              await showToast(
                                'error',
                                err instanceof Error ? err.message : t('上传失败', 'Upload failed'),
                              )
                            }
                          })()
                        }}
                      />
                    </label>
                  )}
                </div>
                {frozen.attachments.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {t('暂无上传附件', 'No attachments uploaded')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {frozen.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="size-4 shrink-0 text-[var(--text-3)]" />
                          <span className="truncate text-[var(--text)]">{att.filename}</span>
                        </div>
                        <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                          {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Timeline */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <History className="size-4 text-[var(--primary-text)]" />
                  <span>{t('不可篡改审计时间线', 'Append-Only Audit Timeline')}</span>
                </div>
                <div className="space-y-2">
                  {frozen.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text)]">
                          {ev.eventType} · {ev.actorName}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {formatUtcToLocal(ev.createdAt, permit.timezone)}
                        </span>
                      </div>
                      {(ev.fromStatus || ev.toStatus) && (
                        <div className="text-[11px] text-[var(--text-2)]">
                          {ev.fromStatus || '—'} → {ev.toStatus || '—'}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky action footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCreateFollowupTask()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ptw-hover-fill"
            >
              <Flame className="size-3.5 text-[var(--primary-text)]" />
              <span>{t('创建跟进任务', 'Add Task')}</span>
            </button>
            {!readOnly && !isTerminal && (me?.isAdmin || me?.isSafetyOfficer) && (
              <button
                type="button"
                onClick={() =>
                  setActionPanel(actionPanel === 'revoke' ? '' : 'revoke')
                }
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
              >
                <Ban className="size-3.5" />
                <span>{t('作废', 'Revoke')}</span>
              </button>
            )}
          </div>

          {!readOnly && !isTerminal && (
            <div className="flex flex-wrap items-center gap-1.5">
              {permit.status === 'draft' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () => submitPermit(permit.id),
                      t('已提交进入风险审查', 'Submitted for review'),
                    )
                  }
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary"
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{t('提交审查', 'Submit')}</span>
                </button>
              )}

              {(permit.status === 'submitted' ||
                permit.status === 'risk_review' ||
                permit.status === 'awaiting_signoff') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleIssue()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary"
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{t('正式签发', 'Issue Permit')}</span>
                </button>
              )}

              {permit.status === 'issued' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleActivate()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary"
                >
                  <PlayCircle className="size-3.5" />
                  <span>{t('激活开工', 'Activate')}</span>
                </button>
              )}

              {(permit.status === 'issued' || permit.status === 'active') && (
                <button
                  type="button"
                  onClick={() =>
                    setActionPanel(actionPanel === 'suspend' ? '' : 'suspend')
                  }
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  <PauseCircle className="size-3.5" />
                  <span>{t('暂停', 'Suspend')}</span>
                </button>
              )}

              {permit.status === 'suspended' && (
                <button
                  type="button"
                  onClick={() =>
                    setActionPanel(actionPanel === 'resume' ? '' : 'resume')
                  }
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary"
                >
                  <RefreshCw className="size-3.5" />
                  <span>{t('复核复工', 'Reconfirm & Resume')}</span>
                </button>
              )}

              {(permit.status === 'issued' ||
                permit.status === 'active' ||
                permit.status === 'suspended') && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActionPanel(actionPanel === 'extend' ? '' : 'extend')
                    }
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ptw-hover-fill"
                  >
                    <Clock className="size-3.5" />
                    <span>{t('延期', 'Extend')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActionPanel(actionPanel === 'handover' ? '' : 'handover')
                    }
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ptw-hover-fill"
                  >
                    <Users className="size-3.5" />
                    <span>{t('交接/换人', 'Handover')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActionPanel(actionPanel === 'close' ? '' : 'close')
                    }
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>{t('关闭归档', 'Close')}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
