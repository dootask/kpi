import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Paperclip, Trash2, Upload, Users, X } from 'lucide-react'
import {
  createContractApi,
  fetchDooTaskProjects,
  updateContractApi,
  uploadContractFile,
} from '@/lib/api'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/ContractBadges'
import { useBackLayer } from '@/lib/back-intercept'
import { todayIsoDate } from '@/lib/domain'
import {
  fetchUserProfilesSafe,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  Contract,
  ContractCategory,
  ContractDirection,
  ContractStatus,
  CurrencyCode,
  DooTaskProjectLite,
  UploadedFileRef,
  UserLite,
} from '@/lib/types'

interface ContractFormModalProps {
  open: boolean
  contract?: Contract | null
  currentUser: AuthUser | null
  defaultRemindDays?: number
  onClose: () => void
  onSaved: (contract: Contract) => void
}

interface DraftState {
  contractNo: string
  title: string
  direction: ContractDirection
  category: ContractCategory
  status: ContractStatus
  counterpartyName: string
  counterpartyContact: string
  ourEntity: string
  currency: CurrencyCode
  totalAmount: string
  signDate: string
  startDate: string
  endDate: string
  autoRenew: boolean
  remindDaysBefore: string
  owner: UserLite | null
  ccUsers: Array<UserLite>
  projectId: string
  projectName: string
  notes: string
  attachments: Array<UploadedFileRef>
}

function emptyDraft(
  currentUser: AuthUser | null,
  defaultRemindDays: number,
): DraftState {
  const today = todayIsoDate()
  return {
    contractNo: '',
    title: '',
    direction: 'receivable',
    category: 'sales',
    status: 'active',
    counterpartyName: '',
    counterpartyContact: '',
    ourEntity: '',
    currency: 'CNY',
    totalAmount: '',
    signDate: today,
    startDate: today,
    endDate: '',
    autoRenew: false,
    remindDaysBefore: String(defaultRemindDays || 30),
    owner: currentUser
      ? {
          userid: currentUser.userid,
          nickname: currentUser.nickname,
          avatar: currentUser.avatar,
        }
      : null,
    ccUsers: [],
    projectId: '',
    projectName: '',
    notes: '',
    attachments: [],
  }
}

