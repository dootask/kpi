import { useEffect, useState } from 'react'
import {
  Award,
  BellRing,
  Cake,
  CalendarClock,
  Check,
  CheckCircle2,
  Play,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react'
import {
  ContractAlertBadge,
  CredentialAlertBadge,
  ProbationAlertBadge,
} from '@/components/StatusBadges'
import {
  GroupPickerField,
  MultiUserPicker,
  UserAvatar,
} from '@/components/UserAvatar'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  CelebrationConfig,
  CelebrationsResponse,
  Employee,
} from '@/lib/types'

const WISH_VARS = ['{name}', '{department}', '{position}', '{years}', '{company_name}']

function renderWishPreview(
  tpl: string,
  sampleName: string,
  sampleDept: string,
  years: number,
  company: string,
): string {
  return tpl
    .replaceAll('{name}', sampleName)
    .replaceAll('{department}', sampleDept)
    .replaceAll('{position}', '高级工程师')
    .replaceAll('{years}', String(years))
    .replaceAll('{company_name}', company)
}

export function CelebrationsTab({
  data,
  employees,
  isAdmin,
  onRenewEmployee,
  onRegularizeEmployee,
  onSelectEmployee,
  onRefresh,
}: {
  data: CelebrationsResponse | null
  employees: Array<Employee>
  isAdmin: boolean
  onRenewEmployee: (empId: string) => void
  onRegularizeEmployee: (empId: string) => void
  onSelectEmployee: (empId: string) => void
  onRefresh: () => void
}) {
  const { t } = useLocale()
  const [cfg, setCfg] = useState<CelebrationConfig | null>(null)
  const [saving, setSaving] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [testingKind, setTestingKind] = useState<string | null>(null)

  useEffect(() => {
    if (data?.config) {
      setCfg(data.config)
    }
  }, [data?.config])

  if (!data || !cfg) {
    return (
      <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
        {t('noData')}
      </div>
    )
  }

  const sampleBday = data.upcomingBirthdays[0]
  const sampleAnniv = data.upcomingAnniversaries[0]
  const fallbackEmp = employees[0]

  const toggleThreshold = (day: number) => {
    setCfg((prev) => {
      if (!prev) return prev
      const exists = prev.contractAlertDays.includes(day)
      const next = exists
        ? prev.contractAlertDays.filter((d) => d !== day)
        : [...prev.contractAlertDays, day].sort((a, b) => b - a)
      return {
        ...prev,
        contractAlertDays: next.length > 0 ? next : [30],
      }
    })
  }

  async function handleSave() {
    if (!cfg) return
    setSaving(true)
    try {
      await api.updateCelebrations(cfg)
      await showToast('success', t('saveSuccess'))
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleScanNow() {
    setScanning(true)
    try {
      const r = await api.runAlertScan()
      await showToast(
        'success',
        t('celebScanDone', {
          scanned: r.scannedEmployees,
          contracts: r.contractAlerts,
          probation: r.probationAlerts ?? 0,
          credentials: r.credentialAlerts ?? 0,
          birthdays: r.birthdayGreetings,
          anniversaries: r.anniversaryGreetings,
        }),
      )
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setScanning(false)
    }
  }

  async function handleTestPush(
    kind: 'birthday' | 'anniversary',
    employeeId?: string,
  ) {
    if (!cfg) return
    setTestingKind(`${kind}:${employeeId || 'sample'}`)
    try {
      const res = await api.testCelebration({
        kind,
        employeeId,
        template:
          kind === 'birthday' ? cfg.birthdayTemplate : cfg.anniversaryTemplate,
        groupDialogId: cfg.groupDialogId,
        groupName: cfg.groupName,
      })
      await showToast(
        res.sent ? 'success' : 'info',
        res.sent ? t('celebTestSent') : t('celebTestFailed'),
      )
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setTestingKind(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Row 1: Actionable Probation Regularization & Credential Expiry Alerts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Probation Regularization Alerts */}
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[var(--info-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('probationAlertsTitle')}
              </h3>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
              <span>{data.probationAlerts?.length ?? 0}</span>
            </span>
          </div>

          {!data.probationAlerts || data.probationAlerts.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {t('noProbationAlerts')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {data.probationAlerts.map((item) => (
                <li
                  key={item.employeeId}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectEmployee(item.employeeId)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <UserAvatar
                      name={item.name}
                      avatar={item.avatar}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[var(--text)]">
                          {item.name}
                        </span>
                        <ProbationAlertBadge
                          daysLeft={item.daysLeft}
                          tier={item.tier}
                        />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                        {item.departmentName} · {item.position} ·{' '}
                        {item.probationEndDate}
                      </div>
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onRegularizeEmployee(item.employeeId)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('regularizeNow')}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Credential & Qualification Expiry Alerts */}
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[var(--danger-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('expiringCredsTitle')}
              </h3>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
              <span>{data.expiringCredentials?.length ?? 0}</span>
            </span>
          </div>

          {!data.expiringCredentials ||
          data.expiringCredentials.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {t('noExpiringCreds')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {data.expiringCredentials.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectEmployee(item.employeeId)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--text)]">
                        {item.employeeName}
                      </span>
                      <span className="truncate text-xs text-[var(--text-2)]">
                        {item.credentialName}
                      </span>
                      <CredentialAlertBadge
                        daysLeft={item.daysLeft}
                        tier={item.tier}
                      />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-[var(--text-3)]">
                      <span>{item.departmentName}</span>
                      {item.credentialNo && (
                        <span className="font-mono">{item.credentialNo}</span>
                      )}
                      <span className="tabular-nums">{item.expiryDate}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Row 2: Two balanced configuration panels (Contract Alerts + Group Blessings) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Panel A: Labor Contract Expiry Alerts */}
        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t('celebContractTitle')}
                  </h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">
                  {t('celebContractDesc')}
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.contractAlertEnabled}
                  onClick={() =>
                    setCfg((p) =>
                      p
                        ? {
                            ...p,
                            contractAlertEnabled: !p.contractAlertEnabled,
                          }
                        : p,
                    )
                  }
                  className="rs-switch mt-0.5"
                />
              )}
            </div>

            {/* Threshold pills */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-2)]">
                预警提醒节点（天）
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[60, 30, 15, 7].map((day) => {
                  const active = cfg.contractAlertDays.includes(day)
                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => toggleThreshold(day)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      <span className="tabular-nums">{day} 天</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Recipients */}
            {isAdmin && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t('celebAlertRecipients')}
                </div>
                <MultiUserPicker
                  userIds={cfg.contractAlertRecipients}
                  onChange={(ids) =>
                    setCfg((p) =>
                      p ? { ...p, contractAlertRecipients: ids } : p,
                    )
                  }
                />
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('celebAlertRecipientsHint')}
                </p>
              </div>
            )}

            {/* Expiring Contracts Quick List */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('expiringContractsTitle')}
                </span>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                  <span>{data.expiringContracts.length}</span>
                </span>
              </div>
              {data.expiringContracts.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                  {t('noExpiringContracts')}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)] px-3">
                  {data.expiringContracts.map((item) => (
                    <li
                      key={item.employeeId}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEmployee(item.employeeId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--text)]">
                            {item.name}
                          </span>
                          <ContractAlertBadge
                            daysLeft={item.daysLeft}
                            tier={item.tier}
                            contractType={item.contractType}
                          />
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                          {item.departmentName} · {item.contractEndDate}
                        </div>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => onRenewEmployee(item.employeeId)}
                          className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--primary-text)] rs-hover-fill"
                        >
                          {t('renewContract')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] pt-3">
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScanNow()}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{scanning ? t('celebScanning') : t('celebScanNow')}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
              >
                <span>{saving ? t('saving') : t('celebSaveConfig')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Panel B: Birthday & Work Anniversary Group Chat Blessings */}
        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-5 space-y-4">
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <Cake className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('celebGroupTitle')}
                </h3>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">
                {t('celebGroupDesc')}
              </p>
            </div>

            {/* Target Group Picker */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('celebTargetGroup')}
              </label>
              <GroupPickerField
                dialogId={cfg.groupDialogId}
                groupName={cfg.groupName}
                onChange={(next) =>
                  setCfg((p) =>
                    p
                      ? {
                          ...p,
                          groupDialogId: next.dialogId,
                          groupName: next.groupName,
                        }
                      : p,
                  )
                }
              />
            </div>

            {/* Birthday Blessing Config */}
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('celebBirthdaySwitch')}
                </span>
                <div className="flex items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={testingKind !== null}
                      onClick={() =>
                        void handleTestPush('birthday', sampleBday?.employeeId)
                      }
                      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                    >
                      <Send className="h-3 w-3" />
                      <span>{t('celebTestPush')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    disabled={!isAdmin}
                    aria-checked={cfg.birthdayEnabled}
                    onClick={() =>
                      setCfg((p) =>
                        p ? { ...p, birthdayEnabled: !p.birthdayEnabled } : p,
                      )
                    }
                    className="rs-switch"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                disabled={!isAdmin}
                value={cfg.birthdayTemplate}
                onChange={(e) =>
                  setCfg((p) =>
                    p ? { ...p, birthdayTemplate: e.target.value } : p,
                  )
                }
                className="rs-textarea text-xs"
              />
              <div className="flex flex-wrap items-center gap-1">
                {WISH_VARS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!isAdmin}
                    onClick={() =>
                      setCfg((p) =>
                        p
                          ? { ...p, birthdayTemplate: `${p.birthdayTemplate}${v}` }
                          : p,
                      )
                    }
                    className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)] hover:text-[var(--primary-text)]"
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="rounded-lg bg-[var(--block)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-2)]">
                <span className="mr-1.5 font-semibold text-[var(--primary-text)]">
                  {t('celebPreview')}:
                </span>
                {renderWishPreview(
                  cfg.birthdayTemplate,
                  sampleBday?.name || fallbackEmp?.name || '林致远',
                  sampleBday?.departmentName ||
                    fallbackEmp?.departmentName ||
                    '研发中心',
                  3,
                  cfg.companyName,
                )}
              </div>
            </div>

            {/* Anniversary Blessing Config */}
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('celebAnniversarySwitch')}
                </span>
                <div className="flex items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={testingKind !== null}
                      onClick={() =>
                        void handleTestPush(
                          'anniversary',
                          sampleAnniv?.employeeId,
                        )
                      }
                      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                    >
                      <Send className="h-3 w-3" />
                      <span>{t('celebTestPush')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    disabled={!isAdmin}
                    aria-checked={cfg.anniversaryEnabled}
                    onClick={() =>
                      setCfg((p) =>
                        p
                          ? {
                              ...p,
                              anniversaryEnabled: !p.anniversaryEnabled,
                            }
                          : p,
                      )
                    }
                    className="rs-switch"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                disabled={!isAdmin}
                value={cfg.anniversaryTemplate}
                onChange={(e) =>
                  setCfg((p) =>
                    p ? { ...p, anniversaryTemplate: e.target.value } : p,
                  )
                }
                className="rs-textarea text-xs"
              />
              <div className="rounded-lg bg-[var(--block)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-2)]">
                <span className="mr-1.5 font-semibold text-[var(--primary-text)]">
                  {t('celebPreview')}:
                </span>
                {renderWishPreview(
                  cfg.anniversaryTemplate,
                  sampleAnniv?.name || fallbackEmp?.name || '林致远',
                  sampleAnniv?.departmentName ||
                    fallbackEmp?.departmentName ||
                    '研发中心',
                  sampleAnniv?.years || 4,
                  cfg.companyName,
                )}
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex justify-end border-t border-[var(--separator)] pt-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
              >
                <span>{saving ? t('saving') : t('celebSaveConfig')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Upcoming Birthdays & Work Anniversaries Forecast */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Upcoming Birthdays */}
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cake className="h-4 w-4 text-[var(--primary-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('upcomingBirthdaysTitle')}
              </h3>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
              <span>{data.upcomingBirthdays.length}</span>
            </span>
          </div>

          {data.upcomingBirthdays.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('noUpcomingBirthdays')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {data.upcomingBirthdays.map((b) => (
                <li
                  key={b.employeeId}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectEmployee(b.employeeId)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <UserAvatar
                      name={b.name}
                      avatar={b.avatar}
                      userid={b.userid}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--text)]">
                          {b.name}
                        </span>
                        <span
                          className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none tabular-nums ${
                            b.daysLeft === 0
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          {b.daysLeft === 0
                            ? t('todayLabel')
                            : t('daysLater', { days: b.daysLeft })}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                        {b.departmentName} · {b.birthday.slice(5)}
                      </div>
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={testingKind !== null}
                      onClick={() =>
                        void handleTestPush('birthday', b.employeeId)
                      }
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                    >
                      <Send className="h-3 w-3" />
                      <span>{t('sendGreetingNow')}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Upcoming Work Anniversaries */}
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[var(--info-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('upcomingAnnivTitle')}
              </h3>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
              <span>{data.upcomingAnniversaries.length}</span>
            </span>
          </div>

          {data.upcomingAnniversaries.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('noUpcomingAnniv')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {data.upcomingAnniversaries.map((a) => (
                <li
                  key={a.employeeId}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectEmployee(a.employeeId)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <UserAvatar
                      name={a.name}
                      avatar={a.avatar}
                      userid={a.userid}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[var(--text)]">
                          {a.name}
                        </span>
                        <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
                          {t('milestoneYears', { years: a.years })}
                        </span>
                        <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none tabular-nums text-[var(--text-2)]">
                          {a.daysLeft === 0
                            ? t('todayLabel')
                            : t('daysLater', { days: a.daysLeft })}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                        {a.departmentName} · {a.hireDate}
                      </div>
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={testingKind !== null}
                      onClick={() =>
                        void handleTestPush('anniversary', a.employeeId)
                      }
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                    >
                      <Send className="h-3 w-3" />
                      <span>{t('sendGreetingNow')}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Row 3: Reminder & Greeting Delivery Logs */}
      {isAdmin && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-[var(--text-2)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('reminderLogsTitle')}
              </h3>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
              <span>{data.logs.length}</span>
            </span>
          </div>

          {data.logs.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('noReminderLogs')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--separator)]">
              {data.logs.map((lg) => (
                <li
                  key={lg.id}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-[var(--fill)] px-2 text-[10px] font-medium text-[var(--text-2)]">
                        {lg.kind}
                      </span>
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {lg.employeeName}
                      </span>
                      <span className="text-xs text-[var(--text-3)]">
                        → {lg.targetName}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-2)]">
                      {lg.message}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span
                      className={`inline-flex h-5 items-center rounded-full px-2 font-medium ${
                        lg.status === 'sent'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      }`}
                    >
                      {lg.status}
                    </span>
                    <span>{lg.sentAt.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
