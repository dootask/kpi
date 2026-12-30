import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  History,
  ListChecks,
  Loader2,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Shield,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionStatusBadge,
  HierarchyBadge,
  IncidentTypeBadge,
  SeverityBadge,
  StatusBadge,
  UserAvatar,
  formatLocalTime,
  injuryLevelLabel,
} from '@/components/SafetyBadges'
import { UserPicker } from '@/components/UserPicker'
import {
  addCorrectiveActionApi,
  addIncidentAddendumApi,
  addIncidentPersonApi,
  addSceneControlApi,
  closeIncidentApi,
  createRegulatoryPacketApi,
  fetchIncidentDetail,
  getEvidenceShortLinkApi,
  grantPeopleAclApi,
  reopenIncidentApi,
  saveInvestigationApi,
  triageIncidentApi,
  updateSceneControlApi,
  uploadEvidenceApi,
  verifyActionApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  openHostAddTask,
  previewHostImage,
  showToast,
} from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type {
  BarrierItem,
  FiveWhyItem,
  IncidentDetailResponse,
  MeProfile,
  TimelineItem,
} from '@/lib/types'

export type DetailTab = 'overview' | 'people' | 'investigation' | 'actions' | 'regulatory'

export default function IncidentDetailDrawer({
  incidentId,
  initialTab = 'overview',
  open,
  onClose,
  me,
  onMutated,
}: {
  incidentId: string | null
  initialTab?: DetailTab
  open: boolean
  onClose: () => void
  me: MeProfile | null
  onMutated: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [tab, setTab] = useState<DetailTab>('overview')
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<IncidentDetailResponse | null>(null)
  const [busy, setBusy] = useState(false)

  // Triage form state
  const [triageSeverity, setTriageSeverity] = useState('moderate')
  const [triageReason, setTriageReason] = useState('')
  const [triageInjury, setTriageInjury] = useState('none')

  // Scene control form
  const [ctrlTitle, setCtrlTitle] = useState('')
  const [ctrlType, setCtrlType] = useState('isolation')
  const [ctrlZone, setCtrlZone] = useState('')

  // Restricted person & ACL form
  const [personName, setPersonName] = useState('')
  const [personRole, setPersonRole] = useState('injured')
  const [personInjury, setPersonInjury] = useState('first_aid')
  const [personPhone, setPersonPhone] = useState('')
  const [personMedical, setPersonMedical] = useState('')
  const [aclUser, setAclUser] = useState<{ userid: number; name: string }>({
    userid: 0,
    name: '',
  })
  const [aclScope, setAclScope] = useState('medical')
  const [aclReason, setAclReason] = useState('')

  // Investigation state
  const [invMethodology, setInvMethodology] = useState<'combined' | 'five_why' | 'barrier_analysis'>('combined')
  const [invFindings, setInvFindings] = useState('')
  const [invWitness, setInvWitness] = useState('')
  const [invTimeline, setInvTimeline] = useState<Array<TimelineItem>>([])
  const [invFiveWhy, setInvFiveWhy] = useState<Array<FiveWhyItem>>([])
  const [invBarriers, setInvBarriers] = useState<Array<BarrierItem>>([])
  const [rcDrafts, setRcDrafts] = useState<
    Array<{ causeCategory: 'direct' | 'root' | 'system'; factorCode: string; description: string; evidenceRef: string }>
  >([])

  // Corrective Action form
  const [actTitle, setActTitle] = useState('')
  const [actHierarchy, setActHierarchy] = useState('engineering')
  const [actCriteria, setActCriteria] = useState('')
  const [actDueDate, setActDueDate] = useState('2026-05-15')
  const [actOwner, setActOwner] = useState<{ userid: number; name: string }>({
    userid: 0,
    name: '',
  })

  // Verification inline form
  const [verifyingActionId, setVerifyingActionId] = useState<string | null>(null)
  const [verifyResult, setVerifyResult] = useState<'pass' | 'fail' | 'waived'>('pass')
  const [verifyReason, setVerifyReason] = useState('')

  // Close / Reopen / Addendum forms
  const [closeNote, setCloseNote] = useState('')
  const [reopenReason, setReopenReason] = useState('')
  const [addendumReason, setAddendumReason] = useState('')
  const [addendumContent, setAddendumContent] = useState('')

  // Regulatory packet form
  const [pktJurisdiction, setPktJurisdiction] = useState('市应急管理局 / 住建质安站')
  const [pktType, setPktType] = useState('work_safety_authority')

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchIncidentDetail(id)
      setDetail(res)
      setTriageSeverity(res.incident.severity)
      setTriageInjury(res.incident.injuryLevel)
      setTriageReason('')
      setCtrlZone(res.incident.location)
      if (res.investigation) {
        setInvMethodology(res.investigation.methodology)
        setInvFindings(res.investigation.findingsSummary)
        setInvWitness(res.investigation.witnessSummary)
        setInvTimeline(res.investigation.timeline ?? [])
        setInvFiveWhy(res.investigation.fiveWhy ?? [])
        setInvBarriers(res.investigation.barriers ?? [])
      } else {
        setInvMethodology('combined')
        setInvFindings('')
        setInvWitness('')
        setInvTimeline([
          {
            at: formatLocalTime(res.incident.occurredAt, res.incident.projectTimezone),
            event: res.incident.title,
            source: t('现场首报', 'Initial field report'),
            verified: true,
          },
        ])
        setInvFiveWhy([{ step: 1, question: t('为什么发生该事件？', 'Why did this occur?'), answer: '' }])
        setInvBarriers([{ barrier: '', status: 'failed', note: '' }])
      }
      setRcDrafts(
        res.rootCauses.length > 0
          ? res.rootCauses.map((r) => ({
              causeCategory: r.causeCategory,
              factorCode: r.factorCode,
              description: r.description,
              evidenceRef: r.evidenceRef,
            }))
          : [
              {
                causeCategory: 'direct',
                factorCode: 'equipment_integrity',
                description: '',
                evidenceRef: '',
              },
              {
                causeCategory: 'root',
                factorCode: 'engineering_design',
                description: '',
                evidenceRef: '',
              },
            ],
      )
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('加载详情失败', 'Load failed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (open && incidentId) {
      setTab(initialTab || 'overview')
      setVerifyingActionId(null)
      setCloseNote('')
      setReopenReason('')
      void loadDetail(incidentId)
    }
  }, [open, incidentId, initialTab, loadDetail])

  // Freeze last detail snapshot during exit animation so closing never blanks content!
  const displayDetail = useFrozenSnapshot(detail, open)

  if (!rendered) return null

  const inc = displayDetail?.incident
  const isClosed = inc?.status === 'closed'
  const isSelfReporter =
    Boolean(inc && me && inc.reporterId > 0 && inc.reporterId === me.userid)

  async function handleTriage(e: React.FormEvent) {
    e.preventDefault()
    if (!inc) return
    setBusy(true)
    try {
      const res = await triageIncidentApi(inc.id, {
        severity: triageSeverity,
        injuryLevel: triageInjury,
        severityReason: triageReason,
        expectedVersion: inc.version,
      })
      void showToast(
        res.autoIsolationControl ? 'warning' : 'success',
        res.autoIsolationControl
          ? t('已升级为紧急事件并自动生成隔离任务', 'Upgraded to Emergency & dispatched isolation')
          : t('分级确认已保存', 'Triage saved'),
      )
      setTriageReason('')
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('分级保存失败', 'Triage failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddControl(e: React.FormEvent) {
    e.preventDefault()
    if (!inc || !ctrlTitle.trim()) return
    setBusy(true)
    try {
      await addSceneControlApi(inc.id, {
        title: ctrlTitle.trim(),
        controlType: ctrlType,
        zone: ctrlZone.trim() || inc.location,
        priority: inc.severity === 'emergency' ? 'urgent' : 'high',
      })
      setCtrlTitle('')
      void showToast('success', t('现场控制任务已添加', 'Scene control added'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('添加失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleControl(ctrlId: string, nextStatus: string) {
    if (!inc) return
    setBusy(true)
    try {
      await updateSceneControlApi(ctrlId, { status: nextStatus })
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('更新失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleEvidenceUpload(file: File) {
    if (!inc) return
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('title', file.name.replace(/\.[^.]+$/, ''))
      form.append('evidenceType', file.type.startsWith('image/') ? 'photo' : 'document')
      form.append('locationNote', inc.location)
      await uploadEvidenceApi(inc.id, form)
      void showToast('success', t('现场证据已上传', 'Evidence uploaded'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('上传失败', 'Upload failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewEvidence(evidenceId: string) {
    try {
      const link = await getEvidenceShortLinkApi(evidenceId)
      const ok = await previewHostImage([link.url], 0)
      if (!ok) {
        window.open(link.url, '_blank', 'noopener')
      }
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('预览失败', 'Preview failed'))
    }
  }

  async function handleAddPerson(e: React.FormEvent) {
    e.preventDefault()
    if (!inc || !personName.trim()) return
    setBusy(true)
    try {
      await addIncidentPersonApi(inc.id, {
        fullName: personName.trim(),
        personRole,
        injuryLevel: personInjury,
        contactPhone: personPhone.trim(),
        medicalNotes: personMedical.trim(),
      })
      setPersonName('')
      setPersonPhone('')
      setPersonMedical('')
      void showToast('success', t('受限人员记录已加密归档', 'Restricted person record saved'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('保存失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleGrantAcl(e: React.FormEvent) {
    e.preventDefault()
    if (!inc || aclUser.userid <= 0 || !aclReason.trim()) {
      void showToast('warning', t('请选择人员并填写授权事由', 'Select user and provide reason'))
      return
    }
    setBusy(true)
    try {
      await grantPeopleAclApi(inc.id, {
        userid: aclUser.userid,
        userName: aclUser.name,
        roleScope: aclScope,
        reason: aclReason.trim(),
      })
      setAclUser({ userid: 0, name: '' })
      setAclReason('')
      void showToast('success', t('已授予单案隐私访问权限', 'ACL access granted'))
      await loadDetail(inc.id)
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('授权失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveInvestigation(e: React.FormEvent) {
    e.preventDefault()
    if (!inc) return
    setBusy(true)
    try {
      await saveInvestigationApi(inc.id, {
        methodology: invMethodology,
        timeline: invTimeline.filter((x) => x.event.trim() !== ''),
        fiveWhy: invFiveWhy.filter((x) => x.question.trim() !== '' || x.answer.trim() !== ''),
        barriers: invBarriers.filter((x) => x.barrier.trim() !== ''),
        witnessSummary: invWitness,
        findingsSummary: invFindings,
        status: 'in_progress',
        rootCauses: rcDrafts.filter((r) => r.description.trim() !== ''),
      })
      void showToast('success', t('调查时间线与根因分析已保存', 'Investigation & root causes saved'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('保存失败', 'Save failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddAction(e: React.FormEvent) {
    e.preventDefault()
    if (!inc || !actTitle.trim() || !actCriteria.trim()) {
      void showToast('warning', t('请填写整改措施与验证标准', 'Title and criteria required'))
      return
    }
    setBusy(true)
    try {
      await addCorrectiveActionApi(inc.id, {
        title: actTitle.trim(),
        hierarchyType: actHierarchy,
        verificationCriteria: actCriteria.trim(),
        dueDate: actDueDate,
        ownerId: actOwner.userid || me?.userid || 0,
        ownerName: actOwner.name || me?.nickname || '',
      })
      setActTitle('')
      setActCriteria('')
      void showToast('success', t('整改措施已派发', 'Corrective action created'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('派发失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyAction(actionId: string) {
    if (!inc) return
    if (!verifyReason.trim()) {
      void showToast('warning', t('请填写验证结论依据与理由', 'Verification reason is required'))
      return
    }
    if (verifyResult === 'fail') {
      const ok = await confirmAction({
        title: t('确认判定验证失败并自动重开？', 'Confirm Fail & Auto-Reopen?'),
        content: t(
          '验证失败将自动把该整改措施及当前安全事件状态重开（reopened），须整改复验通过后方可关闭。',
          'Failing verification automatically reopens both the corrective action and incident.',
        ),
        okType: 'danger',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const res = await verifyActionApi(actionId, {
        result: verifyResult,
        reason: verifyReason.trim(),
      })
      setVerifyingActionId(null)
      setVerifyReason('')
      void showToast(
        res.verification.result === 'fail' ? 'warning' : 'success',
        res.verification.result === 'fail'
          ? t('验证未通过，已自动重开整改措施与安全事件', 'Verification failed: auto-reopened')
          : t('验证结论已记录', 'Verification recorded'),
      )
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('验证提交失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleCloseIncident() {
    if (!inc) return
    if (!closeNote.trim()) {
      void showToast('warning', t('请填写关闭复核意见', 'Close review note is required'))
      return
    }
    const ok = await confirmAction({
      title: t(`确认关闭事件 ${inc.incidentNo}？`, `Close incident ${inc.incidentNo}?`),
      content: t(
        '关闭后原始事实记录将锁定为只读不可覆盖，后续补充仅允许追加新版本说明。',
        'Original facts become read-only once closed. Subsequent updates require append-only addenda.',
      ),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await closeIncidentApi(inc.id, {
        closeNote: closeNote.trim(),
        expectedVersion: inc.version,
      })
      setCloseNote('')
      void showToast('success', t('安全事件已异人复核关闭', 'Incident closed'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('关闭失败', 'Close failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleReopenIncident() {
    if (!inc) return
    if (!reopenReason.trim()) {
      void showToast('warning', t('请填写重开原因', 'Reopen reason is required'))
      return
    }
    const ok = await confirmAction({
      title: t(`确认重开事件 ${inc.incidentNo}？`, `Reopen incident ${inc.incidentNo}?`),
      content: t(
        '重开后事件将恢复可调查与整改状态，并保留完整审计记录。',
        'Reopening restores investigation and action editing with full audit trail.',
      ),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await reopenIncidentApi(inc.id, { reason: reopenReason.trim() })
      setReopenReason('')
      void showToast('warning', t('安全事件已重开', 'Incident reopened'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('重开失败', 'Reopen failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleAppendAddendum(e: React.FormEvent) {
    e.preventDefault()
    if (!inc || !addendumReason.trim() || !addendumContent.trim()) return
    setBusy(true)
    try {
      await addIncidentAddendumApi(inc.id, {
        reason: addendumReason.trim(),
        content: addendumContent.trim(),
      })
      setAddendumReason('')
      setAddendumContent('')
      void showToast('success', t('补充版本已追加', 'Supplemental version appended'))
      await loadDetail(inc.id)
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('追加失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleGeneratePacket(e: React.FormEvent) {
    e.preventDefault()
    if (!inc) return
    setBusy(true)
    try {
      await createRegulatoryPacketApi(inc.id, {
        jurisdiction: pktJurisdiction,
        reportType: pktType,
        status: 'ready',
      })
      void showToast('success', t('脱敏监管报送准备包已生成', 'Anonymized regulatory packet generated'))
      await loadDetail(inc.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('生成失败', 'Failed'))
    } finally {
      setBusy(false)
    }
  }

  const tabs: Array<{ key: DetailTab; label: string; count?: number }> = [
    { key: 'overview', label: t('概览分级', 'Overview') },
    {
      key: 'people',
      label: t('受限人员', 'People'),
      count: displayDetail?.people.length ?? 0,
    },
    {
      key: 'investigation',
      label: t('根因调查', 'Investigation'),
      count: displayDetail?.rootCauses.length ?? 0,
    },
    {
      key: 'actions',
      label: t('整改验证', 'Actions'),
      count: displayDetail?.correctiveActions.length ?? 0,
    },
    { key: 'regulatory', label: t('监管与审计', 'Regulatory') },
  ]

  return createPortal(
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={zIndex}
      data-back-managed="true"
    >
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sf-drawer-panel relative z-10 flex h-[100dvh] w-full max-w-[780px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header: close button strictly on LEFT of title */}
        <div className="sf-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--text-2)] tabular-nums">
                {inc?.incidentNo || '—'}
              </span>
              {inc && <SeverityBadge severity={inc.severity} />}
              {inc && <StatusBadge status={inc.status} />}
            </div>
            <h2 className="mt-0.5 truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {inc?.title || t('安全事件详情', 'Incident Detail')}
            </h2>
          </div>
        </div>

        {/* Sub-tabs bar (concentric radius: rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
        <div className="shrink-0 overflow-x-auto sf-no-scrollbar border-b border-[var(--separator)] px-4 py-2 md:px-5">
          <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span>{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{item.count}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Body: flat single-surface layout inside drawer (no nested white cards) */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-5 sf-print-area">
          {loading && !displayDetail ? (
            <div className="flex items-center justify-center py-16 text-[var(--text-3)]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : !inc || !displayDetail ? (
            <div className="py-16 text-center text-sm text-[var(--text-3)]">
              {t('未找到事件记录', 'Incident not found')}
            </div>
          ) : (
            <>
              {isClosed && (
                <div className="flex items-start gap-2.5 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">
                      {t('原始事实已锁定（只读）', 'Closed & Read-Only Facts')}
                    </div>
                    <div className="mt-0.5">
                      {t(
                        `由 ${inc.closedByName} 于 ${formatLocalTime(inc.closedAt, inc.projectTimezone)} 异人复核关闭：${inc.closeNote}`,
                        `Closed by ${inc.closedByName} at ${formatLocalTime(inc.closedAt, inc.projectTimezone)}: ${inc.closeNote}`,
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 1: OVERVIEW, TRIAGE, CONTROLS, EVIDENCE, CLOSE/ADDENDA */}
              {tab === 'overview' && (
                <div className="space-y-5">
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      <IncidentTypeBadge type={inc.incidentType} />
                      <span>{inc.projectName}</span>
                      {inc.crewName && <span>{inc.crewName}</span>}
                      <span>{inc.location}</span>
                      <span className="tabular-nums">
                        {formatLocalTime(inc.occurredAt, inc.projectTimezone)} ({inc.projectTimezone})
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                        <div className="text-[11px] text-[var(--text-3)]">{t('报告人', 'Reporter')}</div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                          <UserAvatar userid={inc.reporterId} name={inc.reporterName} size={18} clickable />
                          <span className="truncate">{inc.reporterName || '—'}</span>
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                        <div className="text-[11px] text-[var(--text-3)]">{t('安全负责人', 'Safety Mgr')}</div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                          <UserAvatar userid={inc.safetyManagerId} name={inc.safetyManagerName} size={18} clickable />
                          <span className="truncate">{inc.safetyManagerName || '—'}</span>
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                        <div className="text-[11px] text-[var(--text-3)]">{t('伤害等级', 'Injury Level')}</div>
                        <div className="mt-1 text-xs font-medium text-[var(--text)]">
                          {injuryLevelLabel(inc.injuryLevel, t)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                        <div className="text-[11px] text-[var(--text-3)]">{t('涉事人数 / 重复关联', 'People / Repeat')}</div>
                        <div className="mt-1 text-xs font-medium tabular-nums text-[var(--text)]">
                          {inc.peopleCount} {t('人', 'ppl')}
                          {inc.isRepeat && (
                            <span className="ml-1.5 text-[var(--warning-text)]">
                              {t('重复', 'Repeat')} {inc.relatedIncidentNo}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[var(--fill-subtle)] p-3.5 text-[13px] leading-relaxed text-[var(--text)]">
                      <div className="mb-1 text-xs font-semibold text-[var(--text-2)]">
                        {t('现场经过', 'Facts Description')}
                      </div>
                      <p className="whitespace-pre-wrap">{inc.description || '—'}</p>
                      {inc.immediateAction && (
                        <div className="mt-2.5 border-t border-[var(--separator)] pt-2.5">
                          <span className="text-xs font-semibold text-[var(--text-2)]">
                            {t('已采取应急措施：', 'Immediate Action: ')}
                          </span>
                          <span>{inc.immediateAction}</span>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Triage / Severity Governance */}
                  {!isClosed && (
                    <form onSubmit={(e) => void handleTriage(e)} className="space-y-3 border-t border-[var(--separator)] pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[13px] font-semibold text-[var(--text)]">
                          {t('分级确认与严重度变更', 'Triage & Severity Governance')}
                        </h3>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {t('升级须录依据 · 降级须安全负责人审批', 'Upgrade needs basis · Downgrade needs Safety Mgr')}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-2)]">
                            {t('严重等级', 'Severity')}
                          </label>
                          <AppSelect
                            value={triageSeverity}
                            onValueChange={setTriageSeverity}
                            options={[
                              { value: 'minor', label: t('轻微 Minor', 'Minor') },
                              { value: 'moderate', label: t('一般 Moderate', 'Moderate') },
                              { value: 'major', label: t('较大 Major', 'Major') },
                              { value: 'critical', label: t('重大 Critical', 'Critical') },
                              { value: 'emergency', label: t('紧急 Emergency', 'Emergency') },
                            ]}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-2)]">
                            {t('伤害等级', 'Injury Level')}
                          </label>
                          <AppSelect
                            value={triageInjury}
                            onValueChange={setTriageInjury}
                            options={[
                              { value: 'none', label: t('无伤害', 'None') },
                              { value: 'first_aid', label: t('现场急救', 'First Aid') },
                              { value: 'medical_treatment', label: t('医疗处理（可记录）', 'Medical Treatment') },
                              { value: 'restricted_work', label: t('受限作业（可记录）', 'Restricted Work') },
                              { value: 'lost_time', label: t('损工伤害（可记录）', 'Lost Time') },
                              { value: 'fatality', label: t('工亡（可记录）', 'Fatality') },
                            ]}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={triageReason}
                          onChange={(e) => setTriageReason(e.target.value)}
                          placeholder={t(
                            '变更严重度时必填：升级事实依据或安全负责人降级审批理由',
                            'Required when changing severity: upgrade factual basis or downgrade approval note',
                          )}
                          className="sf-input flex-1"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                        >
                          {t('保存分级', 'Save Triage')}
                        </button>
                      </div>
                      {displayDetail.severityChanges.length > 0 && (
                        <div className="space-y-1 text-xs text-[var(--text-2)]">
                          {displayDetail.severityChanges.map((sc) => (
                            <div key={sc.id} className="rounded-lg bg-[var(--fill-subtle)] px-3 py-1.5">
                              <span className="font-medium text-[var(--text)]">
                                {sc.fromSeverity} → {sc.toSeverity} ({sc.direction === 'upgrade' ? t('升级', 'Upgrade') : t('降级审批', 'Downgrade')})
                              </span>
                              <span className="ml-2">{sc.basis}</span>
                              <span className="ml-2 text-[var(--text-3)]">— {sc.approverName}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </form>
                  )}

                  {/* Scene Controls (Rescue / Isolation) */}
                  <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[13px] font-semibold text-[var(--text)]">
                        {t('现场救援与隔离控制', 'Scene Controls & Isolation')} ({displayDetail.sceneControls.length})
                      </h3>
                    </div>
                    <div className="space-y-2">
                      {displayDetail.sceneControls.map((ctrl) => (
                        <div
                          key={ctrl.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {ctrl.autoGenerated && (
                                <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[10px] font-semibold text-[var(--danger-text)]">
                                  {t('紧急自动派发', 'Auto-Dispatched')}
                                </span>
                              )}
                              <span className="text-[13px] font-medium text-[var(--text)]">
                                {ctrl.title}
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--text-3)]">
                              {ctrl.zone} · {ctrl.ownerName} {ctrl.notes ? `· ${ctrl.notes}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void openHostAddTask({
                                  name: `[安全隔离] ${ctrl.title}`,
                                  lines: [
                                    `关联事件：${inc.incidentNo} · ${inc.title}`,
                                    `控制区域：${ctrl.zone}`,
                                    `说明：${ctrl.notes || '请立即核实并完成隔离措施'}`,
                                  ],
                                })
                              }
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] sf-hover-fill"
                            >
                              {t('转任务', 'Add Task')}
                            </button>
                            {!isClosed && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleToggleControl(
                                    ctrl.id,
                                    ctrl.status === 'completed' ? 'in_progress' : 'completed',
                                  )
                                }
                                className={`inline-flex h-7 items-center rounded-lg px-2.5 text-[11px] font-medium ${
                                  ctrl.status === 'completed'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : 'bg-[var(--fill-button)] text-[var(--text)] sf-hover-fill'
                                }`}
                              >
                                {ctrl.status === 'completed'
                                  ? t('已完成', 'Completed')
                                  : t('标记完成', 'Complete')}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {!isClosed && (
                      <form onSubmit={(e) => void handleAddControl(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <AppSelect
                            value={ctrlType}
                            onValueChange={setCtrlType}
                            options={[
                              { value: 'isolation', label: t('警戒隔离', 'Isolation') },
                              { value: 'lockout', label: t('断电挂牌', 'LOTO') },
                              { value: 'evacuation', label: t('人员疏散', 'Evacuation') },
                              { value: 'rescue', label: t('应急救援', 'Rescue') },
                              { value: 'barricade', label: t('围挡封存', 'Barricade') },
                            ]}
                          />
                        </div>
                        <input
                          type="text"
                          value={ctrlTitle}
                          onChange={(e) => setCtrlTitle(e.target.value)}
                          placeholder={t('新增现场隔离或保护措施...', 'Add scene control...')}
                          className="sf-input sm:col-span-6"
                        />
                        <button
                          type="submit"
                          disabled={busy || !ctrlTitle.trim()}
                          className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill sm:col-span-3 disabled:opacity-50"
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          {t('派发控制', 'Add Control')}
                        </button>
                      </form>
                    )}
                  </section>

                  {/* Evidence Gallery */}
                  <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[13px] font-semibold text-[var(--text)]">
                        {t('现场照片与证据清单', 'Field Evidence')} ({displayDetail.evidence.length})
                      </h3>
                      {!isClosed && (
                        <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] sf-hover-fill">
                          <Camera className="h-3.5 w-3.5" />
                          <span>{t('上传证据', 'Upload')}</span>
                          <input
                            type="file"
                            accept="image/*,.pdf,.txt,.csv"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              if (f) void handleEvidenceUpload(f)
                            }}
                          />
                        </label>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {displayDetail.evidence.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => void handlePreviewEvidence(ev.id)}
                          className="flex items-center gap-2.5 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-left sf-hover-fill"
                        >
                          <Camera className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-[var(--text)]">
                              {ev.title}
                            </div>
                            <div className="truncate text-[11px] text-[var(--text-3)]">
                              {ev.fileName} · {ev.uploadedByName} · {ev.locationNote || ev.evidenceType}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Close / Reopen / Post-Close Append-Only Addenda */}
                  <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                    {!isClosed ? (
                      <div className="space-y-2.5 rounded-xl bg-[var(--fill-subtle)] p-3.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                            <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                            <span>{t('异人复核关闭事件', 'Independent Closure Review')}</span>
                          </div>
                          {isSelfReporter && (
                            <span className="text-[11px] font-medium text-[var(--danger-text)]">
                              {t('您是事件发起人，不能自审关闭', 'Reporter cannot self-close')}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            value={closeNote}
                            onChange={(e) => setCloseNote(e.target.value)}
                            placeholder={t(
                              '填写复核关闭结论（须全部整改通过或豁免，且复核人不同于发起人）',
                              'Enter closure review note (all actions verified & independent reviewer)',
                            )}
                            className="sf-input flex-1"
                          />
                          <button
                            type="button"
                            disabled={busy || isSelfReporter || !closeNote.trim()}
                            onClick={() => void handleCloseIncident()}
                            className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                          >
                            {t('复核并关闭', 'Review & Close')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <h3 className="text-[13px] font-semibold text-[var(--text)]">
                            {t('关闭后追加补充版本（原始事实不变）', 'Post-Close Append-Only Addenda')} ({displayDetail.addenda.length})
                          </h3>
                          {displayDetail.addenda.map((ad) => (
                            <div key={ad.id} className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs">
                              <div className="flex items-center justify-between text-[var(--text-2)]">
                                <span className="font-semibold text-[var(--primary-text)]">
                                  v{ad.versionNo} · {ad.reason}
                                </span>
                                <span>{ad.authorName}</span>
                              </div>
                              <p className="mt-1 text-[var(--text)]">{ad.content}</p>
                            </div>
                          ))}
                          <form onSubmit={(e) => void handleAppendAddendum(e)} className="space-y-2">
                            <input
                              type="text"
                              value={addendumReason}
                              onChange={(e) => setAddendumReason(e.target.value)}
                              placeholder={t('补充原因（如：第三方复测报告归档）', 'Addendum reason')}
                              className="sf-input"
                            />
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                value={addendumContent}
                                onChange={(e) => setAddendumContent(e.target.value)}
                                placeholder={t('追加补充说明内容...', 'Supplemental version details...')}
                                className="sf-input flex-1"
                              />
                              <button
                                type="submit"
                                disabled={busy || !addendumReason.trim() || !addendumContent.trim()}
                                className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                              >
                                {t('追加版本', 'Append Version')}
                              </button>
                            </div>
                          </form>
                        </div>

                        <div className="flex flex-col gap-2 rounded-xl bg-[var(--warning-soft)] p-3 sm:flex-row">
                          <input
                            type="text"
                            value={reopenReason}
                            onChange={(e) => setReopenReason(e.target.value)}
                            placeholder={t('发现新证据或整改复发？填写重开原因...', 'Reason to reopen closed incident...')}
                            className="sf-input flex-1"
                          />
                          <button
                            type="button"
                            disabled={busy || !reopenReason.trim()}
                            onClick={() => void handleReopenIncident()}
                            className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--warning)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{t('重开事件', 'Reopen')}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* TAB 2: RESTRICTED PEOPLE & ACL */}
              {tab === 'people' && (
                <div className="space-y-5">
                  <div
                    className={`flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs ${
                      displayDetail.canViewPeoplePii
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    }`}
                  >
                    <Shield className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {displayDetail.canViewPeoplePii
                          ? t('当前身份具备医疗/人事隐私查看权限', 'Authorized Medical / HR Privacy Access')
                          : t('受限隐私隔离：伤者姓名与医疗详情对普通角色脱敏隐藏', 'Privacy Isolated: Personal & Medical Details Masked')}
                      </div>
                      <div className="mt-0.5 opacity-90">
                        {t(
                          '伤者信息与普通事件严格分表存放，受独立授权表保护；公开看板与导出文件永不包含个人隐私。',
                          'Stored in an isolated table guarded by explicit ACL; dashboards and exports never include PII.',
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {displayDetail.people.length === 0 ? (
                      <div className="rounded-xl bg-[var(--fill-subtle)] py-8 text-center text-xs text-[var(--text-3)]">
                        {t('暂无涉事/伤者隐私登记记录', 'No person records logged')}
                      </div>
                    ) : (
                      displayDetail.people.map((p) => (
                        <div
                          key={p.id}
                          className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-semibold text-[var(--text)]">
                                {p.masked ? t('受限人员（*** 脱敏）', 'Restricted (*** Masked)') : p.fullName}
                              </span>
                              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                                {p.personRole}
                              </span>
                              <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] text-[var(--warning-text)]">
                                {injuryLevelLabel(p.injuryLevel, t)}
                              </span>
                            </div>
                            <span className="text-xs text-[var(--text-3)]">
                              {p.crewName} · {t(`损工 ${p.lostWorkdays} 天`, `${p.lostWorkdays} lost day(s)`)}
                            </span>
                          </div>
                          {!p.masked && (
                            <div className="text-xs text-[var(--text-2)] space-y-0.5">
                              {(p.contactPhone || p.hospitalName) && (
                                <div>
                                  {p.contactPhone && <span>{t('联系：', 'Phone: ')}{p.contactPhone}</span>}
                                  {p.hospitalName && <span className="ml-3">{t('就诊：', 'Hospital: ')}{p.hospitalName}</span>}
                                </div>
                              )}
                              {p.medicalNotes && <div>{p.medicalNotes}</div>}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {!isClosed && (displayDetail.canViewPeoplePii || me?.isSafetyManager || me?.isAdmin) && (
                    <form onSubmit={(e) => void handleAddPerson(e)} className="space-y-3 border-t border-[var(--separator)] pt-4">
                      <h3 className="text-[13px] font-semibold text-[var(--text)]">
                        {t('登记受限涉事/伤者记录', 'Record Restricted Person')}
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <input
                          type="text"
                          required
                          value={personName}
                          onChange={(e) => setPersonName(e.target.value)}
                          placeholder={t('姓名 *', 'Full Name *')}
                          className="sf-input"
                        />
                        <AppSelect
                          value={personRole}
                          onValueChange={setPersonRole}
                          options={[
                            { value: 'injured', label: t('伤者', 'Injured') },
                            { value: 'involved', label: t('涉事人员', 'Involved') },
                            { value: 'witness', label: t('现场证人', 'Witness') },
                            { value: 'rescuer', label: t('救援人员', 'Rescuer') },
                          ]}
                        />
                        <AppSelect
                          value={personInjury}
                          onValueChange={setPersonInjury}
                          options={[
                            { value: 'none', label: t('无伤害', 'None') },
                            { value: 'first_aid', label: t('现场急救', 'First Aid') },
                            { value: 'medical_treatment', label: t('医疗处理', 'Medical Treatment') },
                            { value: 'restricted_work', label: t('受限作业', 'Restricted Work') },
                            { value: 'lost_time', label: t('损工伤害', 'Lost Time') },
                          ]}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          value={personPhone}
                          onChange={(e) => setPersonPhone(e.target.value)}
                          placeholder={t('联系电话（仅授权可见）', 'Contact phone (restricted)')}
                          className="sf-input"
                        />
                        <input
                          type="text"
                          value={personMedical}
                          onChange={(e) => setPersonMedical(e.target.value)}
                          placeholder={t('伤害部位与急诊/留观备注', 'Injury & medical notes')}
                          className="sf-input"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy || !personName.trim()}
                        className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                      >
                        {t('保存至受限表', 'Save Restricted Record')}
                      </button>
                    </form>
                  )}

                  {(me?.isSafetyManager || me?.isAdmin || displayDetail.canViewPeoplePii) && (
                    <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                        <UserCheck className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>{t('隐私访问授权表（ACL）', 'Privacy Authorization Table (ACL)')}</span>
                      </h3>
                      <div className="space-y-1.5">
                        {displayDetail.peopleAcl.map((a) => (
                          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                            <div className="flex items-center gap-2">
                              <UserAvatar userid={a.userid} name={a.userName} size={18} />
                              <span className="font-medium text-[var(--text)]">{a.userName}</span>
                              <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                                {a.incidentId === '*' ? t('全局医疗/人事', 'Global') : t('单案授权', 'Incident')} · {a.roleScope}
                              </span>
                            </div>
                            <span className="text-[var(--text-3)]">{a.reason}</span>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={(e) => void handleGrantAcl(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                          <UserPicker
                            userid={aclUser.userid}
                            name={aclUser.name}
                            onChange={setAclUser}
                            placeholder={t('选择授权成员', 'Select member')}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <AppSelect
                            value={aclScope}
                            onValueChange={setAclScope}
                            options={[
                              { value: 'medical', label: t('医疗角色', 'Medical') },
                              { value: 'hr', label: t('人事角色', 'HR') },
                              { value: 'safety_lead', label: t('安全主管', 'Safety Lead') },
                            ]}
                          />
                        </div>
                        <input
                          type="text"
                          value={aclReason}
                          onChange={(e) => setAclReason(e.target.value)}
                          placeholder={t('授权事由 *', 'Reason *')}
                          className="sf-input sm:col-span-3"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill sm:col-span-2"
                        >
                          {t('授权', 'Grant')}
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: INVESTIGATION, 5-WHY, BARRIERS & ROOT CAUSES */}
              {tab === 'investigation' && (
                <form onSubmit={(e) => void handleSaveInvestigation(e)} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-[var(--text)]">
                        {t('时间线、5-Why 与屏障根因分析', 'Timeline, 5-Why & Barrier Analysis')}
                      </h3>
                      <p className="text-xs text-[var(--text-3)]">
                        {t(
                          '必须区分直接原因、根本原因与系统因素，禁止将“未遵守规程”作为唯一结论',
                          'Distinguish direct, root, and system factors; never cite non-compliance alone',
                        )}
                      </p>
                    </div>
                    <div className="w-40">
                      <AppSelect
                        value={invMethodology}
                        onValueChange={(v) => setInvMethodology(v as typeof invMethodology)}
                        disabled={isClosed}
                        options={[
                          { value: 'combined', label: t('5-Why + 屏障综合', '5-Why + Barrier') },
                          { value: 'five_why', label: '5-Why' },
                          { value: 'barrier_analysis', label: t('屏障分析', 'Barrier Analysis') },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Timeline */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-2)]">
                        {t('事件时间线', 'Event Timeline')}
                      </span>
                      {!isClosed && (
                        <button
                          type="button"
                          onClick={() =>
                            setInvTimeline([...invTimeline, { at: '', event: '', source: '', verified: true }])
                          }
                          className="text-xs font-medium text-[var(--primary-text)]"
                        >
                          + {t('添加节点', 'Add Event')}
                        </button>
                      )}
                    </div>
                    {invTimeline.map((item, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <input
                          type="text"
                          disabled={isClosed}
                          value={item.at}
                          onChange={(e) => {
                            const next = [...invTimeline]
                            next[idx] = { ...item, at: e.target.value }
                            setInvTimeline(next)
                          }}
                          placeholder="09:35"
                          className="sf-input sm:col-span-3"
                        />
                        <input
                          type="text"
                          disabled={isClosed}
                          value={item.event}
                          onChange={(e) => {
                            const next = [...invTimeline]
                            next[idx] = { ...item, event: e.target.value }
                            setInvTimeline(next)
                          }}
                          placeholder={t('事实节点描述', 'Factual event')}
                          className="sf-input sm:col-span-6"
                        />
                        <input
                          type="text"
                          disabled={isClosed}
                          value={item.source}
                          onChange={(e) => {
                            const next = [...invTimeline]
                            next[idx] = { ...item, source: e.target.value }
                            setInvTimeline(next)
                          }}
                          placeholder={t('证据来源', 'Source')}
                          className="sf-input sm:col-span-3"
                        />
                      </div>
                    ))}
                  </div>

                  {/* 5-Why */}
                  <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-2)]">
                        {t('5-Why 逐层追问', '5-Why Analysis')}
                      </span>
                      {!isClosed && invFiveWhy.length < 5 && (
                        <button
                          type="button"
                          onClick={() =>
                            setInvFiveWhy([
                              ...invFiveWhy,
                              { step: invFiveWhy.length + 1, question: '', answer: '' },
                            ])
                          }
                          className="text-xs font-medium text-[var(--primary-text)]"
                        >
                          + {t('追问一层', 'Add Why')}
                        </button>
                      )}
                    </div>
                    {invFiveWhy.map((w, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          disabled={isClosed}
                          value={w.question}
                          onChange={(e) => {
                            const next = [...invFiveWhy]
                            next[idx] = { ...w, question: e.target.value }
                            setInvFiveWhy(next)
                          }}
                          placeholder={`Why #${idx + 1}`}
                          className="sf-input"
                        />
                        <input
                          type="text"
                          disabled={isClosed}
                          value={w.answer}
                          onChange={(e) => {
                            const next = [...invFiveWhy]
                            next[idx] = { ...w, answer: e.target.value }
                            setInvFiveWhy(next)
                          }}
                          placeholder={t('事实回答', 'Factual answer')}
                          className="sf-input"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Barriers */}
                  <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-2)]">
                        {t('安全屏障有效性分析', 'Barrier Effectiveness')}
                      </span>
                      {!isClosed && (
                        <button
                          type="button"
                          onClick={() =>
                            setInvBarriers([...invBarriers, { barrier: '', status: 'failed', note: '' }])
                          }
                          className="text-xs font-medium text-[var(--primary-text)]"
                        >
                          + {t('添加屏障', 'Add Barrier')}
                        </button>
                      )}
                    </div>
                    {invBarriers.map((b, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <input
                          type="text"
                          disabled={isClosed}
                          value={b.barrier}
                          onChange={(e) => {
                            const next = [...invBarriers]
                            next[idx] = { ...b, barrier: e.target.value }
                            setInvBarriers(next)
                          }}
                          placeholder={t('安全屏障名称', 'Barrier name')}
                          className="sf-input sm:col-span-5"
                        />
                        <div className="sm:col-span-3">
                          <AppSelect
                            disabled={isClosed}
                            value={b.status}
                            onValueChange={(v) => {
                              const next = [...invBarriers]
                              next[idx] = { ...b, status: v as BarrierItem['status'] }
                              setInvBarriers(next)
                            }}
                            options={[
                              { value: 'intact', label: t('有效拦截', 'Intact') },
                              { value: 'weak', label: t('薄弱', 'Weak') },
                              { value: 'failed', label: t('失效', 'Failed') },
                              { value: 'missing', label: t('缺失', 'Missing') },
                            ]}
                          />
                        </div>
                        <input
                          type="text"
                          disabled={isClosed}
                          value={b.note}
                          onChange={(e) => {
                            const next = [...invBarriers]
                            next[idx] = { ...b, note: e.target.value }
                            setInvBarriers(next)
                          }}
                          placeholder={t('评估说明', 'Assessment note')}
                          className="sf-input sm:col-span-4"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Root Causes (Direct / Root / System) */}
                  <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-2)]">
                        {t('原因归类（直接 / 根因 / 系统因素）', 'Root Causes (Direct / Root / System)')}
                      </span>
                      {!isClosed && (
                        <button
                          type="button"
                          onClick={() =>
                            setRcDrafts([
                              ...rcDrafts,
                              { causeCategory: 'system', factorCode: 'procedure_gap', description: '', evidenceRef: '' },
                            ])
                          }
                          className="text-xs font-medium text-[var(--primary-text)]"
                        >
                          + {t('添加原因', 'Add Cause')}
                        </button>
                      )}
                    </div>
                    {rcDrafts.map((rc, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <AppSelect
                            disabled={isClosed}
                            value={rc.causeCategory}
                            onValueChange={(v) => {
                              const next = [...rcDrafts]
                              next[idx] = { ...rc, causeCategory: v as 'direct' | 'root' | 'system' }
                              setRcDrafts(next)
                            }}
                            options={[
                              { value: 'direct', label: t('直接原因', 'Direct') },
                              { value: 'root', label: t('根本原因', 'Root') },
                              { value: 'system', label: t('系统因素', 'System') },
                            ]}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <AppSelect
                            disabled={isClosed}
                            value={rc.factorCode}
                            onValueChange={(v) => {
                              const next = [...rcDrafts]
                              next[idx] = { ...rc, factorCode: v }
                              setRcDrafts(next)
                            }}
                            options={[
                              { value: 'engineering_design', label: t('工程设计/选型', 'Engineering') },
                              { value: 'equipment_integrity', label: t('设备/料具完好', 'Equipment') },
                              { value: 'procedure_gap', label: t('规程/制度缺口', 'Procedure Gap') },
                              { value: 'supervision', label: t('现场监护/巡检', 'Supervision') },
                              { value: 'training_competency', label: t('培训与资质', 'Training') },
                              { value: 'environment_layout', label: t('作业环境布局', 'Environment') },
                              { value: 'non_compliance', label: t('未遵守规程', 'Non-Compliance') },
                            ]}
                          />
                        </div>
                        <input
                          type="text"
                          disabled={isClosed}
                          value={rc.description}
                          onChange={(e) => {
                            const next = [...rcDrafts]
                            next[idx] = { ...rc, description: e.target.value }
                            setRcDrafts(next)
                          }}
                          placeholder={t('原因描述', 'Cause description')}
                          className="sf-input sm:col-span-6"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                      {t('调查综合结论', 'Investigation Findings Summary')}
                    </label>
                    <textarea
                      disabled={isClosed}
                      value={invFindings}
                      onChange={(e) => setInvFindings(e.target.value)}
                      rows={3}
                      className="sf-textarea"
                    />
                  </div>

                  {!isClosed && (
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                      >
                        {t('保存调查与根因', 'Save Investigation')}
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* TAB 4: CORRECTIVE ACTIONS & VERIFICATION AUTO-REOPEN */}
              {tab === 'actions' && (
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    {displayDetail.correctiveActions.length === 0 ? (
                      <div className="rounded-xl bg-[var(--fill-subtle)] py-8 text-center text-xs text-[var(--text-3)]">
                        {t('尚未派发整改措施', 'No corrective actions yet')}
                      </div>
                    ) : (
                      displayDetail.correctiveActions.map((act) => (
                        <div
                          key={act.id}
                          className="rounded-xl bg-[var(--fill-subtle)] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-[var(--text-3)]">
                                  {act.actionNo}
                                </span>
                                <HierarchyBadge type={act.hierarchyType} />
                                <ActionStatusBadge status={act.status} />
                                {act.reopenCount > 0 && (
                                  <span className="text-[11px] font-medium text-[var(--danger-text)]">
                                    {t(`重开 ${act.reopenCount} 次`, `Reopened ×${act.reopenCount}`)}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[13px] font-semibold text-[var(--text)]">
                                {act.title}
                              </div>
                              <div className="mt-0.5 text-xs text-[var(--text-2)]">
                                {t('验证标准：', 'Criteria: ')}
                                {act.verificationCriteria}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                                <span>{t('责任人：', 'Owner: ')}{act.ownerName}</span>
                                <span className="tabular-nums">{t('截止：', 'Due: ')}{act.dueDate}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void openHostAddTask({
                                    name: `[安全整改] ${act.title}`,
                                    lines: [
                                      `关联事件：${inc.incidentNo} · ${inc.title}`,
                                      `整改编号：${act.actionNo}（截止 ${act.dueDate}）`,
                                      `验证标准：${act.verificationCriteria}`,
                                    ],
                                  })
                                }
                                className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] sf-hover-fill"
                              >
                                {t('转任务', 'Add Task')}
                              </button>
                              {!isClosed && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVerifyingActionId(
                                      verifyingActionId === act.id ? null : act.id,
                                    )
                                    setVerifyResult('pass')
                                    setVerifyReason('')
                                  }}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                                >
                                  <ClipboardCheck className="h-3.5 w-3.5" />
                                  <span>{t('验证结论', 'Verify')}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline verification panel */}
                          {verifyingActionId === act.id && (
                            <div className="space-y-2 border-t border-[var(--separator)] pt-2.5">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                <div className="sm:col-span-4">
                                  <AppSelect
                                    value={verifyResult}
                                    onValueChange={(v) => setVerifyResult(v as 'pass' | 'fail' | 'waived')}
                                    options={[
                                      { value: 'pass', label: t('通过 Pass', 'Pass') },
                                      { value: 'fail', label: t('失败 Fail（自动重开）', 'Fail (Auto-Reopen)') },
                                      { value: 'waived', label: t('豁免 Waived', 'Waived') },
                                    ]}
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={verifyReason}
                                  onChange={(e) => setVerifyReason(e.target.value)}
                                  placeholder={t('必填：现场复验结论与证据依据', 'Required: verification rationale & evidence')}
                                  className="sf-input sm:col-span-6"
                                />
                                <button
                                  type="button"
                                  disabled={busy || !verifyReason.trim()}
                                  onClick={() => void handleVerifyAction(act.id)}
                                  className={`inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg px-3 text-xs font-medium text-white sm:col-span-2 disabled:opacity-50 ${
                                    verifyResult === 'fail'
                                      ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                                      : 'bg-[var(--brand)] sf-hover-primary'
                                  }`}
                                >
                                  {t('提交', 'Submit')}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Verification History */}
                          {act.verifications.length > 0 && (
                            <div className="space-y-1 border-t border-[var(--separator)] pt-2">
                              {act.verifications.map((v) => (
                                <div key={v.id} className="flex items-start gap-2 text-xs">
                                  {v.result === 'fail' ? (
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                                  ) : (
                                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                                  )}
                                  <div className="min-w-0 flex-1 text-[var(--text-2)]">
                                    <span className="font-semibold text-[var(--text)]">
                                      [{v.result.toUpperCase()}]
                                    </span>{' '}
                                    {v.reason}{' '}
                                    <span className="text-[var(--text-3)]">
                                      — {v.verifierName} ({formatLocalTime(v.verifiedAt, inc.projectTimezone)})
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {/* New Corrective Action Form */}
                  {!isClosed && (
                    <form onSubmit={(e) => void handleAddAction(e)} className="space-y-3 border-t border-[var(--separator)] pt-4">
                      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                        <ListChecks className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>{t('新增四级整改措施', 'Add Corrective Action')}</span>
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          required
                          value={actTitle}
                          onChange={(e) => setActTitle(e.target.value)}
                          placeholder={t('整改措施标题 *', 'Action title *')}
                          className="sf-input"
                        />
                        <AppSelect
                          value={actHierarchy}
                          onValueChange={setActHierarchy}
                          options={[
                            { value: 'engineering', label: t('工程控制（优先）', 'Engineering') },
                            { value: 'administrative', label: t('管理措施', 'Administrative') },
                            { value: 'training', label: t('培训教育', 'Training') },
                            { value: 'ppe', label: t('个人防护 PPE', 'PPE') },
                          ]}
                        />
                      </div>
                      <input
                        type="text"
                        required
                        value={actCriteria}
                        onChange={(e) => setActCriteria(e.target.value)}
                        placeholder={t('验收与验证标准 *（例：全楼层摇测绝缘 ≥1MΩ 并附复检照片）', 'Verification criteria *')}
                        className="sf-input"
                      />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <UserPicker
                          userid={actOwner.userid}
                          name={actOwner.name}
                          onChange={setActOwner}
                          placeholder={t('选择整改责任人', 'Select owner')}
                        />
                        <div className="min-w-0">
                          <input
                            type="date"
                            required
                            value={actDueDate}
                            onChange={(e) => setActDueDate(e.target.value)}
                            className="sf-input"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={busy || !actTitle.trim() || !actCriteria.trim()}
                          className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                        >
                          {t('派发整改措施', 'Assign Action')}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* TAB 5: REGULATORY PACKETS & AUDIT LOG */}
              {tab === 'regulatory' && (
                <div className="space-y-5">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                        <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>{t('脱敏监管报送准备包', 'Anonymized Regulatory Packets')}</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="sf-no-print inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] sf-hover-fill"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{t('打印摘要', 'Print')}</span>
                      </button>
                    </div>

                    {displayDetail.regulatoryPackets.map((pkt) => (
                      <div key={pkt.id} className="rounded-xl bg-[var(--fill-subtle)] p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {pkt.packetNo}
                          </span>
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            {pkt.jurisdiction} · {pkt.status}
                          </span>
                        </div>
                        <p className="leading-relaxed text-[var(--text-2)]">
                          {pkt.anonymizedSummary}
                        </p>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {t(`证据清单 ${pkt.evidenceManifest.length} 项 · 准备人 ${pkt.preparedByName}`, `${pkt.evidenceManifest.length} evidence item(s) · Prepared by ${pkt.preparedByName}`)}
                        </div>
                      </div>
                    ))}

                    <form onSubmit={(e) => void handleGeneratePacket(e)} className="sf-no-print grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        value={pktJurisdiction}
                        onChange={(e) => setPktJurisdiction(e.target.value)}
                        placeholder={t('报送主管机关', 'Jurisdiction / Authority')}
                        className="sf-input sm:col-span-5"
                      />
                      <div className="sm:col-span-4">
                        <AppSelect
                          value={pktType}
                          onValueChange={setPktType}
                          options={[
                            { value: 'work_safety_authority', label: t('应急/安监报送包', 'Work Safety Authority') },
                            { value: 'environmental_agency', label: t('环保主管报送包', 'Environmental Agency') },
                            { value: 'insurance_notice', label: t('保险理赔通知包', 'Insurance Notice') },
                            { value: 'internal_brief', label: t('集团内部通报', 'Internal Brief') },
                          ]}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary sm:col-span-3"
                      >
                        {t('生成报送包', 'Generate Packet')}
                      </button>
                    </form>
                  </div>

                  {/* Audit Trail */}
                  <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                    <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                      <History className="h-4 w-4 text-[var(--text-2)]" />
                      <span>{t('不可篡改审计追踪', 'Append-Only Audit Log')}</span>
                    </h3>
                    <div className="space-y-1.5">
                      {displayDetail.auditLogs.map((a) => (
                        <div
                          key={a.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-medium text-[var(--text)]">
                              {a.action}
                            </span>
                            <span className="ml-2 text-[var(--text-2)]">{a.actorName}</span>
                          </div>
                          <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                            {formatLocalTime(a.createdAt, inc.projectTimezone)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
