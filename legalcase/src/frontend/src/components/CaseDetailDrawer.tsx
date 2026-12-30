import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  History,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  ShieldOff,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import {
  hostConfirm,
  hostCreateTask,
  hostFetchUsers,
  hostSelectUsers,
  hostToast,
  isHostEnvironment,
} from '@/lib/dootask'
import { formatMoney, useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { CaseDetailResponse, UserProfile } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  caseStatusTone,
  deadlineStatusTone,
  privilegeTone,
} from './CommonUI'

type DetailTab =
  | 'overview'
  | 'deadlines'
  | 'evidence'
  | 'documents'
  | 'external'
  | 'team'
  | 'audit'

const VALID_DETAIL_TABS: DetailTab[] = [
  'overview',
  'deadlines',
  'evidence',
  'documents',
  'external',
  'team',
  'audit',
]

export default function CaseDetailDrawer({
  open,
  caseId,
  initialTab = 'overview',
  user,
  onClose,
  onMutated,
}: {
  open: boolean
  caseId: string | null
  initialTab?: string
  user: UserProfile | null
  onClose: () => void
  onMutated: () => void
}) {
  const { t, lang } = useI18n()
  const [detail, setDetail] = useState<CaseDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<DetailTab>('overview')

  // Sub-forms state
  const [conflictNotes, setConflictNotes] = useState('')
  const [openDocket, setOpenDocket] = useState('')
  const [openForum, setOpenForum] = useState('')
  const [openHearing, setOpenHearing] = useState('')

  // Deadline form
  const [dlTitle, setDlTitle] = useState('')
  const [dlCategory, setDlCategory] = useState('statutory')
  const [dlCalendar, setDlCalendar] = useState('CN_STATUTORY')
  const [dlBaseDate, setDlBaseDate] = useState('2026-06-01')
  const [dlDays, setDlDays] = useState('15')
  const [dlGrace, setDlGrace] = useState('0')
  const [editingDlId, setEditingDlId] = useState<string | null>(null)
  const [editDlDate, setEditDlDate] = useState('')
  const [editDlReason, setEditDlReason] = useState('')
  const [editDlVersion, setEditDlVersion] = useState(1)

  // Evidence form
  const [evTitle, setEvTitle] = useState('')
  const [evSource, setEvSource] = useState('')
  const [evCategory, setEvCategory] = useState('electronic')
  const [evPreservation, setEvPreservation] = useState('notarized')
  const [evHash, setEvHash] = useState('')
  const [evFileKey, setEvFileKey] = useState('')
  const [evFileName, setEvFileName] = useState('')
  const [evFileSize, setEvFileSize] = useState(0)
  const [evFileMime, setEvFileMime] = useState('')
  const [uploading, setUploading] = useState(false)

  // Document form
  const [docTitle, setDocTitle] = useState('')
  const [docType, setDocType] = useState('pleading')
  const [docSummary, setDocSummary] = useState('')
  const [docContent, setDocContent] = useState('')
  const [docExtVisible, setDocExtVisible] = useState(false)
  const [revTargetDocId, setRevTargetDocId] = useState('')

  // External grant form
  const [extName, setExtName] = useState('')
  const [extFirm, setExtFirm] = useState('')
  const [extEmail, setExtEmail] = useState('')
  const [extDays, setExtDays] = useState('14')

  // Closing & preservation form
  const [closeRetention, setCloseRetention] = useState('2035-12-31')
  const [closeFeeRef, setCloseFeeRef] = useState('')
  const [closeSummary, setCloseSummary] = useState('')
  const [presSummary, setPresSummary] = useState('')
  const [presDetail, setPresDetail] = useState('')

  // Manual member fallback
  const [memberUid, setMemberUid] = useState('')
  const [memberName, setMemberName] = useState('')
  const [memberRole, setMemberRole] = useState('co_counsel')
  const [memberPriv, setMemberPriv] = useState(true)

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const data = await api.getCaseDetail(id)
      setDetail(data)
      setOpenDocket(data.case.externalDocketNo || '')
      setOpenForum(data.case.forum || '')
      setOpenHearing(data.case.hearingDate || '')
      setCloseRetention(data.case.retentionUntil || '2035-12-31')
      setCloseFeeRef(data.case.feeReference || `FEE-${data.case.caseNo}`)
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '加载案件详情失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && caseId) {
      const nextTab = (VALID_DETAIL_TABS as string[]).includes(initialTab)
        ? (initialTab as DetailTab)
        : 'overview'
      setTab(nextTab)
      setEditingDlId(null)
      setRevTargetDocId('')
      void loadDetail(caseId)
    }
  }, [open, caseId, initialTab])

  const display = useFrozenSnapshot(detail, open)
  const c = display?.case
  const isClosed = c?.status === 'closed'
  const isConflictHold = c?.status === 'conflict_hold'

  const refreshAll = async () => {
    if (caseId) await loadDetail(caseId)
    onMutated()
  }

  const handleResolveConflict = async (decision: 'cleared' | 'waived' | 'blocked') => {
    if (!c) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认利益冲突合规裁定' : 'Confirm Compliance Decision',
      content:
        lang === 'zh'
          ? `确定将案件 ${c.caseNo} 的利益冲突裁定为「${decision}」？`
          : `Set conflict decision for ${c.caseNo} to ${decision}?`,
    })
    if (!ok) return
    try {
      await api.runOrResolveConflict(c.id, {
        decision,
        resolutionNotes: conflictNotes.trim() || `合规裁定：${decision}`,
      })
      await hostToast('success', lang === 'zh' ? '利益冲突审查结果已更新' : 'Conflict decision recorded')
      setConflictNotes('')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleOpenCase = async () => {
    if (!c) return
    try {
      await api.openCase(c.id, {
        externalDocketNo: openDocket.trim(),
        forum: openForum.trim(),
        hearingDate: openHearing.trim(),
        stage: 'pleading',
        activateNow: true,
      })
      await hostToast('success', lang === 'zh' ? '案件已正式立项进入审理' : 'Matter opened')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '立项失败')
    }
  }

  const handleCloseCase = async () => {
    if (!c) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认结案并生成只读归档包' : 'Confirm Case Closure',
      content:
        lang === 'zh'
          ? `结案后案件 ${c.caseNo} 将锁定为只读归档态并自动撤销全部外部律师链接，仅允许追加保全事件。是否继续？`
          : `Closing ${c.caseNo} locks the case read-only and revokes all external grants. Continue?`,
    })
    if (!ok) return
    try {
      await api.closeCase(c.id, {
        retentionUntil: closeRetention.trim(),
        feeReference: closeFeeRef.trim(),
        closingSummary: closeSummary.trim() || '强制结案清单核验通过，生成只读归档包。',
      })
      await hostToast('success', lang === 'zh' ? '案件已结案归档' : 'Case archived & closed')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '结案校验未通过')
    }
  }

  const handleAddDeadline = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c || !dlTitle.trim()) return
    try {
      await api.createDeadline(c.id, {
        title: dlTitle.trim(),
        category: dlCategory,
        calendarCode: dlCalendar,
        baseDate: dlBaseDate,
        statutoryDays: Number(dlDays || '0'),
        graceDays: Number(dlGrace || '0'),
      })
      setDlTitle('')
      await hostToast('success', lang === 'zh' ? '已按法定日历登记期限' : 'Statutory deadline added')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '添加期限失败')
    }
  }

  const handleSaveDeadlineEdit = async () => {
    if (!editingDlId || !editDlDate || !editDlReason.trim()) {
      await hostToast('warning', lang === 'zh' ? '修改期限须填写新日期与变更理由' : 'Date & reason required')
      return
    }
    try {
      await api.updateDeadline(editingDlId, {
        action: 'modify',
        dueDate: editDlDate,
        changeReason: editDlReason.trim(),
        expectedVersion: editDlVersion,
      })
      setEditingDlId(null)
      setEditDlReason('')
      await hostToast('success', lang === 'zh' ? '期限已更新并保留前值与理由' : 'Deadline updated')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '期限并发修改失败')
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !c) return
    setUploading(true)
    try {
      const up = await api.uploadAttachment(c.id, file, 'evidence')
      setEvFileKey(up.fileKey)
      setEvFileName(up.originalName)
      setEvFileSize(up.sizeBytes)
      setEvFileMime(up.mimeType)
      setEvHash(up.sha256Hash)
      await hostToast('success', lang === 'zh' ? '附件已上传并计算 SHA-256 摘要' : 'Attachment uploaded & hashed')
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '附件上传失败')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c || !evTitle.trim() || !evSource.trim()) return
    try {
      const created = await api.createEvidence(c.id, {
        title: evTitle.trim(),
        category: evCategory,
        source: evSource.trim(),
        preservationStatus: evPreservation,
        sha256Hash: evHash.trim(),
        fileKey: evFileKey,
        fileName: evFileName,
        fileSize: evFileSize,
        fileMime: evFileMime,
      })
      if (created.duplicateHashWarning) {
        await hostToast(
          'warning',
          lang === 'zh'
            ? `已登记 ${created.evidenceNo}：检测到与 ${created.duplicateOfNo} 相同 SHA-256，已保留独立来源`
            : `Duplicate SHA-256 with ${created.duplicateOfNo}; provenance preserved`,
        )
      } else {
        await hostToast('success', lang === 'zh' ? `已登记保全证据 ${created.evidenceNo}` : 'Evidence preserved')
      }
      setEvTitle('')
      setEvSource('')
      setEvHash('')
      setEvFileKey('')
      setEvFileName('')
      setEvFileSize(0)
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '登记证据失败')
    }
  }

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c) return
    if (!revTargetDocId && !docTitle.trim()) return
    try {
      await api.createDocument(c.id, {
        documentId: revTargetDocId,
        title: docTitle.trim(),
        docType,
        changeSummary: docSummary.trim(),
        contentText: docContent.trim(),
        isExternalVisible: docExtVisible,
      })
      setDocTitle('')
      setDocSummary('')
      setDocContent('')
      setRevTargetDocId('')
      await hostToast('success', lang === 'zh' ? '文书版本已创建' : 'Document revision saved')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '保存文书失败')
    }
  }

  const handleReviewDoc = async (
    docId: string,
    action: 'submit_review' | 'approve' | 'reject' | 'issue',
    revNo: number,
  ) => {
    if (action === 'issue') {
      const ok = await hostConfirm({
        title: lang === 'zh' ? '确认签发对外文书' : 'Issue Legal Document',
        content:
          lang === 'zh'
            ? `签发后 Rev ${revNo} 将永久锁定不可覆盖，后续修改仅能出具更正版本。是否确认签发？`
            : `Once issued, Rev ${revNo} becomes immutable and can only be superseded by a correction revision. Proceed?`,
      })
      if (!ok) return
    }
    try {
      await api.reviewDocument(docId, {
        action,
        revisionNo: revNo,
        comment: action === 'issue' ? '核准正式签发' : `执行 ${action}`,
      })
      await hostToast('success', lang === 'zh' ? '文书审阅状态已更新' : 'Document updated')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '审阅失败')
    }
  }

  const handleCreateGrant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c || !extName.trim()) return
    try {
      const visibleDocIds = (display?.documents || [])
        .filter((d) => d.isExternalVisible)
        .map((d) => d.id)
      await api.createExternalGrant(c.id, {
        counselName: extName.trim(),
        firmName: extFirm.trim(),
        counselEmail: extEmail.trim(),
        scope: 'review_and_upload',
        allowedDocIds: visibleDocIds,
        expiresInDays: Number(extDays || '14'),
      })
      setExtName('')
      setExtFirm('')
      setExtEmail('')
      await hostToast('success', lang === 'zh' ? '已签发外部律师短期受限空间链接' : 'External portal grant issued')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '签发失败')
    }
  }

  const handleRevokeGrant = async (grantId: string, counselName: string) => {
    if (!c) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '撤销外部律师短链' : 'Revoke External Link',
      content:
        lang === 'zh'
          ? `确定立即撤销外部律师「${counselName}」的受限访问链接？撤销后原链接将即时失效。`
          : `Immediately revoke portal access for ${counselName}?`,
    })
    if (!ok) return
    try {
      await api.revokeExternalGrant(c.id, grantId)
      await hostToast('success', lang === 'zh' ? '已撤销外部访问链接' : 'Grant revoked')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '撤销失败')
    }
  }

  const handlePickHostMember = async () => {
    if (!c) return
    const picked = await hostSelectUsers({ max: 1 })
    if (!picked || picked.length === 0) return
    const uid = picked[0]
    const map = await hostFetchUsers([uid])
    const info = map.get(uid)
    try {
      await api.upsertMember(c.id, {
        userid: uid,
        userName: info?.nickname || `成员#${uid}`,
        role: memberRole,
        canViewPrivileged: memberPriv,
      })
      await hostToast('success', lang === 'zh' ? '已添加办案成员' : 'Member assigned')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '分派失败')
    }
  }

  const handleAddManualMember = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c || !memberUid) return
    try {
      await api.upsertMember(c.id, {
        userid: Number(memberUid),
        userName: memberName.trim() || `成员#${memberUid}`,
        role: memberRole,
        canViewPrivileged: memberPriv,
      })
      setMemberUid('')
      setMemberName('')
      await hostToast('success', lang === 'zh' ? '已更新办案团队成员' : 'Member updated')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '更新失败')
    }
  }

  const handleRevokeMember = async (uid: number, name: string) => {
    if (!c) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '撤销成员案件访问权' : 'Revoke Member Access',
      content:
        lang === 'zh'
          ? `撤销 ${name} 的未来访问权限（历史办案快照与审计记录将完整保留）？`
          : `Revoke future access for ${name} while retaining audit history?`,
    })
    if (!ok) return
    try {
      await api.upsertMember(c.id, { userid: uid, userName: name, revoke: true })
      await hostToast('success', lang === 'zh' ? '已撤销访问并保留历史快照' : 'Access revoked')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleAppendPreservation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!c || !presSummary.trim()) return
    try {
      await api.appendPreservationEvent(c.id, {
        summary: presSummary.trim(),
        detail: presDetail.trim(),
      })
      setPresSummary('')
      setPresDetail('')
      await hostToast('success', lang === 'zh' ? '已追加档案保全事件' : 'Preservation event appended')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '追加失败')
    }
  }

  const copyExternalLink = async (token: string) => {
    const url = `${window.location.origin}/apps/legalcase/?externalToken=${encodeURIComponent(token)}`
    try {
      await navigator.clipboard.writeText(url)
      await hostToast('success', lang === 'zh' ? '外部律师受限链接已复制' : 'External portal URL copied')
    } catch {
      await hostToast('info', url)
    }
  }

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: lang === 'zh' ? '案情与流转' : 'Overview' },
    {
      id: 'deadlines',
      label: `${lang === 'zh' ? '期限' : 'Deadlines'} (${display?.deadlines.length ?? 0})`,
    },
    {
      id: 'evidence',
      label: `${lang === 'zh' ? '证据' : 'Evidence'} (${display?.evidence.length ?? 0})`,
    },
    {
      id: 'documents',
      label: `${lang === 'zh' ? '文书' : 'Docs'} (${display?.documents.length ?? 0})`,
    },
    {
      id: 'external',
      label: `${lang === 'zh' ? '外聘' : 'External'} (${display?.externalGrants.length ?? 0})`,
    },
    {
      id: 'team',
      label: `${lang === 'zh' ? '团队' : 'Team'} (${display?.members.length ?? 0})`,
    },
    { id: 'audit', label: lang === 'zh' ? '审计与保全' : 'Audit' },
  ]

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={c ? `${c.caseNo} · ${c.title}` : t('loading')}
      subtitle={
        c
          ? `${c.jurisdiction}${c.forum ? ` · ${c.forum}` : ''}${c.externalDocketNo ? ` · 外部案号 ${c.externalDocketNo}` : ''}`
          : undefined
      }
      widthClass="md:w-[760px]"
      footer={
        c ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <StatusPill label={t(`status_${c.status}`)} tone={caseStatusTone(c.status)} />
              <StatusPill label={t(`priv_${c.privilegeLevel}`)} tone={privilegeTone(c.privilegeLevel)} />
            </div>
            <div className="flex items-center gap-2">
              {isHostEnvironment() ? (
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    void hostCreateTask({
                      name: `[案件跟进] ${c.caseNo} ${c.title}`,
                      lines: [
                        `法域：${c.jurisdiction} | 机构：${c.forum || '-'}`,
                        `外部案号：${c.externalDocketNo || '-'} | 开庭日：${c.hearingDate || '-'}`,
                        `案情摘要：${c.summary || '-'}`,
                      ],
                    })
                  }
                >
                  {lang === 'zh' ? '转任务跟进' : 'Create Task'}
                </SecondaryButton>
              ) : null}
              <SecondaryButton onClick={onClose}>
                {lang === 'zh' ? '关闭' : 'Close'}
              </SecondaryButton>
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && !display ? (
        <div className="py-16 text-center text-sm text-[var(--text-3)]">{t('loading')}</div>
      ) : !c || !display ? null : (
        <div className="space-y-4">
          {/* Sub-tab bar inside drawer */}
          <div className="lc-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-[28px] shrink-0 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === item.id
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === item.id
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW & LIFECYCLE */}
          {tab === 'overview' && (
            <div className="space-y-4">
              {/* Conflict Hold Banner */}
              {isConflictHold && (
                <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[13px] font-semibold text-[var(--danger-text)]">
                        {lang === 'zh'
                          ? '利益冲突命中 · 立项与特权策略已冻结'
                          : 'Conflict Hold Active · Opening & Privileged Strategy Frozen'}
                      </div>
                      {display.conflictChecks[0] ? (
                        <p className="text-xs text-[var(--text)]">
                          {display.conflictChecks[0].matchReason}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {(user?.isAdmin || user?.isCompliance) ? (
                    <div className="space-y-2 pt-1">
                      <input
                        className="lc-input"
                        value={conflictNotes}
                        onChange={(e) => setConflictNotes(e.target.value)}
                        placeholder={
                          lang === 'zh'
                            ? '填写合规审查意见（如：已取得书面豁免并设隔离墙）'
                            : 'Compliance resolution notes...'
                        }
                      />
                      <div className="flex flex-wrap gap-2">
                        <PrimaryButton
                          size="sm"
                          onClick={() => void handleResolveConflict('cleared')}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '审查无冲突（解冻）' : 'Clear Conflict'}
                        </PrimaryButton>
                        <SecondaryButton
                          size="sm"
                          onClick={() => void handleResolveConflict('waived')}
                        >
                          {lang === 'zh' ? '豁免放行（解冻）' : 'Waive & Unhold'}
                        </SecondaryButton>
                        <SecondaryButton
                          size="sm"
                          danger
                          onClick={() => void handleResolveConflict('blocked')}
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '维持阻断' : 'Keep Blocked'}
                        </SecondaryButton>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Intake -> Open panel */}
              {c.status === 'intake' && (user?.isAdmin || user?.isLegalHead) && (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {lang === 'zh'
                      ? '利益冲突已解除 · 登记外部案号并正式立项'
                      : 'Conflict Cleared · Open Matter'}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      className="lc-input"
                      value={openDocket}
                      onChange={(e) => setOpenDocket(e.target.value)}
                      placeholder={lang === 'zh' ? '法院/仲裁外部案号' : 'External docket no.'}
                    />
                    <input
                      className="lc-input"
                      value={openForum}
                      onChange={(e) => setOpenForum(e.target.value)}
                      placeholder={lang === 'zh' ? '受理法院/仲裁委' : 'Forum'}
                    />
                    <input
                      type="date"
                      className="lc-input"
                      value={openHearing}
                      onChange={(e) => setOpenHearing(e.target.value)}
                    />
                  </div>
                  <PrimaryButton size="sm" onClick={() => void handleOpenCase()}>
                    <Scale className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '正式立项并进入审理' : 'Open & Activate Matter'}
                  </PrimaryButton>
                </div>
              )}

              {/* Key facts grid (flat --block-2 cells, never nested cards) */}
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '争议金额' : 'Dispute Amount'}
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {formatMoney(c.disputeAmountCents, c.currency)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '主办律师' : 'Lead Counsel'}
                  </div>
                  <div className="mt-1 text-sm font-semibold truncate">{c.ownerName || '-'}</div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '开庭日期' : 'Hearing Date'}
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {c.hearingDate || '-'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '当前阶段' : 'Stage'}
                  </div>
                  <div className="mt-1 text-sm font-semibold">{t(`stage_${c.stage}`)}</div>
                </div>
              </div>

              {/* Summary */}
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {lang === 'zh' ? '案情摘要' : 'Matter Summary'}
                </div>
                <p className="text-[13px] leading-relaxed text-[var(--text)]">
                  {c.summary || '-'}
                </p>
              </div>

              {/* Strategy Notes (strictly privileged!) */}
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    {lang === 'zh' ? '内部策略笔记（外部律师隔离）' : 'Privileged Strategy Notes'}
                  </span>
                  <StatusPill
                    label={t(`priv_${c.privilegeLevel}`)}
                    tone={privilegeTone(c.privilegeLevel)}
                  />
                </div>
                {c.strategyRedacted ? (
                  <p className="text-xs text-[var(--warning-text)]">
                    {lang === 'zh'
                      ? '当前处于利益冲突冻结或无特权查阅权限，内部策略笔记已自动隐藏。'
                      : 'Redacted due to conflict hold or privilege restriction.'}
                  </p>
                ) : (
                  <p className="text-[13px] leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                    {c.strategyNotes || (lang === 'zh' ? '暂无内部策略笔记' : 'No strategy notes')}
                  </p>
                )}
              </div>

              {/* Parties */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {lang === 'zh' ? '当事人清单' : 'Parties'}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {display.parties.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text)]">{p.name}</span>
                        {p.identifier ? (
                          <span className="ml-2 text-[var(--text-3)] tabular-nums">
                            {p.identifier}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusPill
                          label={p.isAdverse ? (lang === 'zh' ? '对立当事人' : 'Adverse') : (lang === 'zh' ? '我方/关联' : 'Client')}
                          tone={p.isAdverse ? 'danger' : 'info'}
                        />
                        <StatusPill label={p.role} tone="neutral" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Lifecycle Controls & Closing Checklist */}
              {!isConflictHold && (
                <div className="space-y-3 border-t border-[var(--separator)] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {lang === 'zh' ? '结案强制核验清单与归档包' : 'Mandatory Closing Checklist'}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {c.status === 'active' || c.status === 'opened' ? (
                        <>
                          <SecondaryButton
                            size="sm"
                            onClick={async () => {
                              await api.stayCase(c.id, { reason: '协商调解中止审理' })
                              await hostToast('info', lang === 'zh' ? '案件已中止审理' : 'Case stayed')
                              await refreshAll()
                            }}
                          >
                            <Pause className="h-3.5 w-3.5" />
                            {lang === 'zh' ? '中止审理' : 'Stay'}
                          </SecondaryButton>
                          <SecondaryButton
                            size="sm"
                            onClick={async () => {
                              await api.markPendingClose(c.id, '庭审结束转入结案复核')
                              await hostToast('info', lang === 'zh' ? '已转入待结案复核' : 'Marked pending close')
                              await refreshAll()
                            }}
                          >
                            {lang === 'zh' ? '转待结案' : 'Pending Close'}
                          </SecondaryButton>
                        </>
                      ) : null}
                      {c.status === 'stayed' ? (
                        <SecondaryButton
                          size="sm"
                          onClick={async () => {
                            await api.stayCase(c.id, { resume: true, reason: '恢复审理程序' })
                            await hostToast('success', lang === 'zh' ? '已恢复审理' : 'Resumed')
                            await refreshAll()
                          }}
                        >
                          <Play className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '恢复审理' : 'Resume'}
                        </SecondaryButton>
                      ) : null}
                      {c.status === 'closed' ? (
                        <SecondaryButton
                          size="sm"
                          onClick={async () => {
                            const ok = await hostConfirm({
                              title: lang === 'zh' ? '重开已归档案件' : 'Reopen Closed Case',
                              content: lang === 'zh' ? '确认因执行异议或再审原因重开该案件？' : 'Reopen this archived matter?',
                            })
                            if (!ok) return
                            await api.reopenCase(c.id, '因后续执行/再审需要重开')
                            await hostToast('success', lang === 'zh' ? '案件已重开' : 'Case reopened')
                            await refreshAll()
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '申请重开' : 'Reopen'}
                        </SecondaryButton>
                      ) : null}
                    </div>
                  </div>

                  {/* Checklist Items */}
                  <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3">
                    {display.closingChecklist.items.map((it) => (
                      <div key={it.key} className="flex items-start gap-2 text-xs">
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            it.passed
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--danger-text)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-[var(--text)]">{it.label}</span>
                          <span className="ml-2 text-[var(--text-3)]">{it.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Close Case Action Form */}
                  {!isClosed && (user?.isAdmin || user?.isLegalHead) && (
                    <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <div className="space-y-1 min-w-0">
                          <label className="text-[11px] text-[var(--text-3)]">
                            {lang === 'zh' ? '法定保留截止日' : 'Retention Until'}
                          </label>
                          <input
                            type="date"
                            className="lc-input"
                            value={closeRetention}
                            onChange={(e) => setCloseRetention(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-[var(--text-3)]">
                            {lang === 'zh' ? '外部费用引用号' : 'Fee Reference'}
                          </label>
                          <input
                            className="lc-input"
                            value={closeFeeRef}
                            onChange={(e) => setCloseFeeRef(e.target.value)}
                            placeholder="FEE-2026-0076"
                          />
                        </div>
                      </div>
                      <input
                        className="lc-input"
                        value={closeSummary}
                        onChange={(e) => setCloseSummary(e.target.value)}
                        placeholder={lang === 'zh' ? '结案归档摘要说明…' : 'Closing summary...'}
                      />
                      <PrimaryButton size="sm" onClick={() => void handleCloseCase()}>
                        <Archive className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '核验清单并结案归档' : 'Verify & Close Case'}
                      </PrimaryButton>
                    </div>
                  )}

                  {/* Read-only Closing Package Banner */}
                  {isClosed && c.closingPackage && (
                    <div className="rounded-xl bg-[var(--primary-soft)] p-3.5 text-xs space-y-1">
                      <div className="font-semibold text-[var(--primary-text)]">
                        {lang === 'zh' ? '只读结案归档包（已封存）' : 'Read-Only Closing Package'}
                      </div>
                      <div className="text-[var(--text)]">
                        {lang === 'zh' ? '归档保留至：' : 'Retention Until: '}
                        <span className="font-medium tabular-nums">{c.retentionUntil}</span>
                        {' · '}
                        {lang === 'zh' ? '费用引用：' : 'Fee Ref: '}
                        <span className="font-medium">{c.feeReference}</span>
                      </div>
                      <p className="text-[var(--text-2)]">{c.closingSummary}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DEADLINES */}
          {tab === 'deadlines' && (
            <div className="space-y-4">
              {!isClosed && !isConflictHold && (
                <form
                  onSubmit={handleAddDeadline}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {lang === 'zh' ? '按法定日历新增期限' : 'Add Statutory Deadline'}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="lc-input"
                      value={dlTitle}
                      onChange={(e) => setDlTitle(e.target.value)}
                      placeholder={lang === 'zh' ? '期限名称（如：法定15日上诉期）' : 'Deadline title'}
                      required
                    />
                    <AppSelect
                      value={dlCalendar}
                      onValueChange={setDlCalendar}
                      options={[
                        { value: 'CN_STATUTORY', label: 'CN_STATUTORY（中国法定节假日顺延）' },
                        { value: 'HK_STATUTORY', label: 'HK_STATUTORY（香港法定日历）' },
                        { value: 'US_FEDERAL', label: 'US_FEDERAL（美国联邦日历）' },
                        { value: 'WORKING_DAYS', label: 'WORKING_DAYS（纯工作日）' },
                        { value: 'CALENDAR_DAYS', label: 'CALENDAR_DAYS（自然日）' },
                      ]}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                    <div className="space-y-1 min-w-0">
                      <label className="text-[11px] text-[var(--text-3)]">
                        {lang === 'zh' ? '起算基准日' : 'Base Date'}
                      </label>
                      <input
                        type="date"
                        className="lc-input"
                        value={dlBaseDate}
                        onChange={(e) => setDlBaseDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">
                        {lang === 'zh' ? '法定天数' : 'Days'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        className="lc-input tabular-nums"
                        value={dlDays}
                        onChange={(e) => setDlDays(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">
                        {lang === 'zh' ? '宽限天数' : 'Grace'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        className="lc-input tabular-nums"
                        value={dlGrace}
                        onChange={(e) => setDlGrace(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-3)]">
                        {lang === 'zh' ? '类别' : 'Category'}
                      </label>
                      <AppSelect
                        value={dlCategory}
                        onValueChange={setDlCategory}
                        options={[
                          { value: 'statutory', label: lang === 'zh' ? '法定期限' : 'Statutory' },
                          { value: 'court_hearing', label: lang === 'zh' ? '开庭日' : 'Hearing' },
                          { value: 'evidence_exchange', label: lang === 'zh' ? '举证期限' : 'Evidence' },
                          { value: 'appeal', label: lang === 'zh' ? '上诉期' : 'Appeal' },
                          { value: 'filing', label: lang === 'zh' ? '文书提交' : 'Filing' },
                        ]}
                      />
                    </div>
                  </div>
                  <PrimaryButton type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '计算并添加期限' : 'Compute & Add'}
                  </PrimaryButton>
                </form>
              )}

              <div className="space-y-2">
                {display.deadlines.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[var(--text)]">
                            {d.title}
                          </span>
                          <StatusPill
                            label={t(`dl_${d.status}`)}
                            tone={deadlineStatusTone(d.status)}
                          />
                          <span className="text-[11px] text-[var(--text-3)]">
                            v{d.versionNo} · {d.calendarCode}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                          <span>
                            {lang === 'zh' ? '法定到期' : 'Due'}: <b>{d.dueDate}</b>
                          </span>
                          {d.graceDays > 0 ? (
                            <span>
                              {lang === 'zh' ? '含宽限' : 'Effective'}: <b>{d.effectiveDueDate}</b> (+{d.graceDays}d)
                            </span>
                          ) : null}
                          {d.previousDueDate ? (
                            <span className="text-[var(--warning-text)]">
                              {lang === 'zh' ? '前值' : 'Prev'}: {d.previousDueDate} ({d.changeReason})
                            </span>
                          ) : null}
                        </div>
                        {d.pauseReason ? (
                          <div className="mt-1 text-xs text-[var(--warning-text)]">
                            {lang === 'zh' ? '暂停原因：' : 'Paused: '}
                            {d.pauseReason}
                          </div>
                        ) : null}
                      </div>
                      {!isClosed && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!d.acknowledgedAt && d.status !== 'completed' ? (
                            <SecondaryButton
                              size="sm"
                              onClick={async () => {
                                await api.updateDeadline(d.id, {
                                  action: 'acknowledge',
                                  expectedVersion: d.version,
                                })
                                await hostToast('success', lang === 'zh' ? '已确认期限提醒' : 'Acknowledged')
                                await refreshAll()
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {t('acknowledge')}
                            </SecondaryButton>
                          ) : d.acknowledgedAt ? (
                            <StatusPill label={t('acknowledged')} tone="success" />
                          ) : null}
                          {d.status === 'pending' && (
                            <>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setEditingDlId(d.id)
                                  setEditDlDate(d.dueDate)
                                  setEditDlVersion(d.version)
                                  setEditDlReason('')
                                }}
                              >
                                {lang === 'zh' ? '变更日期' : 'Modify'}
                              </SecondaryButton>
                              <SecondaryButton
                                size="sm"
                                onClick={async () => {
                                  await api.updateDeadline(d.id, {
                                    action: 'complete',
                                    expectedVersion: d.version,
                                  })
                                  await hostToast('success', lang === 'zh' ? '期限已完结' : 'Completed')
                                  await refreshAll()
                                }}
                              >
                                {lang === 'zh' ? '完结' : 'Complete'}
                              </SecondaryButton>
                            </>
                          )}
                          {d.status === 'paused' && (
                            <SecondaryButton
                              size="sm"
                              onClick={async () => {
                                await api.updateDeadline(d.id, {
                                  action: 'resume',
                                  expectedVersion: d.version,
                                })
                                await refreshAll()
                              }}
                            >
                              {lang === 'zh' ? '恢复' : 'Resume'}
                            </SecondaryButton>
                          )}
                        </div>
                      )}
                    </div>

                    {editingDlId === d.id && (
                      <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-[var(--separator)]">
                        <div className="w-36 min-w-0">
                          <input
                            type="date"
                            className="lc-input"
                            value={editDlDate}
                            onChange={(e) => setEditDlDate(e.target.value)}
                          />
                        </div>
                        <div className="min-w-[180px] flex-1">
                          <input
                            className="lc-input"
                            value={editDlReason}
                            onChange={(e) => setEditDlReason(e.target.value)}
                            placeholder={lang === 'zh' ? '变更理由（必填，用于审计与并发乐观锁）' : 'Change reason (required)'}
                          />
                        </div>
                        <PrimaryButton size="sm" onClick={() => void handleSaveDeadlineEdit()}>
                          {t('save')}
                        </PrimaryButton>
                        <SecondaryButton size="sm" onClick={() => setEditingDlId(null)}>
                          {t('cancel')}
                        </SecondaryButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: EVIDENCE */}
          {tab === 'evidence' && (
            <div className="space-y-4">
              {!isClosed && !isConflictHold && (
                <form
                  onSubmit={handleAddEvidence}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {lang === 'zh'
                        ? '登记不可篡改证据（支持 SHA-256 重复检测与来源保全）'
                        : 'Register Evidence (Immutable Source & SHA-256)'}
                    </span>
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                      <Upload className="h-3.5 w-3.5" />
                      {uploading
                        ? t('loading')
                        : lang === 'zh'
                          ? '上传附件(≤20MB)'
                          : 'Upload (≤20MB)'}
                      <input
                        type="file"
                        className="hidden"
                        onChange={handleFileUpload}
                        disabled={uploading}
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="lc-input"
                      value={evTitle}
                      onChange={(e) => setEvTitle(e.target.value)}
                      placeholder={lang === 'zh' ? '证据名称 *' : 'Evidence title *'}
                      required
                    />
                    <input
                      className="lc-input"
                      value={evSource}
                      onChange={(e) => setEvSource(e.target.value)}
                      placeholder={lang === 'zh' ? '取得来源（录入后永久不可覆盖）*' : 'Provenance / source *'}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <AppSelect
                      value={evCategory}
                      onValueChange={setEvCategory}
                      options={[
                        { value: 'contract', label: lang === 'zh' ? '合同协议' : 'Contract' },
                        { value: 'financial', label: lang === 'zh' ? '财务凭证' : 'Financial' },
                        { value: 'notarization', label: lang === 'zh' ? '公证保全' : 'Notarization' },
                        { value: 'electronic', label: lang === 'zh' ? '电子数据' : 'Electronic' },
                        { value: 'correspondence', label: lang === 'zh' ? '往来函件' : 'Correspondence' },
                      ]}
                    />
                    <AppSelect
                      value={evPreservation}
                      onValueChange={setEvPreservation}
                      options={[
                        { value: 'collected', label: t('pres_collected') },
                        { value: 'notarized', label: t('pres_notarized') },
                        { value: 'blockchain_anchored', label: t('pres_blockchain_anchored') },
                        { value: 'sealed', label: t('pres_sealed') },
                        { value: 'submitted', label: t('pres_submitted') },
                      ]}
                    />
                    <input
                      className="lc-input font-mono text-xs"
                      value={evHash}
                      onChange={(e) => setEvHash(e.target.value)}
                      placeholder={lang === 'zh' ? 'SHA-256（留空自动生成）' : 'SHA-256 hash'}
                    />
                  </div>
                  {evFileName ? (
                    <div className="text-xs text-[var(--primary-text)]">
                      {lang === 'zh' ? '已关联附件：' : 'Attached: '}
                      {evFileName} ({Math.round(evFileSize / 1024)} KB)
                    </div>
                  ) : null}
                  <PrimaryButton type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '登记保全证据' : 'Register Evidence'}
                  </PrimaryButton>
                </form>
              )}

              <div className="space-y-2">
                {display.evidence.map((ev) => (
                  <div key={ev.id} className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono text-[var(--text-3)]">{ev.evidenceNo}</span>
                        <span className="text-[13px] font-semibold text-[var(--text)]">{ev.title}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusPill label={t(`pres_${ev.preservationStatus}`)} tone="info" />
                        <StatusPill label={t(`priv_${ev.privilegeLevel}`)} tone={privilegeTone(ev.privilegeLevel)} />
                      </div>
                    </div>
                    <div className="text-xs text-[var(--text-2)]">
                      {lang === 'zh' ? '来源：' : 'Source: '}
                      <span className="font-medium text-[var(--text)]">{ev.source}</span>
                      {' · '}
                      {lang === 'zh' ? '取得日期：' : 'Collected: '}
                      <span className="tabular-nums">{ev.collectedAt}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-3)]">
                      <span className="truncate">SHA-256: {ev.sha256Hash}</span>
                      {ev.fileKey ? (
                        <SecondaryButton
                          size="sm"
                          onClick={() => void api.downloadAttachment(ev.fileKey, ev.fileName)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '鉴权下载' : 'Download'}
                        </SecondaryButton>
                      ) : null}
                    </div>
                    {ev.duplicateHashWarning && (
                      <div className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-xs text-[var(--warning-text)]">
                        {lang === 'zh'
                          ? `重复哈希提示：与证据 ${ev.duplicateOfNo} 摘要完全一致，系统已完整保留本次独立来源与保管链记录。`
                          : `Duplicate SHA-256 detected with ${ev.duplicateOfNo}; distinct provenance preserved.`}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: DOCUMENTS & REVISIONS */}
          {tab === 'documents' && (
            <div className="space-y-4">
              {!isClosed && !isConflictHold && (
                <form
                  onSubmit={handleAddDocument}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {revTargetDocId
                        ? lang === 'zh'
                          ? '出具新版本 / 已发文书更正版（原已发版本锁定留存）'
                          : 'Create New / Correction Revision'
                        : lang === 'zh'
                          ? '起草新法律文书'
                          : 'Draft New Legal Document'}
                    </span>
                    {revTargetDocId ? (
                      <SecondaryButton size="sm" onClick={() => setRevTargetDocId('')}>
                        {lang === 'zh' ? '取消更正' : 'Cancel Revision'}
                      </SecondaryButton>
                    ) : null}
                  </div>
                  {!revTargetDocId && (
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      <input
                        className="lc-input"
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder={lang === 'zh' ? '文书标题（如：一审民事判决书）*' : 'Document title *'}
                        required
                      />
                      <AppSelect
                        value={docType}
                        onValueChange={setDocType}
                        options={[
                          { value: 'pleading', label: t('doc_pleading') },
                          { value: 'defense', label: t('doc_defense') },
                          { value: 'judgment', label: t('doc_judgment') },
                          { value: 'arbitration_award', label: t('doc_arbitration_award') },
                          { value: 'settlement', label: t('doc_settlement') },
                          { value: 'legal_opinion', label: t('doc_legal_opinion') },
                          { value: 'motion', label: t('doc_motion') },
                        ]}
                      />
                    </div>
                  )}
                  <input
                    className="lc-input"
                    value={docSummary}
                    onChange={(e) => setDocSummary(e.target.value)}
                    placeholder={lang === 'zh' ? '版本修订说明 / 更正要点' : 'Revision change summary'}
                  />
                  <textarea
                    className="lc-textarea"
                    rows={2}
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder={lang === 'zh' ? '文书正文摘要…' : 'Document excerpt...'}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!revTargetDocId ? (
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]">
                        <input
                          type="checkbox"
                          checked={docExtVisible}
                          onChange={(e) => setDocExtVisible(e.target.checked)}
                          className="accent-[var(--brand)]"
                        />
                        {lang === 'zh' ? '允许授权给外部律师查阅' : 'Allow sharing to external counsel'}
                      </label>
                    ) : <span />}
                    <PrimaryButton type="submit" size="sm">
                      <FileText className="h-3.5 w-3.5" />
                      {revTargetDocId
                        ? lang === 'zh'
                          ? '提交新版本'
                          : 'Save Revision'
                        : lang === 'zh'
                          ? '保存草稿'
                          : 'Save Draft'}
                    </PrimaryButton>
                  </div>
                </form>
              )}

              <div className="space-y-2.5">
                {display.documents.map((doc) => (
                  <div key={doc.id} className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-[var(--text-3)]">{doc.docNo}</span>
                          <span className="text-[13px] font-semibold text-[var(--text)]">{doc.title}</span>
                          <StatusPill label={t(`doc_${doc.docType}`)} tone="neutral" />
                          <StatusPill
                            label={t(`doc_status_${doc.status}`)}
                            tone={
                              doc.status === 'issued'
                                ? 'success'
                                : doc.status === 'approved'
                                  ? 'info'
                                  : 'warning'
                            }
                          />
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-3)]">
                          {doc.isExternalVisible
                            ? lang === 'zh'
                              ? '外部律师可授权查阅'
                              : 'External-shareable'
                            : lang === 'zh'
                              ? '仅内部法务可见（严禁外发）'
                              : 'Internal only'}
                        </div>
                      </div>
                      {!isClosed && (
                        <SecondaryButton
                          size="sm"
                          onClick={() => setRevTargetDocId(doc.id)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {doc.status === 'issued'
                            ? lang === 'zh'
                              ? '出更正版'
                              : 'Correction Rev'
                            : lang === 'zh'
                              ? '新版本'
                              : 'New Rev'}
                        </SecondaryButton>
                      )}
                    </div>

                    <div className="space-y-1.5 border-t border-[var(--separator)] pt-2">
                      {doc.revisions.map((rev) => (
                        <div
                          key={rev.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold tabular-nums">Rev {rev.revisionNo}</span>
                            {rev.isCorrectionOfRev > 0 ? (
                              <span className="ml-1.5 rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                {lang === 'zh'
                                  ? `更正 Rev ${rev.isCorrectionOfRev}`
                                  : `Correction of Rev ${rev.isCorrectionOfRev}`}
                              </span>
                            ) : null}
                            <span className="ml-2 text-[var(--text-2)]">{rev.changeSummary}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                              label={t(`doc_status_${rev.status}`)}
                              tone={rev.status === 'issued' ? 'success' : 'neutral'}
                            />
                            {!isClosed && rev.status === 'draft' && (
                              <SecondaryButton
                                size="sm"
                                onClick={() => void handleReviewDoc(doc.id, 'submit_review', rev.revisionNo)}
                              >
                                {lang === 'zh' ? '提审' : 'Submit'}
                              </SecondaryButton>
                            )}
                            {!isClosed &&
                              (rev.status === 'in_review' || rev.status === 'draft') &&
                              (user?.isAdmin || user?.isLegalHead) && (
                                <SecondaryButton
                                  size="sm"
                                  onClick={() => void handleReviewDoc(doc.id, 'approve', rev.revisionNo)}
                                >
                                  {lang === 'zh' ? '批准' : 'Approve'}
                                </SecondaryButton>
                              )}
                            {!isClosed &&
                              rev.status === 'approved' &&
                              (user?.isAdmin || user?.isLegalHead) && (
                                <PrimaryButton
                                  size="sm"
                                  onClick={() => void handleReviewDoc(doc.id, 'issue', rev.revisionNo)}
                                >
                                  {lang === 'zh' ? '正式发出' : 'Issue'}
                                </PrimaryButton>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: EXTERNAL COUNSEL PORTAL GRANTS */}
          {tab === 'external' && (
            <div className="space-y-4">
              {!isClosed && !isConflictHold && (user?.isAdmin || user?.isLegalHead || user?.canShareExternal) && (
                <form
                  onSubmit={handleCreateGrant}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {lang === 'zh'
                      ? '签发外部律师短期受限协作空间（自动隐藏内部策略笔记）'
                      : 'Issue Scoped External Counsel Portal Link'}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="lc-input"
                      value={extName}
                      onChange={(e) => setExtName(e.target.value)}
                      placeholder={lang === 'zh' ? '外部律师姓名 *' : 'Counsel name *'}
                      required
                    />
                    <input
                      className="lc-input"
                      value={extFirm}
                      onChange={(e) => setExtFirm(e.target.value)}
                      placeholder={lang === 'zh' ? '执业律所名称' : 'Law firm'}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="lc-input"
                      value={extEmail}
                      onChange={(e) => setExtEmail(e.target.value)}
                      placeholder={lang === 'zh' ? '联系邮箱' : 'Email'}
                    />
                    <input
                      type="number"
                      min="1"
                      max="90"
                      className="lc-input tabular-nums"
                      value={extDays}
                      onChange={(e) => setExtDays(e.target.value)}
                      placeholder={lang === 'zh' ? '有效天数 (默认 14)' : 'Valid days'}
                    />
                  </div>
                  <PrimaryButton type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '生成受限短链' : 'Generate Scoped Link'}
                  </PrimaryButton>
                </form>
              )}

              <div className="space-y-2">
                {display.externalGrants.map((g) => (
                  <div key={g.id} className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-semibold">{g.counselName}</span>
                          <span className="text-xs text-[var(--text-3)]">{g.firmName}</span>
                          <StatusPill
                            label={g.status === 'active' ? (lang === 'zh' ? '有效' : 'Active') : (lang === 'zh' ? '已撤销' : 'Revoked')}
                            tone={g.status === 'active' ? 'success' : 'danger'}
                          />
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          {lang === 'zh' ? '有效期至' : 'Expires'}: {g.expiresAt.slice(0, 10)} ·{' '}
                          {lang === 'zh' ? '访问次数' : 'Visits'}: {g.accessCount}
                        </div>
                      </div>
                      {g.status === 'active' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SecondaryButton size="sm" onClick={() => void copyExternalLink(g.token)}>
                            <Copy className="h-3.5 w-3.5" />
                            {lang === 'zh' ? '复制链接' : 'Copy URL'}
                          </SecondaryButton>
                          <SecondaryButton
                            size="sm"
                            onClick={() =>
                              window.open(
                                `/apps/legalcase/?externalToken=${encodeURIComponent(g.token)}`,
                                '_blank',
                                'noopener,noreferrer',
                              )
                            }
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {lang === 'zh' ? '预览空间' : 'Preview'}
                          </SecondaryButton>
                          <SecondaryButton
                            size="sm"
                            danger
                            onClick={() => void handleRevokeGrant(g.id, g.counselName)}
                          >
                            {lang === 'zh' ? '撤销' : 'Revoke'}
                          </SecondaryButton>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {display.externalSubmissions.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--separator)]">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    {lang === 'zh' ? '外部律师回执与意见记录' : 'External Counsel Receipts & Opinions'}
                  </div>
                  {display.externalSubmissions.map((sub) => (
                    <div key={sub.id} className="rounded-xl bg-[var(--block-2)] p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">{sub.title}</span>
                        <span className="text-[var(--text-3)] tabular-nums">{sub.createdAt.slice(0, 10)}</span>
                      </div>
                      <div className="text-[var(--text-2)]">{sub.content}</div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {sub.submitterName} · {sub.fileName || sub.submissionType}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: TEAM & PRIVILEGE ACCESS */}
          {tab === 'team' && (
            <div className="space-y-4">
              {!isClosed && (user?.isAdmin || user?.isLegalHead) && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {lang === 'zh' ? '分派办案团队与特权范围' : 'Assign Matter Team'}
                    </span>
                    {isHostEnvironment() && (
                      <PrimaryButton size="sm" onClick={() => void handlePickHostMember()}>
                        <UserPlus className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '从组织架构选人' : 'Select from Org'}
                      </PrimaryButton>
                    )}
                  </div>
                  <form onSubmit={handleAddManualMember} className="grid grid-cols-1 gap-2 md:grid-cols-12 md:items-center">
                    <div className="md:col-span-3">
                      <input
                        type="number"
                        className="lc-input"
                        value={memberUid}
                        onChange={(e) => setMemberUid(e.target.value)}
                        placeholder="User ID"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <input
                        className="lc-input"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder={lang === 'zh' ? '姓名' : 'Name'}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <AppSelect
                        value={memberRole}
                        onValueChange={setMemberRole}
                        options={[
                          { value: 'co_counsel', label: lang === 'zh' ? '协办律师' : 'Co-Counsel' },
                          { value: 'paralegal', label: lang === 'zh' ? '法务助理' : 'Paralegal' },
                          { value: 'compliance', label: lang === 'zh' ? '合规顾问' : 'Compliance' },
                          { value: 'observer', label: lang === 'zh' ? '只读观察' : 'Observer' },
                        ]}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 md:col-span-3 md:justify-end">
                      <label className="inline-flex items-center gap-1 text-xs text-[var(--text-2)] whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={memberPriv}
                          onChange={(e) => setMemberPriv(e.target.checked)}
                          className="accent-[var(--brand)]"
                        />
                        {lang === 'zh' ? '特权' : 'Priv'}
                      </label>
                      <SecondaryButton type="submit" size="sm">
                        {lang === 'zh' ? '添加' : 'Add'}
                      </SecondaryButton>
                    </div>
                  </form>
                </div>
              )}

              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {display.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span className="font-medium text-[var(--text)]">{m.userName}</span>
                      <StatusPill label={m.role} tone="neutral" />
                      {m.canViewPrivileged && m.isActive ? (
                        <StatusPill label={lang === 'zh' ? '可看特权' : 'Privileged'} tone="info" />
                      ) : null}
                      {!m.isActive ? (
                        <StatusPill label={lang === 'zh' ? '已撤权（保留快照）' : 'Revoked'} tone="danger" />
                      ) : null}
                    </div>
                    {!isClosed && m.isActive && m.role !== 'owner' && (user?.isAdmin || user?.isLegalHead) && (
                      <SecondaryButton
                        size="sm"
                        danger
                        onClick={() => void handleRevokeMember(m.userid, m.userName)}
                      >
                        {lang === 'zh' ? '撤销访问' : 'Revoke'}
                      </SecondaryButton>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 7: AUDIT TIMELINE & POST-CLOSE PRESERVATION EVENTS */}
          {tab === 'audit' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAppendPreservation}
                className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="text-xs font-semibold text-[var(--text)]">
                  {lang === 'zh'
                    ? '追加不可变档案保全事件（结案归档后仍允许追加）'
                    : 'Append Preservation Event (Allowed Post-Closure)'}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <input
                    className="lc-input"
                    value={presSummary}
                    onChange={(e) => setPresSummary(e.target.value)}
                    placeholder={lang === 'zh' ? '保全核验说明（如：年度原件封条抽检一致）*' : 'Preservation event summary *'}
                    required
                  />
                  <input
                    className="lc-input"
                    value={presDetail}
                    onChange={(e) => setPresDetail(e.target.value)}
                    placeholder={lang === 'zh' ? '档案位置/公证编号备注' : 'Vault / notary reference'}
                  />
                </div>
                <PrimaryButton type="submit" size="sm">
                  <History className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '追加保全记录' : 'Append Preservation Event'}
                </PrimaryButton>
              </form>

              <div className="space-y-2">
                {display.events.map((ev) => (
                  <div key={ev.id} className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[var(--text)]">{ev.actorName || 'System'}</span>
                        <StatusPill
                          label={ev.eventType}
                          tone={ev.isPreservationEvent ? 'success' : 'neutral'}
                        />
                      </div>
                      <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {ev.createdAt.replace('T', ' ').slice(0, 19)}
                      </span>
                    </div>
                    <p className="text-[var(--text-2)]">{ev.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </RightDrawer>
  )
}