export function ContractFormModal({
  open,
  contract,
  currentUser,
  defaultRemindDays = 30,
  onClose,
  onSaved,
}: ContractFormModalProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const { rendered, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  // 退场动画期间冻结 contract / isEdit，防止弹窗关闭时标题与内容闪回“新建合同”
  const frozenContractRef = useRef<Contract | null | undefined>(contract)
  if (open) {
    frozenContractRef.current = contract
  }
  const activeContract = open ? contract : frozenContractRef.current
  const isEdit = Boolean(activeContract)
  const draftKey = `contracts_draft_v1_${currentUser?.userid ?? 0}`

  const [form, setForm] = useState<DraftState>(() =>
    emptyDraft(currentUser, defaultRemindDays),
  )
  const [draftRestored, setDraftRestored] = useState(false)
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false

    void fetchDooTaskProjects()
      .then((res) => {
        if (!cancelled) setProjects(res.items ?? [])
      })
      .catch(() => {
        if (!cancelled) setProjects([])
      })

    let nextForm: DraftState
    if (contract) {
      setDraftRestored(false)
      nextForm = {
        contractNo: contract.contractNo,
        title: contract.title,
        direction: contract.direction,
        category: contract.category,
        status: contract.status,
        counterpartyName: contract.counterpartyName,
        counterpartyContact: contract.counterpartyContact,
        ourEntity: contract.ourEntity,
        currency: contract.currency,
        totalAmount: String(contract.totalAmount || ''),
        signDate: contract.signDate,
        startDate: contract.startDate,
        endDate: contract.endDate ?? '',
        autoRenew: contract.autoRenew,
        remindDaysBefore: String(contract.remindDaysBefore),
        owner: {
          userid: contract.ownerId,
          nickname: contract.ownerName,
          avatar: contract.ownerAvatar,
        },
        ccUsers: contract.ccUsers ?? [],
        projectId: contract.projectId ? String(contract.projectId) : '',
        projectName: contract.projectName ?? '',
        notes: contract.notes ?? '',
        attachments: contract.attachments ?? [],
      }
    } else {
      let restored: DraftState | null = null
      try {
        const raw = localStorage.getItem(draftKey)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<DraftState>
          if (parsed.title || parsed.counterpartyName) {
            restored = {
              ...emptyDraft(currentUser, defaultRemindDays),
              ...parsed,
            }
          }
        }
      } catch {
        // ignore
      }
      if (restored) {
        setDraftRestored(true)
        nextForm = restored
      } else {
        setDraftRestored(false)
        nextForm = emptyDraft(currentUser, defaultRemindDays)
      }
    }
    setForm(nextForm)

    // 通过 fetchUsers 补全已选负责人与抄送人的真实头像（userimg）
    const idsToHydrate: Array<number> = []
    if (nextForm.owner && nextForm.owner.userid > 0 && !nextForm.owner.avatar) {
      idsToHydrate.push(nextForm.owner.userid)
    }
    for (const u of nextForm.ccUsers) {
      if (u.userid > 0 && !u.avatar) idsToHydrate.push(u.userid)
    }
    if (idsToHydrate.length > 0) {
      void fetchUserProfilesSafe(idsToHydrate).then((map) => {
        if (cancelled) return
        setForm((prev) => {
          const ownerHit = prev.owner ? map[prev.owner.userid] : undefined
          const nextOwner =
            prev.owner && ownerHit?.avatar && !prev.owner.avatar
              ? {
                  ...prev.owner,
                  avatar: ownerHit.avatar,
                  nickname: prev.owner.nickname || ownerHit.nickname,
                }
              : prev.owner
          let ccChanged = false
          const nextCc = prev.ccUsers.map((u) => {
            const hit = map[u.userid]
            if (hit?.avatar && !u.avatar) {
              ccChanged = true
              return {
                ...u,
                avatar: hit.avatar,
                nickname: u.nickname || hit.nickname,
              }
            }
            return u
          })
          if (nextOwner === prev.owner && !ccChanged) return prev
          return { ...prev, owner: nextOwner, ccUsers: nextCc }
        })
      })
    }

    return () => {
      cancelled = true
    }
  }, [open, contract, currentUser, defaultRemindDays, draftKey])

  useEffect(() => {
    if (!open || isEdit) return
    try {
      if (
        form.title.trim() ||
        form.counterpartyName.trim() ||
        form.notes.trim()
      ) {
        localStorage.setItem(draftKey, JSON.stringify(form))
      }
    } catch {
      // ignore
    }
  }, [open, isEdit, form, draftKey])

  if (!rendered) return null

  function patchForm<K extends keyof DraftState>(key: K, val: DraftState[K]) {
    setForm((prev) => ({ ...prev, [key]: val }))
  }

  function clearDraft() {
    try {
      localStorage.removeItem(draftKey)
    } catch {
      // ignore
    }
    setDraftRestored(false)
    setForm(emptyDraft(currentUser, defaultRemindDays))
  }

  async function handlePickOwner() {
    if (!hosted) {
      await showToast('info', t('taskStandaloneHint'))
      return
    }
    const picked = await pickDooTaskUsers({
      selected: form.owner ? [form.owner.userid] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      patchForm('owner', picked[0])
    }
  }

  async function handlePickCc() {
    if (!hosted) {
      await showToast('info', t('taskStandaloneHint'))
      return
    }
    const picked = await pickDooTaskUsers({
      selected: form.ccUsers.map((u) => u.userid),
      max: 10,
    })
    if (picked) {
      patchForm('ccUsers', picked)
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const uploaded = await uploadContractFile(file, activeContract?.id ?? null)
      patchForm('attachments', [...form.attachments, uploaded])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) {
      await showToast('warning', t('fieldTitle'))
      return
    }
    if (!form.counterpartyName.trim()) {
      await showToast('warning', t('fieldCounterparty'))
      return
    }

    const selectedProject = projects.find(
      (p) => String(p.id) === form.projectId,
    )

    const payload = {
      contractNo: form.contractNo.trim() || undefined,
      title: form.title.trim(),
      direction: form.direction,
      category: form.category,
      status: form.status,
      counterpartyName: form.counterpartyName.trim(),
      counterpartyContact: form.counterpartyContact.trim(),
      ourEntity: form.ourEntity.trim(),
      currency: form.currency,
      totalAmount:
        form.direction === 'framework' ? 0 : Number(form.totalAmount) || 0,
      signDate: form.signDate,
      startDate: form.startDate,
      endDate: form.endDate.trim() ? form.endDate.trim() : null,
      autoRenew: form.autoRenew,
      remindDaysBefore: Number(form.remindDaysBefore) || 30,
      ownerId: form.owner?.userid ?? currentUser?.userid ?? 1,
      ownerName: form.owner?.nickname ?? currentUser?.nickname ?? '',
      ownerAvatar: form.owner?.avatar ?? currentUser?.avatar ?? '',
      ccUserIds: form.ccUsers.map((u) => u.userid),
      ccUsers: form.ccUsers,
      projectId: form.projectId ? Number(form.projectId) : null,
      projectName:
        selectedProject?.name ?? (form.projectId ? form.projectName : ''),
      notes: form.notes.trim(),
      attachments: form.attachments,
    }

    setSaving(true)
    try {
      const res = activeContract
        ? await updateContractApi(activeContract.id, payload)
        : await createContractApi(payload)
      if (!activeContract) {
        try {
          localStorage.removeItem(draftKey)
        } catch {
          // ignore
        }
      }
      await showToast('success', t('savedSuccess'))
      onSaved(res.contract)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="ct-backdrop fixed inset-0 z-50 flex justify-end bg-[var(--mask)]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        data-state={animState}
        aria-modal="true"
        className="ct-drawer-panel flex h-full w-full flex-col bg-[var(--block)] shadow-[var(--drawer-shadow)] md:max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ct-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ct-hover-fill"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {isEdit ? t('editContract') : t('createContract')}
          </h3>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {draftRestored && !isEdit && (
              <div className="flex items-center justify-between rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
                <span>{t('draftRestored')}</span>
                <button
                  type="button"
                  onClick={clearDraft}
                  className="font-medium underline"
                >
                  {t('clearDraft')}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldContractNo')}
                </label>
                <input
                  className="ct-input"
                  value={form.contractNo}
                  onChange={(e) => patchForm('contractNo', e.target.value)}
                  placeholder={t('fieldContractNoPlaceholder')}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldStatus')}
                </label>
                <AppSelect
                  variant="field"
                  value={form.status}
                  onValueChange={(v) =>
                    patchForm('status', v as ContractStatus)
                  }
                  options={[
                    { value: 'active', label: t('status_active') },
                    { value: 'draft', label: t('status_draft') },
                    { value: 'completed', label: t('status_completed') },
                    { value: 'terminated', label: t('status_terminated') },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldTitle')} *
              </label>
              <input
                className="ct-input"
                value={form.title}
                onChange={(e) => patchForm('title', e.target.value)}
                placeholder={t('fieldTitlePlaceholder')}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldDirection')}
                </label>
                <AppSelect
                  variant="field"
                  value={form.direction}
                  onValueChange={(v) =>
                    patchForm('direction', v as ContractDirection)
                  }
                  options={[
                    { value: 'receivable', label: t('dir_receivable') },
                    { value: 'payable', label: t('dir_payable') },
                    { value: 'framework', label: t('dir_framework') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldCategory')}
                </label>
                <AppSelect
                  variant="field"
                  value={form.category}
                  onValueChange={(v) =>
                    patchForm('category', v as ContractCategory)
                  }
                  options={[
                    { value: 'sales', label: t('cat_sales') },
                    { value: 'maintenance', label: t('cat_maintenance') },
                    { value: 'cloud_saas', label: t('cat_cloud_saas') },
                    { value: 'procurement', label: t('cat_procurement') },
                    { value: 'lease_admin', label: t('cat_lease_admin') },
                    { value: 'nda', label: t('cat_nda') },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldCounterparty')} *
                </label>
                <input
                  className="ct-input"
                  value={form.counterpartyName}
                  onChange={(e) =>
                    patchForm('counterpartyName', e.target.value)
                  }
                  placeholder={t('fieldCounterpartyPlaceholder')}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldContact')}
                </label>
                <input
                  className="ct-input"
                  value={form.counterpartyContact}
                  onChange={(e) =>
                    patchForm('counterpartyContact', e.target.value)
                  }
                  placeholder={t('fieldContactPlaceholder')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldCurrency')}
                </label>
                <AppSelect
                  variant="field"
                  value={form.currency}
                  onValueChange={(v) =>
                    patchForm('currency', v as CurrencyCode)
                  }
                  disabled={form.direction === 'framework'}
                  options={[
                    { value: 'CNY', label: 'CNY (¥)' },
                    { value: 'USD', label: 'USD ($)' },
                    { value: 'HKD', label: 'HKD (HK$)' },
                    { value: 'EUR', label: 'EUR (€)' },
                    { value: 'JPY', label: 'JPY (¥)' },
                  ]}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTotalAmount')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="ct-input"
                  value={form.direction === 'framework' ? '0' : form.totalAmount}
                  onChange={(e) => patchForm('totalAmount', e.target.value)}
                  disabled={form.direction === 'framework'}
                  placeholder="0.00"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldOurEntity')}
              </label>
              <input
                className="ct-input"
                value={form.ourEntity}
                onChange={(e) => patchForm('ourEntity', e.target.value)}
                placeholder={t('fieldOurEntityPlaceholder')}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldSignDate')}
                </label>
                <input
                  type="date"
                  className="ct-input"
                  value={form.signDate}
                  onChange={(e) => patchForm('signDate', e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldStartDate')}
                </label>
                <input
                  type="date"
                  className="ct-input"
                  value={form.startDate}
                  onChange={(e) => patchForm('startDate', e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldEndDate')}
                </label>
                <input
                  type="date"
                  className="ct-input"
                  value={form.endDate}
                  onChange={(e) => patchForm('endDate', e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('fieldAutoRenew')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.autoRenew}
                  onClick={() => patchForm('autoRenew', !form.autoRenew)}
                  className="ct-switch"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldRemindDays')}
                </label>
                <input
                  type="number"
                  min="1"
                  max="365"
                  className="ct-input"
                  value={form.remindDaysBefore}
                  onChange={(e) =>
                    patchForm('remindDaysBefore', e.target.value)
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldOwner')}
                </label>
                <button
                  type="button"
                  onClick={handlePickOwner}
                  className={`flex min-h-10 md:min-h-8 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg border-[1.5px] border-transparent bg-[var(--fill)] py-1 text-left text-[15px] md:text-[13px] text-[var(--text)] transition-colors hover:border-[var(--input-border-hover)] ct-hover-fill ${
                    form.owner ? 'pl-[10px] pr-3' : 'px-3'
                  }`}
                >
                  <span
                    className={`flex min-w-0 flex-1 items-center ${
                      form.owner ? 'gap-1.5' : 'gap-2'
                    }`}
                  >
                    {form.owner ? (
                      <>
                        <UserAvatar
                          userid={form.owner.userid}
                          name={form.owner.nickname}
                          avatar={form.owner.avatar}
                          size="md"
                        />
                        <span className="truncate">{form.owner.nickname}</span>
                      </>
                    ) : (
                      <span className="truncate text-[var(--text-3)]">
                        {t('pickUser')}
                      </span>
                    )}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-[var(--text-3)]">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                  </span>
                </button>
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldCcUsers')}
                </label>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => void handlePickCc()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      void handlePickCc()
                    }
                  }}
                  className="flex min-h-10 md:min-h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[10px] md:rounded-lg border-[1.5px] border-transparent bg-[var(--fill)] px-3 py-1 text-left text-[15px] md:text-[13px] text-[var(--text)] transition-colors hover:border-[var(--input-border-hover)] ct-hover-fill"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {form.ccUsers.length > 0 ? (
                      form.ccUsers.map((u) => (
                        <span
                          key={u.userid}
                          className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--block)] py-0.5 pl-0.5 pr-1.5 text-xs text-[var(--text)] shadow-[0_0_0_1px_var(--separator)]"
                        >
                          <UserAvatar
                            userid={u.userid}
                            name={u.nickname}
                            avatar={u.avatar}
                            size="sm"
                          />
                          <span className="max-w-[110px] truncate">
                            {u.nickname}
                          </span>
                          <button
                            type="button"
                            aria-label={t('delete')}
                            onClick={(e) => {
                              e.stopPropagation()
                              patchForm(
                                'ccUsers',
                                form.ccUsers.filter(
                                  (item) => item.userid !== u.userid,
                                ),
                              )
                            }}
                            className="inline-flex shrink-0 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="truncate text-[var(--text-3)]">
                        {t('pickUser')}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-[var(--text-3)]">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                  </span>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldProject')}
              </label>
              <AppSelect
                variant="field"
                value={form.projectId}
                onValueChange={(val) => {
                  const found = projects.find((p) => String(p.id) === val)
                  patchForm('projectId', val)
                  patchForm('projectName', found?.name ?? '')
                }}
                options={[
                  { value: '', label: t('fieldProjectNone') },
                  ...projects.map((p) => ({
                    value: String(p.id),
                    label: p.name,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldNotes')}
              </label>
              <textarea
                className="ct-textarea"
                rows={3}
                value={form.notes}
                onChange={(e) => patchForm('notes', e.target.value)}
                placeholder={t('fieldNotesPlaceholder')}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldAttachments')}
              </label>
              <div className="space-y-2">
                {form.attachments.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-1.5 truncate text-[var(--text)]">
                      <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        patchForm(
                          'attachments',
                          form.attachments.filter((item) => item.id !== f.id),
                        )
                      }
                      className="ml-2 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <label className="inline-flex h-9 md:h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ct-hover-fill">
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>{uploading ? t('uploading') : t('uploadFile')}</span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx"
                    disabled={uploading}
                    onChange={handleUpload}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="ct-safe-bottom flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] ct-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white ct-hover-primary disabled:opacity-60"
            >
              {saving ? t('saving') : t('submit')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
