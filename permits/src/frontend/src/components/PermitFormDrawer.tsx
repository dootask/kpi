import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, ShieldCheck, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserPicker } from '@/components/UserPicker'
import { ApiError, createPermit } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { MeInfo, PermitDetail, PermitType, ProjectArea } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface PermitFormDrawerProps {
  open: boolean
  onClose: () => void
  permitTypes: Array<PermitType>
  projectAreas: Array<ProjectArea>
  me: MeInfo | null
  onCreated: (detail: PermitDetail) => void
}

function toDatetimeLocal(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function defaultWindow(): { start: string; end: string } {
  const now = new Date()
  now.setMinutes(0, 0, 0)
  const start = new Date(now.getTime() + 3600_000)
  const end = new Date(start.getTime() + 4 * 3600_000)
  return {
    start: toDatetimeLocal(start.toISOString()),
    end: toDatetimeLocal(end.toISOString()),
  }
}

export default function PermitFormDrawer({
  open,
  onClose,
  permitTypes,
  projectAreas,
  me,
  onCreated,
}: PermitFormDrawerProps) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [permitTypeCode, setPermitTypeCode] = useState('hot_work')
  const [projectAreaKey, setProjectAreaKey] = useState('')
  const [customAreaName, setCustomAreaName] = useState('')
  const [title, setTitle] = useState('')
  const [equipmentName, setEquipmentName] = useState('')
  const [workTeam, setWorkTeam] = useState('')
  const [description, setDescription] = useState('')
  const [plannedStart, setPlannedStart] = useState(() => defaultWindow().start)
  const [plannedEnd, setPlannedEnd] = useState(() => defaultWindow().end)
  const [guardian, setGuardian] = useState({ userid: 302, name: '李雪' })
  const [siteLead, setSiteLead] = useState({ userid: 101, name: '陈志远' })
  const [safetyOfficer, setSafetyOfficer] = useState({
    userid: 102,
    name: '王建国',
  })
  const [emergencyContact, setEmergencyContact] = useState('陈志远')
  const [emergencyPhone, setEmergencyPhone] = useState('13826109901')
  const [qualificationNo, setQualificationNo] = useState('TZ-HJ-2026-00192')
  const [qualificationValidUntil, setQualificationValidUntil] =
    useState('2027-12-31')
  const [submitImmediately, setSubmitImmediately] = useState(true)
  const [conflictError, setConflictError] = useState('')
  const [conflictWaived, setConflictWaived] = useState(false)
  const [conflictWaiverReason, setConflictWaiverReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Reset form after drawer finishes unmounting
  useEffect(() => {
    if (!rendered) {
      const win = defaultWindow()
      setPermitTypeCode(permitTypes[0]?.code || 'hot_work')
      setProjectAreaKey(
        projectAreas[0]
          ? `${projectAreas[0].projectId}::${projectAreas[0].areaId}`
          : '',
      )
      setCustomAreaName('')
      setTitle('')
      setEquipmentName('')
      setWorkTeam('')
      setDescription('')
      setPlannedStart(win.start)
      setPlannedEnd(win.end)
      setConflictError('')
      setConflictWaived(false)
      setConflictWaiverReason('')
    }
  }, [rendered, permitTypes, projectAreas])

  if (!rendered) return null

  const selectedType = permitTypes.find((pt) => pt.code === permitTypeCode)
  const selectedArea =
    projectAreas.find(
      (pa) => `${pa.projectId}::${pa.areaId}` === projectAreaKey,
    ) ?? projectAreas[0]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', t('请填写作业标题', 'Please enter work title'))
      return
    }
    if (!plannedStart || !plannedEnd) {
      await showToast(
        'warning',
        t('请选择计划开始与结束时间', 'Please select planned time window'),
      )
      return
    }
    setSubmitting(true)
    setConflictError('')
    try {
      const startIso = new Date(plannedStart).toISOString()
      const endIso = new Date(plannedEnd).toISOString()
      const detail = await createPermit(
        {
          projectId: selectedArea?.projectId || 'prj_thzg_02',
          projectName: selectedArea?.projectName || '天河智谷二期',
          areaId: customAreaName.trim()
            ? `area_${Date.now()}`
            : selectedArea?.areaId || 'area_b1_mech',
          areaName:
            customAreaName.trim() || selectedArea?.areaName || 'B1 机房',
          permitTypeCode,
          title: title.trim(),
          equipmentName: equipmentName.trim(),
          workTeam: workTeam.trim(),
          description: description.trim(),
          applicantId: me?.userid ?? 0,
          applicantName: me?.nickname ?? '申请人',
          guardianId: guardian.userid,
          guardianName: guardian.name,
          siteLeadId: siteLead.userid,
          siteLeadName: siteLead.name,
          safetyOfficerId: safetyOfficer.userid,
          safetyOfficerName: safetyOfficer.name,
          emergencyContact: emergencyContact.trim(),
          emergencyPhone: emergencyPhone.trim(),
          qualificationNo: qualificationNo.trim(),
          qualificationValidUntil,
          plannedStartAt: startIso,
          plannedEndAt: endIso,
          submitImmediately,
          conflictWaived,
          conflictWaiverReason: conflictWaiverReason.trim(),
        },
        `create-${Date.now()}`,
      )
      await showToast(
        'success',
        t(
          `已创建作业许可 ${detail.permit.permitNo}`,
          `Created permit ${detail.permit.permitNo}`,
        ),
      )
      onCreated(detail)
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AREA_TIME_CONFLICT') {
        setConflictError(err.message)
      }
      await showToast(
        'error',
        err instanceof Error ? err.message : t('创建失败', 'Create failed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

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
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ptw-drawer-panel relative z-10 flex h-full w-full max-w-[600px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        data-state={state}
      >
        {/* Header: close button strictly on the left */}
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
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('新建作业许可申请', 'New Work Permit Application')}
            </h2>
            {selectedType && (
              <p className="truncate text-xs text-[var(--text-3)]">
                {locale === 'zh' ? selectedType.name : selectedType.nameEn} ·{' '}
                {t(
                  `最长有效 ${selectedType.maxDurationHours} 小时`,
                  `Max ${selectedType.maxDurationHours}h validity`,
                )}
                {selectedType.requireGasTest
                  ? t(' · 需气体检测', ' · Gas test required')
                  : ''}
                {selectedType.requireIsolation
                  ? t(' · 需隔离挂牌', ' · LOTO required')
                  : ''}
              </p>
            )}
          </div>
        </div>

        {/* Single-surface scrollable body (no nested cards) */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4">
          {conflictError && (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)] space-y-2">
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{conflictError}</span>
              </div>
              {(me?.isAdmin || me?.isSafetyOfficer) && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={conflictWaived}
                      onChange={(e) => setConflictWaived(e.target.checked)}
                      className="size-4 accent-[var(--brand)]"
                    />
                    <span>
                      {t(
                        '以授权安全角色显式豁免同区域冲突并继续申请',
                        'Explicitly waive area conflict as authorized officer',
                      )}
                    </span>
                  </label>
                  {conflictWaived && (
                    <input
                      type="text"
                      value={conflictWaiverReason}
                      onChange={(e) => setConflictWaiverReason(e.target.value)}
                      placeholder={t(
                        '填写并行作业隔离措施与豁免批准理由（必填）',
                        'Enter isolation controls & waiver justification (required)',
                      )}
                      className="ptw-input"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('作业许可类型', 'Permit Type')} *
              </label>
              <AppSelect
                value={permitTypeCode}
                onValueChange={setPermitTypeCode}
                options={permitTypes.map((pt) => ({
                  value: pt.code,
                  label: locale === 'zh' ? pt.name : pt.nameEn,
                }))}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('项目与作业区域', 'Project & Area')} *
              </label>
              <AppSelect
                value={projectAreaKey}
                onValueChange={setProjectAreaKey}
                options={projectAreas.map((pa) => ({
                  value: `${pa.projectId}::${pa.areaId}`,
                  label: `${pa.projectName} · ${pa.areaName}`,
                }))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('作业内容标题', 'Work Title')} *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t(
                '例如：B1 机房排烟管支架加固焊接动火',
                'e.g. B1 Plant Room Exhaust Bracket Welding',
              )}
              className="ptw-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('涉及设备/位置', 'Equipment / Location')}
              </label>
              <input
                type="text"
                value={equipmentName}
                onChange={(e) => setEquipmentName(e.target.value)}
                placeholder={t('例如：柴油发电机 #2', 'e.g. Diesel Generator #2')}
                className="ptw-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('作业班组', 'Work Team')}
              </label>
              <input
                type="text"
                value={workTeam}
                onChange={(e) => setWorkTeam(e.target.value)}
                placeholder={t('例如：机电安装二班', 'e.g. MEP Crew #2')}
                className="ptw-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('计划开始时间', 'Planned Start')} *
              </label>
              <input
                type="datetime-local"
                required
                value={plannedStart}
                onChange={(e) => setPlannedStart(e.target.value)}
                className="ptw-input"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('计划结束时间', 'Planned End')} *
              </label>
              <input
                type="datetime-local"
                required
                value={plannedEnd}
                onChange={(e) => setPlannedEnd(e.target.value)}
                className="ptw-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('现场监护人', 'Guardian')}
              </label>
              <UserPicker
                userid={guardian.userid}
                name={guardian.name}
                onChange={setGuardian}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('施工负责人', 'Site Lead')}
              </label>
              <UserPicker
                userid={siteLead.userid}
                name={siteLead.name}
                onChange={setSiteLead}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('审查安全员', 'Safety Officer')}
              </label>
              <UserPicker
                userid={safetyOfficer.userid}
                name={safetyOfficer.name}
                onChange={setSafetyOfficer}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('特种作业证号', 'Qualification No.')}
              </label>
              <input
                type="text"
                value={qualificationNo}
                onChange={(e) => setQualificationNo(e.target.value)}
                className="ptw-input"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('资质有效期至', 'Qualification Valid Until')}
              </label>
              <input
                type="date"
                value={qualificationValidUntil}
                onChange={(e) => setQualificationValidUntil(e.target.value)}
                className="ptw-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('应急联系人', 'Emergency Contact')}
              </label>
              <input
                type="text"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                className="ptw-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('应急联系电话', 'Emergency Phone')}
              </label>
              <input
                type="text"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                className="ptw-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('自定义新区域（选填，留空则使用所选区域）', 'Custom Area (Optional)')}
            </label>
            <input
              type="text"
              value={customAreaName}
              onChange={(e) => setCustomAreaName(e.target.value)}
              placeholder={t('例如：B1 制冷机房西侧', 'e.g. B1 Chiller Room West')}
              className="ptw-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('作业方案与安全补充说明', 'Work Scope & Safety Notes')}
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t(
                '描述作业范围、动火/隔离要点与应急处置要求…',
                'Describe scope, isolation points, and emergency response…',
              )}
              className="ptw-textarea"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer pt-1">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={submitImmediately}
                onChange={(e) => setSubmitImmediately(e.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
            </span>
            <span className="text-xs leading-5 text-[var(--text-2)]">
              {t(
                '创建后立即提交进入风险审查与联签队列（取消勾选则保存为草稿）',
                'Submit immediately for risk review (uncheck to save as draft)',
              )}
            </span>
          </label>
        </div>

        {/* Sticky footer */}
        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ptw-hover-fill transition-colors"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ptw-hover-primary transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="size-4 shrink-0" />
            <span>
              {submitting
                ? t('提交中…', 'Submitting…')
                : t('创建作业许可', 'Create Permit')}
            </span>
          </button>
        </div>
      </form>
    </div>
  )
}
