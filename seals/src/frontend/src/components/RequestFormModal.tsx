import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  FileText,
  Lock,
  MapPin,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserChip } from '@/components/SealBadges'
import {
  createRequestApi,
  fetchDooTaskProjects,
  uploadAttachmentApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_DOC_TYPES,
  ALL_STAMP_METHODS,
  defaultReturnDatetimeLocal,
  formatFileSize,
} from '@/lib/domain'
import {
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AlertSettings,
  DocType,
  DooTaskProjectLite,
  RequestMode,
  SealRecord,
  StampMethod,
  UploadedFileRecord,
  UserLite,
} from '@/lib/types'

interface ApproverRow {
  roleLabel: string
  user: UserLite
}

export function RequestFormModal({
  open,
  seals,
  initialSealId,
  settings,
  onClose,
  onCreated,
}: {
  open: boolean
  seals: Array<SealRecord>
  initialSealId: string | null
  settings: AlertSettings | null
  onClose: () => void
  onCreated: (newRequestId: string) => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [mode, setMode] = useState<RequestMode>('onsite')
  const [selectedSealIds, setSelectedSealIds] = useState<Array<string>>([])
  const [docTitle, setDocTitle] = useState('')
  const [docType, setDocType] = useState<DocType>('contract')
  const [counterparty, setCounterparty] = useState('')
  const [amount, setAmount] = useState('')
  const [copies, setCopies] = useState('2')
  const [stampMethod, setStampMethod] = useState<StampMethod>('both')
  const [department, setDepartment] = useState('')
  const [reason, setReason] = useState('')
  const [projectId, setProjectId] = useState<string>('')
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])

  // Outing fields
  const [expectedReturnAt, setExpectedReturnAt] = useState('')
  const [outingLocation, setOutingLocation] = useState('')
  const [companion, setCompanion] = useState<UserLite | null>(null)
  const [companionManual, setCompanionManual] = useState('')

  // Approval chain & draft files
  const [approvers, setApprovers] = useState<Array<ApproverRow>>([])
  const [draftFiles, setDraftFiles] = useState<Array<UploadedFileRecord>>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [dirty, setDirty] = useState(false)
  const latestSealsRef = useRef(seals)
  latestSealsRef.current = seals
  const latestSettingsRef = useRef(settings)
  latestSettingsRef.current = settings

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let unregister: (() => void) | null = null
    void registerBeforeClose('当前表单有未保存的修改，确定离开吗？').then(
      (off) => {
        if (disposed) off()
        else unregister = off
      },
    )
    return () => {
      disposed = true
      unregister?.()
    }
  }, [open, dirty])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    setMode('onsite')
    setDocTitle('')
    setDocType('contract')
    setCounterparty('')
    setAmount('')
    setCopies('2')
    setStampMethod('both')
    setDepartment('')
    setReason('')
    setProjectId('')
    setExpectedReturnAt(defaultReturnDatetimeLocal())
    setOutingLocation('')
    setCompanion(null)
    setCompanionManual('')
    setDraftFiles([])

    const currentSeals = latestSealsRef.current
    const currentSettings = latestSettingsRef.current
    if (initialSealId) {
      const target = currentSeals.find((s) => s.id === initialSealId)
      if (target && target.status !== 'disabled') {
        setSelectedSealIds([target.id])
      } else {
        setSelectedSealIds([])
      }
    } else {
      const firstAvail = currentSeals.find((s) => s.status === 'in_stock')
      setSelectedSealIds(firstAvail ? [firstAvail.id] : [])
    }

    const defaultChain: Array<ApproverRow> = []
    if (currentSettings && currentSettings.defaultLegalApproverId > 0) {
      defaultChain.push({
        roleLabel: '法务/印章保管人',
        user: {
          userid: currentSettings.defaultLegalApproverId,
          nickname: currentSettings.defaultLegalApproverName,
          avatar: currentSettings.defaultLegalApproverAvatar,
        },
      })
    }
    setApprovers(defaultChain)

    void fetchDooTaskProjects()
      .then((res) => setProjects(res.items ?? []))
      .catch(() => {})
  }, [open, initialSealId])

  function toggleSeal(seal: SealRecord) {
    if (seal.status === 'disabled') {
      void showToast('warning', `印章「${seal.name}」已停用/挂失，无法选用`)
      return
    }
    if (mode === 'outing' && !seal.allowOuting) {
      void showToast('warning', `印章「${seal.name}」不允许外带，仅限现场用印`)
      return
    }
    setSelectedSealIds((prev) =>
      prev.includes(seal.id)
        ? prev.filter((id) => id !== seal.id)
        : [...prev, seal.id],
    )
  }

  function handleModeChange(nextMode: RequestMode) {
    setMode(nextMode)
    if (nextMode === 'outing') {
      // Remove any seals that disallow outing
      setSelectedSealIds((prev) =>
        prev.filter((id) => {
          const s = seals.find((x) => x.id === id)
          return s ? s.allowOuting : false
        }),
      )
    }
  }

  async function handlePickCompanion() {
    const picked = await pickDooTaskUsers({
      selected: companion ? [companion.userid] : [],
      max: 1,
    })
    if (picked.status === 'picked' && picked.users.length > 0) {
      setCompanion(picked.users[0])
      setCompanionManual(picked.users[0].nickname)
      setDirty(true)
    } else if (picked.status === 'unsupported') {
      await showToast('info', '未连接宿主通讯录，请直接输入同行监督人姓名')
    }
  }

  async function handleAddApprover(roleLabel: string) {
    const picked = await pickDooTaskUsers({ max: 1 })
    if (picked.status === 'picked' && picked.users.length > 0) {
      const u = picked.users[0]
      setApprovers((prev) => [...prev, { roleLabel, user: u }])
      setDirty(true)
    } else if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内选择审批人')
    }
  }

  async function handleUploadDraft(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      for (const f of Array.from(files)) {
        const res = await uploadAttachmentApi(f, 'draft')
        setDraftFiles((prev) => [...prev, res.file])
      }
      await showToast('success', '待盖章文件已上传')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (selectedSealIds.length === 0) {
      await showToast('warning', '请至少选择一枚印章')
      return
    }
    if (!docTitle.trim()) {
      await showToast('warning', '请填写用印文件名称')
      return
    }
    if (mode === 'outing') {
      if (!expectedReturnAt) {
        await showToast('warning', '请填写预计归还时间')
        return
      }
      if (!outingLocation.trim()) {
        await showToast('warning', '请填写外带使用地点')
        return
      }
      if (!companion && !companionManual.trim()) {
        await showToast('warning', '请指定或填写同行监督人')
        return
      }
    }

    const linkedProject = projects.find((p) => String(p.id) === projectId)

    setSubmitting(true)
    try {
      const res = await createRequestApi({
        mode,
        sealIds: selectedSealIds,
        docTitle: docTitle.trim(),
        docType,
        counterparty: counterparty.trim(),
        amount: Number(amount) || 0,
        copies: Math.max(1, Number(copies) || 1),
        stampMethod,
        projectId: linkedProject ? linkedProject.id : null,
        projectName: linkedProject ? linkedProject.name : '',
        department: department.trim(),
        reason: reason.trim(),
        expectedReturnAt: mode === 'outing' ? expectedReturnAt : '',
        outingLocation: mode === 'outing' ? outingLocation.trim() : '',
        companionId: mode === 'outing' ? (companion?.userid ?? 0) : 0,
        companionName:
          mode === 'outing'
            ? companion?.nickname || companionManual.trim()
            : '',
        companionAvatar: mode === 'outing' ? (companion?.avatar ?? '') : '',
        draftFileIds: draftFiles.map((f) => f.id),
        approvalSteps: approvers.map((a) => ({
          roleLabel: a.roleLabel,
          approverId: a.user.userid,
          approverName: a.user.nickname,
          approverAvatar: a.user.avatar,
        })),
      })
      setDirty(false)
      await showToast('success', `已提交用印申请 ${res.request.requestNo}`)
      onCreated(res.request.id)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const selectedRequireProof = selectedSealIds.some(
    (id) => seals.find((s) => s.id === id)?.requireProof,
  )

  if (!rendered) return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        onInput={() => setDirty(true)}
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[660px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header */}
        <div className="sl-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
            aria-label="关闭"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            {t('newRequest')}
          </h3>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Mode Segmented Toggle */}
          <div className="grid grid-cols-2 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => handleModeChange('onsite')}
              className={`flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition ${
                mode === 'onsite'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Building2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span className="leading-none">现场用印</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('outing')}
              className={`flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition ${
                mode === 'outing'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 text-[var(--warning-text)]" />
              <span className="leading-none">印章外带借出</span>
            </button>
          </div>

          {/* Multi-Select Seals */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                选用印章（支持多选组合，如公章 + 法人章）*
              </label>
              {selectedRequireProof && (
                <span className="text-[11px] font-medium text-[var(--primary-text)]">
                  已选印章需强制上传盖章后留底扫描件
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {seals.map((seal) => {
                const picked = selectedSealIds.includes(seal.id)
                const disabledByLoss = seal.status === 'disabled'
                const disabledByOutingRule =
                  mode === 'outing' && !seal.allowOuting
                const alreadyCheckedOut =
                  mode === 'outing' && seal.status === 'checked_out'
                const blocked = disabledByLoss || disabledByOutingRule
                return (
                  <button
                    key={seal.id}
                    type="button"
                    disabled={blocked}
                    onClick={() => toggleSeal(seal)}
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                      picked
                        ? 'border-[var(--brand)] bg-[var(--primary-soft)]'
                        : 'border-[var(--separator)] bg-[var(--fill-subtle)] hover:bg-[var(--fill)]'
                    } disabled:opacity-45`}
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        picked
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--text-4)] bg-[var(--block)]'
                      }`}
                    >
                      {picked && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {seal.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                        <span className="font-mono">{seal.sealCode}</span>
                        <span>{seal.keeperName}</span>
                        {disabledByLoss && (
                          <span className="inline-flex items-center gap-0.5 text-[var(--danger-text)]">
                            <Lock className="h-3 w-3" />
                            已停用
                          </span>
                        )}
                        {disabledByOutingRule && !disabledByLoss && (
                          <span className="text-[var(--warning-text)]">
                            禁止外带
                          </span>
                        )}
                        {alreadyCheckedOut && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-[var(--danger-text)]">
                            <AlertTriangle className="h-3 w-3" />
                            已被 {seal.currentBorrowerName} 借出
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Document Details */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                用印文件名称 *
              </label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="如 2026 年度云服务采购协议"
                className="sl-input"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                文件类型
              </label>
              <AppSelect
                value={docType}
                onValueChange={(v) => setDocType(v as DocType)}
                options={ALL_DOC_TYPES.map((dt) => ({
                  value: dt,
                  label: t(`doc_${dt}`),
                }))}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                对方单位名称
              </label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder="签约或收文单位全称"
                className="sl-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                涉及金额（元）
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0（无金额可留空）"
                className="sl-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  用印份数
                </label>
                <input
                  type="number"
                  min="1"
                  max="999"
                  value={copies}
                  onChange={(e) => setCopies(e.target.value)}
                  className="sl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  盖章方式
                </label>
                <AppSelect
                  value={stampMethod}
                  onValueChange={(v) => setStampMethod(v as StampMethod)}
                  options={ALL_STAMP_METHODS.map((m) => ({
                    value: m,
                    label: t(`method_${m}`),
                  }))}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                申请部门
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="如 华南销售部 / 供应链部"
                className="sl-input"
              />
            </div>

            {projects.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  关联工作区项目（可选）
                </label>
                <AppSelect
                  value={projectId}
                  onValueChange={setProjectId}
                  placeholder="不关联项目"
                  options={[
                    { value: '', label: '不关联项目' },
                    ...projects.map((p) => ({
                      value: String(p.id),
                      label: p.name,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          {/* Outing Required Section */}
          {mode === 'outing' && (
            <div className="space-y-3 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                <MapPin className="h-3.5 w-3.5" />
                <span>外带借出内控信息（必填）</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                    预计归还时间 *
                  </label>
                  <input
                    type="datetime-local"
                    value={expectedReturnAt}
                    onChange={(e) => setExpectedReturnAt(e.target.value)}
                    className="sl-input bg-[var(--block)]"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                    同行监督人 *
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={companionManual}
                      onChange={(e) => {
                        setCompanionManual(e.target.value)
                        if (companion && e.target.value !== companion.nickname) {
                          setCompanion(null)
                        }
                      }}
                      placeholder="填写或选人"
                      className="sl-input bg-[var(--block)]"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickCompanion()}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] sl-hover-block"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>选人</span>
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                    外带使用地点 *
                  </label>
                  <input
                    type="text"
                    value={outingLocation}
                    onChange={(e) => setOutingLocation(e.target.value)}
                    placeholder="如 客户总部签约室 / 银行柜台 / 政务服务中心"
                    className="sl-input bg-[var(--block)]"
                    required
                  />
                </div>
              </div>
            </div>
          )}

          {/* Reason */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              用印事由与骑缝/盖章位置说明
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="简述文件背景、合同审批流转情况及具体盖章页码要求..."
              className="sl-textarea"
              rows={2}
            />
          </div>

          {/* Multi-Level Approval Chain */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--text-2)]">
                审批链（部门负责人 → 法务/印章保管人）
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleAddApprover('部门负责人')}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] sl-hover-fill"
                >
                  <Plus className="h-3 w-3 shrink-0" />
                  <span>加部门负责人</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddApprover('法务/印章保管人')}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] sl-hover-fill"
                >
                  <Plus className="h-3 w-3 shrink-0" />
                  <span>加法务/保管人</span>
                </button>
              </div>
            </div>
            {approvers.length === 0 ? (
              <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs text-[var(--text-3)]">
                未手动指定审批人时，将默认流转至默认法务审批人或印章保管人审批
              </div>
            ) : (
              <div className="space-y-1.5">
                {approvers.map((row, idx) => (
                  <div
                    key={`${row.user.userid}-${idx}`}
                    className="flex items-center justify-between rounded-xl bg-[var(--fill-subtle)] px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                        <span>{idx + 1}</span>
                      </span>
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        {row.roleLabel}
                      </span>
                      <UserChip
                        userid={row.user.userid}
                        name={row.user.nickname}
                        avatar={row.user.avatar}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setApprovers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Draft File Upload */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('uploadDraft')}
              </label>
              <span className="text-[11px] text-[var(--text-3)]">
                {t('uploadHint')}
              </span>
            </div>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-subtle)] px-4 py-3 text-xs font-medium text-[var(--text-2)] transition hover:border-[var(--brand)] hover:text-[var(--primary-text)]">
              <Upload className="h-4 w-4" />
              <span>
                {uploading ? '正在上传校验...' : '点击选择待盖章 PDF 或图片文件'}
              </span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                multiple
                onChange={(e) => void handleUploadDraft(e)}
                className="hidden"
                disabled={uploading}
              />
            </label>
            {draftFiles.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {draftFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                      <span className="truncate text-[var(--text)]">
                        {f.originalName}
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                        {formatFileSize(f.sizeBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftFiles((prev) =>
                          prev.filter((x) => x.id !== f.id),
                        )
                      }
                      className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
          style={{
            paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text-2)] sl-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-5 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
          >
            {submitting ? t('submitting') : t('submit')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
