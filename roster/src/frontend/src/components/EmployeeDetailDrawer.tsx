import { useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileBadge2,
  FileText,
  Pencil,
  Paperclip,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  Upload,
  UserPen,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import {
  ContractAlertBadge,
  CredentialAlertBadge,
  EmployeeStatusBadge,
  EmploymentTypeLabel,
  MovementTypeBadge,
  ProbationAlertBadge,
} from '@/components/StatusBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { api } from '@/lib/api'
import {
  confirmAction,
  openUserCardSafe,
  previewImageSafe,
  showToast,
  triggerDownloadUrl,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  Attachment,
  CertificateRecord,
  CustomFieldDef,
  Employee,
  EmployeeCredential,
  EmployeeDetailResponse,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

type DetailSubTab =
  | 'basic'
  | 'credentials'
  | 'movements'
  | 'attachments'
  | 'certificates'

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function EmployeeDetailDrawer({
  employeeId,
  initialEmployee,
  customFields = [],
  isAdmin,
  onClose,
  onEdit,
  onSelfServiceEdit,
  onRenewContract,
  onRegularize,
  onRecordMovement,
  onIssueCertificate,
  onPrintCertificate,
  onDeleted,
  refreshKey,
}: {
  employeeId: string | null
  initialEmployee: Employee | null
  customFields?: Array<CustomFieldDef>
  isAdmin: boolean
  onClose: () => void
  onEdit: (emp: Employee) => void
  onSelfServiceEdit: (emp: Employee) => void
  onRenewContract: (emp: Employee) => void
  onRegularize: (emp: Employee) => void
  onRecordMovement: (emp: Employee) => void
  onIssueCertificate: (emp: Employee) => void
  onPrintCertificate: (rec: CertificateRecord) => void
  onDeleted: () => void
  refreshKey: number
}) {
  const { locale, t } = useLocale()
  const open = Boolean(employeeId)
  const frozenInitial = useFrozenSnapshot(initialEmployee, open)

  const [detail, setDetail] = useState<EmployeeDetailResponse | null>(null)
  const [subTab, setSubTab] = useState<DetailSubTab>('basic')
  const [showSensitive, setShowSensitive] = useState(false)
  const [attCategory, setAttCategory] = useState('id_photo')
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Add credential form state
  const [credType, setCredType] = useState('health_cert')
  const [credName, setCredName] = useState('')
  const [credNo, setCredNo] = useState('')
  const [credAuth, setCredAuth] = useState('')
  const [credIssueDate, setCredIssueDate] = useState('')
  const [credExpiryDate, setCredExpiryDate] = useState('')
  const [addingCred, setAddingCred] = useState(false)

  useEffect(() => {
    if (!open || !employeeId) return
    let cancelled = false
    setSubTab('basic')
    setShowSensitive(false)
    api
      .getEmployeeDetail(employeeId)
      .then((res) => {
        if (!cancelled) setDetail(res)
      })
      .catch(() => {
        // keep initial fallback
      })
    return () => {
      cancelled = true
    }
  }, [open, employeeId, refreshKey])

  const frozenDetail = useFrozenSnapshot(detail, open)
  const emp =
    (open ? detail?.employee : frozenDetail?.employee) ?? frozenInitial
  const movements =
    (open ? detail?.movements : frozenDetail?.movements) ?? []
  const attachments =
    (open ? detail?.attachments : frozenDetail?.attachments) ?? []
  const certificates =
    (open ? detail?.certificates : frozenDetail?.certificates) ?? []
  const credentials =
    (open ? detail?.credentials : frozenDetail?.credentials) ?? []
  const effectiveCustomFields =
    (open ? detail?.customFields : frozenDetail?.customFields) ?? customFields

  async function reloadDetail() {
    if (!employeeId) return
    try {
      const res = await api.getEmployeeDetail(employeeId)
      setDetail(res)
    } catch {
      // ignore
    }
  }

  async function handleDeleteEmployee() {
    if (!emp) return
    const ok = await confirmAction({
      title: t('deleteConfirmTitle'),
      content: t('deleteConfirmDesc', { name: emp.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteEmployee(emp.id)
      await showToast('success', t('deleteSuccess'))
      onDeleted()
      onClose()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !emp) return
    setUploading(true)
    try {
      await api.uploadAttachment(emp.id, file, attCategory)
      await showToast('success', t('saveSuccess'))
      await reloadDetail()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setUploading(false)
    }
  }

  async function handleAttachmentAction(att: Attachment, inline: boolean) {
    try {
      const signed = await api.signAttachment(att.id, inline)
      if (inline && att.mime.startsWith('image/')) {
        const openedHost = await previewImageSafe(signed.url)
        if (!openedHost) {
          window.open(signed.url, '_blank', 'noopener,noreferrer')
        }
      } else if (inline) {
        window.open(signed.url, '_blank', 'noopener,noreferrer')
      } else {
        triggerDownloadUrl(signed.url, signed.filename)
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleDeleteAttachment(att: Attachment) {
    const ok = await confirmAction({
      title: t('deleteAttachmentTitle'),
      content: t('deleteAttachmentDesc', { name: att.filename }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteAttachment(att.id)
      await reloadDetail()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleAddCredential(e: React.FormEvent) {
    e.preventDefault()
    if (!emp) return
    setAddingCred(true)
    try {
      await api.createCredential(emp.id, {
        credentialType: credType,
        credentialName: credName.trim(),
        credentialNo: credNo.trim(),
        issuingAuthority: credAuth.trim(),
        issueDate: credIssueDate,
        expiryDate: credExpiryDate,
      })
      setCredName('')
      setCredNo('')
      setCredAuth('')
      setCredIssueDate('')
      setCredExpiryDate('')
      await showToast('success', t('saveSuccess'))
      await reloadDetail()
      onDeleted() // triggers dashboard refresh
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setAddingCred(false)
    }
  }

  async function handleDeleteCredential(cred: EmployeeCredential) {
    const ok = await confirmAction({
      title: t('deleteCredConfirmTitle'),
      content: t('deleteCredConfirmDesc', { name: cred.credentialName }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteCredential(cred.id)
      await reloadDetail()
      onDeleted()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  const credTypeLabel = (ct: string) => {
    const map: Record<string, string> = {
      id_card: t('credTypeIdCard'),
      health_cert: t('credTypeHealth'),
      special_op: t('credTypeSpecialOp'),
      qualification: t('credTypeQualification'),
      passport: t('credTypePassport'),
      other: t('credTypeOther'),
    }
    return map[ct] ?? ct
  }

  const catLabel = (cat: string) => {
    const map: Record<string, string> = {
      id_photo: t('attCatIdPhoto'),
      id_card: t('attCatIdCard'),
      diploma: t('attCatDiploma'),
      contract: t('attCatContract'),
      other: t('attCatOther'),
    }
    return map[cat] ?? cat
  }

  const eduLabel = (edu: string) => {
    const map: Record<string, string> = {
      doctor: t('eduDoctor'),
      master: t('eduMaster'),
      bachelor: t('eduBachelor'),
      college: t('eduCollege'),
      high_school: t('eduHighSchool'),
      other: t('eduOther'),
    }
    return map[edu] ?? edu
  }

  const statusLabel = (s: string) => {
    const map: Record<string, string> = {
      active: t('statusActive'),
      probation: t('statusProbation'),
      resigning: t('statusResigning'),
      resigned: t('statusResigned'),
    }
    return map[s] ?? s
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={emp ? emp.name : ''}
      description={
        emp
          ? `${emp.employeeNo} · ${emp.departmentName || '-'} · ${emp.position || '-'}`
          : undefined
      }
      sizeClassName="md:max-w-[660px]"
      footer={
        emp && isAdmin ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleDeleteEmployee()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-85"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('deleteProfile')}</span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onRenewContract(emp)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                <span>{t('renewContract')}</span>
              </button>
              <button
                type="button"
                onClick={() => onRecordMovement(emp)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>{t('recordMovement')}</span>
              </button>
              <button
                type="button"
                onClick={() => onEdit(emp)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>{t('editProfile')}</span>
              </button>
            </div>
          </div>
        ) : undefined
      }
    >
      {emp && (
        <div className="space-y-5">
          {/* Identity Hero Strip (flat on --block, no nested card) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar
                name={emp.name}
                avatar={emp.avatar}
                userid={emp.userid}
                size="lg"
                clickable={emp.userid > 0}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-base font-semibold text-[var(--text)]">
                    {emp.name}
                  </span>
                  {emp.englishName && (
                    <span className="text-xs text-[var(--text-3)]">
                      {emp.englishName}
                    </span>
                  )}
                  <EmployeeStatusBadge status={emp.status} />
                  <EmploymentTypeLabel type={emp.employmentType} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                  <span>{emp.departmentName || '-'}</span>
                  <span>
                    {emp.position || '-'}
                    {emp.jobLevel ? ` · ${emp.jobLevel}` : ''}
                  </span>
                  <span className="tabular-nums">
                    {t('colHireTenure')}:{' '}
                    {locale === 'zh' ? emp.tenureLabelZh : emp.tenureLabelEn}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {isAdmin && emp.status === 'probation' && (
                <button
                  type="button"
                  onClick={() => onRegularize(emp)}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white rs-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('regularizeNow')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelfServiceEdit(emp)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill"
              >
                <UserPen className="h-3.5 w-3.5 text-[var(--text-2)]" />
                <span>{t('selfServiceBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => onIssueCertificate(emp)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <FileBadge2 className="h-3.5 w-3.5" />
                <span>{t('issueCertificate')}</span>
              </button>
            </div>
          </div>

          {/* Segmented Sub-Tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <div className="inline-flex max-w-full overflow-x-auto rs-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['basic', t('detailBasic'), 0],
                ['credentials', t('detailCredentials'), credentials.length],
                ['movements', t('detailMovements'), movements.length],
                ['attachments', t('detailAttachments'), attachments.length],
                ['certificates', t('detailCertificates'), certificates.length],
              ] as const
            ).map(([key, label, cnt]) => {
              const active = subTab === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="leading-none">{label}</span>
                  {cnt > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{cnt}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Sub-tab 1: Basic Profile */}
          {subTab === 'basic' && (
            <div className="space-y-5">
              <div>
                <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {t('secEmployment')}
                </h4>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldEmployeeNo')}</dt>
                    <dd className="mt-0.5 font-mono font-medium text-[var(--text)]">
                      {emp.employeeNo || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldHireDate')}</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.hireDate || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldRegularDate')}</dt>
                    <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums font-medium text-[var(--text)]">
                      <span>{emp.probationEndDate || emp.regularDate || '-'}</span>
                      {emp.status === 'probation' && (
                        <ProbationAlertBadge
                          daysLeft={emp.probationDaysLeft}
                          tier={emp.probationAlertTier}
                        />
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldManager')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {emp.managerName ? (
                        emp.managerUserid > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              void openUserCardSafe(emp.managerUserid)
                            }
                            className="inline-flex items-center gap-1.5 text-[var(--primary-text)] hover:underline"
                          >
                            <UserAvatar
                              name={emp.managerName}
                              userid={emp.managerUserid}
                              size="picker"
                            />
                            <span>{emp.managerName}</span>
                          </button>
                        ) : (
                          emp.managerName
                        )
                      ) : (
                        '-'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldContractStart')}</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.contractStartDate || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldContractEnd')}</dt>
                    <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.contractType !== 'open_ended' && emp.contractEndDate && (
                        <span>{emp.contractEndDate}</span>
                      )}
                      <ContractAlertBadge
                        daysLeft={emp.contractDaysLeft}
                        tier={emp.contractAlertTier}
                        contractType={emp.contractType}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldWorkLocation')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {emp.workLocation || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldContractCount')}</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.contractCount}
                    </dd>
                  </div>
                  {isAdmin && emp.monthlySalary != null && emp.monthlySalary > 0 && (
                    <div>
                      <dt className="text-[var(--text-3)]">
                        {t('fieldMonthlySalary')}
                      </dt>
                      <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                        {showSensitive
                          ? `¥${emp.monthlySalary.toLocaleString()}`
                          : '¥ •••••'}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="border-t border-[var(--separator)]" />

              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                    {t('secPersonal')}
                  </h4>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setShowSensitive((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      {showSensitive ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      <span>{showSensitive ? '隐藏敏感值' : '显示敏感值'}</span>
                    </button>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldPhone')}</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.phone || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldEmail')}</dt>
                    <dd className="mt-0.5 truncate font-medium text-[var(--text)]">
                      {emp.email || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldBirthday')}</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.birthday || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldIdCardNo')}</dt>
                    <dd className="mt-0.5 font-mono font-medium text-[var(--text)]">
                      {showSensitive && isAdmin
                        ? emp.idCardNo || '-'
                        : emp.idCardMasked || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldEducation')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {eduLabel(emp.education) || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('fieldSchool')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {emp.school
                        ? `${emp.school}${emp.major ? ` · ${emp.major}` : ''}`
                        : '-'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="border-t border-[var(--separator)]" />

              <div>
                <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {t('secEmergency')}
                </h4>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {t('fieldEmergencyName')}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {emp.emergencyContactName || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {t('fieldEmergencyRelation')}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {emp.emergencyContactRelation || '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {t('fieldEmergencyPhone')}
                    </dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                      {emp.emergencyContactPhone || '-'}
                    </dd>
                  </div>
                </dl>
                {emp.notes && (
                  <p className="mt-3 rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text-2)]">
                    {emp.notes}
                  </p>
                )}
              </div>

              {effectiveCustomFields.length > 0 && (
                <>
                  <div className="border-t border-[var(--separator)]" />
                  <div>
                    <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                      {t('secCustomFields')}
                    </h4>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                      {effectiveCustomFields.map((cf) => (
                        <div key={cf.id}>
                          <dt className="text-[var(--text-3)]">{cf.label}</dt>
                          <dd className="mt-0.5 font-medium text-[var(--text)]">
                            {emp.customFields?.[cf.fieldKey] || '-'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Sub-tab 1b: Credentials & Qualifications */}
          {subTab === 'credentials' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => void handleAddCredential(e)}
                className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>{t('credAddTitle')}</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credTypeLabel')}
                    </label>
                    <AppSelect
                      value={credType}
                      onValueChange={setCredType}
                      options={[
                        { value: 'id_card', label: t('credTypeIdCard') },
                        { value: 'health_cert', label: t('credTypeHealth') },
                        { value: 'special_op', label: t('credTypeSpecialOp') },
                        {
                          value: 'qualification',
                          label: t('credTypeQualification'),
                        },
                        { value: 'passport', label: t('credTypePassport') },
                        { value: 'other', label: t('credTypeOther') },
                      ]}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credNameLabel')}
                    </label>
                    <input
                      type="text"
                      value={credName}
                      onChange={(e) => setCredName(e.target.value)}
                      placeholder={credTypeLabel(credType)}
                      className="rs-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credNoLabel')}
                    </label>
                    <input
                      type="text"
                      value={credNo}
                      onChange={(e) => setCredNo(e.target.value)}
                      className="rs-input font-mono"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credAuthorityLabel')}
                    </label>
                    <input
                      type="text"
                      value={credAuth}
                      onChange={(e) => setCredAuth(e.target.value)}
                      className="rs-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credIssueDateLabel')}
                    </label>
                    <input
                      type="date"
                      value={credIssueDate}
                      onChange={(e) => setCredIssueDate(e.target.value)}
                      className="rs-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-2)]">
                      {t('credExpiryDateLabel')}
                    </label>
                    <input
                      type="date"
                      value={credExpiryDate}
                      onChange={(e) => setCredExpiryDate(e.target.value)}
                      className="rs-input"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingCred}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{addingCred ? t('saving') : t('credAddBtn')}</span>
                  </button>
                </div>
              </form>

              {credentials.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('noCredentials')}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--separator)]">
                  {credentials.map((cred) => (
                    <li
                      key={cred.id}
                      className="flex items-start justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--text)]">
                            {cred.credentialName}
                          </span>
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                            {credTypeLabel(cred.credentialType)}
                          </span>
                          <CredentialAlertBadge
                            daysLeft={cred.daysLeft}
                            tier={cred.alertTier}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                          {cred.credentialNo && (
                            <span className="font-mono">
                              {cred.credentialNo}
                            </span>
                          )}
                          {cred.issuingAuthority && (
                            <span>{cred.issuingAuthority}</span>
                          )}
                          {cred.expiryDate && (
                            <span className="tabular-nums">
                              {t('credExpiryDateLabel')}: {cred.expiryDate}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCredential(cred)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        aria-label="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Sub-tab 2: Movement Timeline */}
          {subTab === 'movements' && (
            <div className="space-y-3">
              {movements.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-3)]">
                  {t('noMovements')}
                </div>
              ) : (
                <ol className="relative space-y-4 border-l border-[var(--separator)] pl-4">
                  {movements.map((m) => (
                    <li key={m.id} className="relative">
                      <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[var(--brand)] ring-4 ring-[var(--block)]" />
                      <div className="flex flex-wrap items-center gap-2">
                        <MovementTypeBadge type={m.movementType} />
                        <span className="text-xs font-medium tabular-nums text-[var(--text-2)]">
                          {m.effectiveDate}
                        </span>
                        <span className="text-xs text-[var(--text-3)]">
                          {m.operatorName}
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1 text-xs text-[var(--text)]">
                        {m.beforeDepartment !== m.afterDepartment && (
                          <div>
                            {t('fieldDepartment')}: {m.beforeDepartment || '-'}{' '}
                            →{' '}
                            <span className="font-semibold text-[var(--primary-text)]">
                              {m.afterDepartment}
                            </span>
                          </div>
                        )}
                        {m.beforePosition !== m.afterPosition && (
                          <div>
                            {t('fieldPosition')}: {m.beforePosition || '-'} →{' '}
                            <span className="font-semibold text-[var(--primary-text)]">
                              {m.afterPosition}
                            </span>
                          </div>
                        )}
                        {m.beforeLevel !== m.afterLevel && (
                          <div>
                            {t('fieldJobLevel')}: {m.beforeLevel || '-'} →{' '}
                            <span className="font-semibold text-[var(--primary-text)]">
                              {m.afterLevel}
                            </span>
                          </div>
                        )}
                        {m.beforeStatus !== m.afterStatus && (
                          <div>
                            {t('fieldStatus')}: {statusLabel(m.beforeStatus)} →{' '}
                            <span className="font-semibold">
                              {statusLabel(m.afterStatus)}
                            </span>
                          </div>
                        )}
                        {m.reason && (
                          <p className="text-[var(--text-2)]">{m.reason}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Sub-tab 3: Attachments (with upload_guard) */}
          {subTab === 'attachments' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="w-36 shrink-0">
                  <AppSelect
                    value={attCategory}
                    onValueChange={setAttCategory}
                    options={[
                      { value: 'id_photo', label: t('attCatIdPhoto') },
                      { value: 'id_card', label: t('attCatIdCard') },
                      { value: 'diploma', label: t('attCatDiploma') },
                      { value: 'contract', label: t('attCatContract') },
                      { value: 'other', label: t('attCatOther') },
                    ]}
                  />
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  className="hidden"
                  onChange={(e) => void handleUploadFile(e)}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? t('uploading') : t('uploadAttachment')}</span>
                </button>
                <span className="text-[11px] text-[var(--text-3)]">
                  {t('attachmentHint')}
                </span>
              </div>

              {attachments.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('noAttachments')}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--separator)]">
                  {attachments.map((att) => (
                    <li
                      key={att.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)]">
                          <Paperclip className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[var(--text)]">
                            {att.filename}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-3)]">
                            <span>{catLabel(att.category)}</span>
                            <span className="tabular-nums">
                              {formatBytes(att.sizeBytes)}
                            </span>
                            <span>{att.uploadedByName}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleAttachmentAction(att, true)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{t('preview')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAttachmentAction(att, false)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                          title={t('download')}
                          aria-label={t('download')}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAttachment(att)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          title={t('deleteProfile')}
                          aria-label="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Sub-tab 4: Issued Certificates */}
          {subTab === 'certificates' && (
            <div className="space-y-3">
              {certificates.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('noCertRecords')}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--separator)]">
                  {certificates.map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[var(--text)]">
                            {c.templateName} ·{' '}
                            <span className="font-mono text-[var(--text-2)]">
                              {c.certNo}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-3)]">
                            <span className="tabular-nums">{c.issueDate}</span>
                            <span className="truncate">{c.purpose}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPrintCertificate(c)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{t('certPrintPdf')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
