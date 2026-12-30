import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Play, ShieldAlert, UserCheck, XCircle } from 'lucide-react'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  statusI18nKey,
  statusTone,
} from './CommonUI'
import { AppSelect } from './AppSelect'
import { ApiError, api } from '@/lib/api'
import { hostConfirm, hostSelectUsers, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AuditProject, AuthUser } from '@/lib/types'

export default function ProjectDrawer({
  open,
  project,
  me,
  onClose,
  onSaved,
}: {
  open: boolean
  project: AuditProject | null
  me: AuthUser | null
  onClose: () => void
  onSaved: (projectId?: string) => void
}) {
  const { lang, t } = useI18n()
  const activeProject = useFrozenSnapshot(project, open)
  const isEdit = Boolean(activeProject)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [theme, setTheme] = useState('')
  const [department, setDepartment] = useState('')
  const [domainId, setDomainId] = useState('procurement')
  const [riskLevel, setRiskLevel] = useState('high')
  const [budgetHours, setBudgetHours] = useState('120')
  const [dueDate, setDueDate] = useState('2027-06-30')
  const [reviewerId, setReviewerId] = useState('1002')
  const [reviewerName, setReviewerName] = useState('周衡')
  const [conflictIds, setConflictIds] = useState('')
  const [abortReason, setAbortReason] = useState('')
  const [handoverUid, setHandoverUid] = useState('')
  const [handoverName, setHandoverName] = useState('')
  const [handoverReason, setHandoverReason] = useState('')
  const [closeBlockers, setCloseBlockers] = useState<
    Array<{ code?: string; message?: string }>
  >([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setCloseBlockers([])
    setAbortReason('')
    setHandoverUid('')
    setHandoverName('')
    setHandoverReason('')
    if (project) {
      setCode(project.code)
      setName(project.name)
      setTheme(project.theme)
      setDepartment(project.department)
      setDomainId(project.domainId)
      setRiskLevel(project.riskLevel)
      setBudgetHours(String(project.budgetHours || 80))
      setDueDate(project.dueDate || '2027-06-30')
      setReviewerId(project.reviewerId ? String(project.reviewerId) : '')
      setReviewerName(project.reviewerName || '')
      setConflictIds((project.conflictUserIds || []).join(','))
    } else {
      const rand = String(Math.floor(100 + Math.random() * 900))
      setCode(`NS-2027-${rand}`)
      setName('')
      setTheme('')
      setDepartment('采购部')
      setDomainId('procurement')
      setRiskLevel('high')
      setBudgetHours('120')
      setDueDate('2027-06-30')
      setReviewerId('1002')
      setReviewerName('周衡')
      setConflictIds('')
    }
  }, [open, project])

  const parseIds = (raw: string) =>
    raw
      .split(/[,，\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)

  const handlePickReviewer = async () => {
    const picked = await hostSelectUsers({
      selected: reviewerId ? [Number(reviewerId)] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      setReviewerId(String(picked[0]))
      setReviewerName(`#${picked[0]}`)
    }
  }

  const handleSave = async () => {
    if (!code.trim() || !name.trim()) {
      await hostToast(
        'error',
        lang === 'zh' ? '请填写项目编号与项目名称' : 'Code and name are required',
      )
      return
    }
    setSaving(true)
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        theme: theme.trim(),
        department: department.trim(),
        domainId,
        riskLevel,
        budgetHours: Number(budgetHours) || 80,
        dueDate,
        reviewerId: Number(reviewerId) || 0,
        reviewerName: reviewerName.trim(),
        conflictUserIds: parseIds(conflictIds),
        scope: { entity: '海岚精密制造', department: department.trim() },
      }
      if (activeProject) {
        await api.updateProject(activeProject.id, {
          ...payload,
          expectedVersion: activeProject.version,
        })
        await hostToast('success', lang === 'zh' ? '草稿已更新' : 'Draft updated')
        onSaved(activeProject.id)
      } else {
        const created = await api.createProject(payload)
        await hostToast('success', lang === 'zh' ? '审计项目草稿已创建' : 'Project draft created')
        onSaved(created.id)
      }
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleApprove = async () => {
    if (!activeProject) return
    const ok = await hostConfirm({
      title: t('approveProject'),
      content:
        lang === 'zh'
          ? `确认核准立项「${activeProject.code} ${activeProject.name}」并锁定独立复核人？`
          : `Approve project ${activeProject.code} and lock independent reviewer?`,
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.approveProject(activeProject.id, {
        reviewerId: Number(reviewerId) || activeProject.reviewerId,
        reviewerName: reviewerName || activeProject.reviewerName,
        expectedVersion: activeProject.version,
      })
      await hostToast('success', lang === 'zh' ? '项目已核准立项' : 'Project approved')
      onSaved(activeProject.id)
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleStart = async () => {
    if (!activeProject) return
    const ok = await hostConfirm({
      title: t('startFieldwork'),
      content:
        lang === 'zh'
          ? '启动外勤将冻结当前审计程序版本 v1，确认继续？'
          : 'Starting fieldwork will freeze Program Version v1. Continue?',
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.startFieldwork(activeProject.id, {
        programTitle: `${activeProject.name} 标准审计程序 v1`,
      })
      await hostToast('success', lang === 'zh' ? '已启动外勤并冻结程序 v1' : 'Fieldwork started')
      onSaved(activeProject.id)
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleCloseProject = async () => {
    if (!activeProject) return
    const ok = await hostConfirm({
      title: t('closeProject'),
      content:
        lang === 'zh'
          ? '关闭前系统将核验是否已发布报告且全部发现处置完毕，确认执行？'
          : 'Closing verifies released report and closure of all findings. Continue?',
    })
    if (!ok) return
    setSaving(true)
    setCloseBlockers([])
    try {
      await api.closeProject(activeProject.id)
      await hostToast('success', lang === 'zh' ? '项目已正式关闭' : 'Project closed')
      onSaved(activeProject.id)
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.blockingItems.length > 0) {
        setCloseBlockers(err.blockingItems)
      }
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleAbort = async () => {
    if (!activeProject) return
    if (!abortReason.trim()) {
      await hostToast('error', lang === 'zh' ? '请先填写项目中止理由' : 'Abort reason required')
      return
    }
    const ok = await hostConfirm({
      title: t('abortProject'),
      content:
        lang === 'zh'
          ? `确认中止项目「${activeProject.code}」？中止后将保留原因记录且不可恢复。`
          : `Abort project ${activeProject.code}?`,
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.abortProject(activeProject.id, abortReason.trim())
      await hostToast('success', lang === 'zh' ? '项目已中止并留痕' : 'Project aborted')
      onSaved(activeProject.id)
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleHandover = async () => {
    if (!activeProject || !Number(handoverUid)) {
      await hostToast('error', lang === 'zh' ? '请填写新主审成员 ID' : 'New lead user ID required')
      return
    }
    const ok = await hostConfirm({
      title: t('handover'),
      content:
        lang === 'zh'
          ? `确认将项目主审转交给 ${handoverName || '#' + handoverUid}？`
          : `Handover lead auditor to ${handoverName || '#' + handoverUid}?`,
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.handoverProject(activeProject.id, {
        newLeadId: Number(handoverUid),
        newLeadName: handoverName.trim() || `#${handoverUid}`,
        reason: handoverReason.trim() || '人员离职/岗位调整显式转交',
        deactivatePrevious: false,
      })
      await hostToast('success', lang === 'zh' ? '主审转交已完成并记录审计追踪' : 'Handover recorded')
      onSaved(activeProject.id)
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const isDraft = !activeProject || activeProject.status === 'draft'

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        isEdit
          ? `${activeProject?.code} · ${activeProject?.name}`
          : lang === 'zh'
            ? '新建内审项目草稿'
            : 'New Audit Project Draft'
      }
      subtitle={
        activeProject
          ? `${activeProject.department} · ${t(statusI18nKey(activeProject.status))}`
          : lang === 'zh'
            ? '登记审计范围、工时预算与利益冲突回避声明'
            : 'Define scope, budget hours, and conflict declarations'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          {isDraft ? (
            <PrimaryButton onClick={handleSave} disabled={saving}>
              {t('save')}
            </PrimaryButton>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        {activeProject ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <StatusPill
                label={t(statusI18nKey(activeProject.status))}
                tone={statusTone(activeProject.status)}
              />
              <span className="text-xs text-[var(--text-2)]">
                {t('leadAuditor')}: {activeProject.leadName}
              </span>
              <span className="text-xs text-[var(--text-2)]">
                {t('reviewer')}: {activeProject.reviewerName || '-'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeProject.allowedActions.includes('approve') ? (
                <PrimaryButton size="sm" onClick={handleApprove} disabled={saving}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('approveProject')}
                </PrimaryButton>
              ) : null}
              {activeProject.allowedActions.includes('start') ? (
                <PrimaryButton size="sm" onClick={handleStart} disabled={saving}>
                  <Play className="h-3.5 w-3.5" />
                  {t('startFieldwork')}
                </PrimaryButton>
              ) : null}
              {activeProject.allowedActions.includes('close') ? (
                <PrimaryButton size="sm" onClick={handleCloseProject} disabled={saving}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('closeProject')}
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        ) : null}

        {closeBlockers.length > 0 ? (
          <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {lang === 'zh'
                ? '关闭门禁阻断（HTTP 422 · 不可强关掩盖逾期）'
                : 'Closure Gate Blocked (HTTP 422)'}
            </div>
            <ul className="list-disc space-y-1 pl-4">
              {closeBlockers.map((b, i) => (
                <li key={i}>{b.message || b.code}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel required>{lang === 'zh' ? '项目编号' : 'Project Code'}</FieldLabel>
            <input
              className="au-input"
              value={code}
              disabled={!isDraft || isEdit}
              onChange={(e) => setCode(e.target.value)}
              placeholder="NS-2027-003"
            />
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '风险等级' : 'Risk Level'}</FieldLabel>
            <AppSelect
              value={riskLevel}
              disabled={!isDraft}
              onValueChange={setRiskLevel}
              options={[
                { value: 'low', label: t('riskLow') },
                { value: 'medium', label: t('riskMedium') },
                { value: 'high', label: t('riskHigh') },
                { value: 'critical', label: t('riskCritical') },
              ]}
            />
          </div>
        </div>

        <div>
          <FieldLabel required>{lang === 'zh' ? '项目名称' : 'Project Name'}</FieldLabel>
          <input
            className="au-input"
            value={name}
            disabled={!isDraft}
            onChange={(e) => setName(e.target.value)}
            placeholder={lang === 'zh' ? '例如：采购付款专项内审' : 'e.g. Procurement Payment Audit'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '被审部门 / 业务域' : 'Department'}</FieldLabel>
            <input
              className="au-input"
              value={department}
              disabled={!isDraft}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="采购部"
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '隔离业务域标识' : 'Domain Scope'}</FieldLabel>
            <AppSelect
              value={domainId}
              disabled={!isDraft}
              onValueChange={setDomainId}
              options={[
                { value: 'procurement', label: lang === 'zh' ? '采购域 (procurement)' : 'Procurement' },
                { value: 'rnd', label: lang === 'zh' ? '研发域 (rnd)' : 'R&D' },
                { value: 'finance', label: lang === 'zh' ? '财务域 (finance)' : 'Finance' },
                { value: 'operations', label: lang === 'zh' ? '运营域 (operations)' : 'Operations' },
              ]}
            />
          </div>
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '审计主题与范围' : 'Theme & Scope'}</FieldLabel>
          <textarea
            className="au-textarea"
            value={theme}
            disabled={!isDraft}
            onChange={(e) => setTheme(e.target.value)}
            placeholder={lang === 'zh' ? '描述审计期间、法人实体与核心内控流程' : 'Audit period, entity & controls'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '预算工时（小时）' : 'Budget Hours'}</FieldLabel>
            <input
              type="number"
              className="au-input"
              value={budgetHours}
              disabled={!isDraft}
              onChange={(e) => setBudgetHours(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <FieldLabel>{t('dueDate')}</FieldLabel>
            <input
              type="date"
              className="au-input"
              value={dueDate}
              disabled={!isDraft}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{t('reviewer')}</FieldLabel>
            <div className="flex items-center gap-2">
              <input
                className="au-input"
                value={reviewerName}
                disabled={!isDraft}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="周衡"
              />
              {isDraft ? (
                <SecondaryButton size="sm" onClick={handlePickReviewer}>
                  <UserCheck className="h-3.5 w-3.5" />
                </SecondaryButton>
              ) : null}
            </div>
          </div>
          <div>
            <FieldLabel>
              {lang === 'zh' ? '回避声明（冲突人员 ID，逗号分隔）' : 'Conflict User IDs'}
            </FieldLabel>
            <input
              className="au-input"
              value={conflictIds}
              disabled={!isDraft}
              onChange={(e) => setConflictIds(e.target.value)}
              placeholder="1003"
            />
          </div>
        </div>

        {activeProject && activeProject.allowedActions.includes('abort') ? (
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
              <ShieldAlert className="h-4 w-4" />
              {lang === 'zh' ? '项目中止（仅报告发布前允许）' : 'Abort Project (Pre-Report Only)'}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className="au-input flex-1"
                value={abortReason}
                onChange={(e) => setAbortReason(e.target.value)}
                placeholder={lang === 'zh' ? '填写中止理由（必填）' : 'Abort reason (required)'}
              />
              <SecondaryButton danger onClick={handleAbort} disabled={saving}>
                <XCircle className="h-3.5 w-3.5" />
                {t('abortProject')}
              </SecondaryButton>
            </div>
          </div>
        ) : null}

        {activeProject &&
        (me?.isAdmin || me?.isHead) &&
        activeProject.status !== 'closed' &&
        activeProject.status !== 'aborted' ? (
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {lang === 'zh' ? '主审离职 / 调岗显式转交' : 'Lead Auditor Handover'}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                className="au-input"
                value={handoverUid}
                onChange={(e) => setHandoverUid(e.target.value)}
                placeholder={lang === 'zh' ? '新主审成员 ID（如 1099）' : 'New Lead User ID'}
              />
              <input
                className="au-input"
                value={handoverName}
                onChange={(e) => setHandoverName(e.target.value)}
                placeholder={lang === 'zh' ? '新主审姓名' : 'New Lead Name'}
              />
            </div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                className="au-input flex-1"
                value={handoverReason}
                onChange={(e) => setHandoverReason(e.target.value)}
                placeholder={lang === 'zh' ? '转交说明（保留追溯）' : 'Handover reason'}
              />
              <SecondaryButton onClick={handleHandover} disabled={saving}>
                {t('handover')}
              </SecondaryButton>
            </div>
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}
