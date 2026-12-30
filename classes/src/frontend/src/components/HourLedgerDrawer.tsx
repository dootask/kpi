import { useEffect, useState } from 'react'
import { CheckCircle2, FileSpreadsheet, ShieldCheck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { formatMinutesAsLessons, StatusPill } from '@/components/ClassBadges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  HourPackageItem,
  ResourcesResponse,
  StudentHourLedger,
  StudentItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type HourLedgerDrawerMode =
  | { kind: 'ledger'; student: StudentItem }
  | { kind: 'new_package' }
  | { kind: 'new_adjustment'; defaultStudentId?: string }
  | { kind: 'csv_import' }

export interface HourLedgerDrawerProps {
  open: boolean
  mode: HourLedgerDrawerMode | null
  resources: ResourcesResponse | null
  students: Array<StudentItem>
  packages: Array<HourPackageItem>
  onClose: () => void
  onChanged: () => void
}

export default function HourLedgerDrawer({
  open,
  mode,
  resources,
  students,
  packages,
  onClose,
  onChanged,
}: HourLedgerDrawerProps) {
  const { t } = useI18n()
  const activeMode = useFrozenSnapshot(mode, open)
  const [busy, setBusy] = useState(false)

  // Ledger state
  const [ledger, setLedger] = useState<StudentHourLedger | null>(null)
  const [loadingLedger, setLoadingLedger] = useState(false)

  // New package state
  const [studentId, setStudentId] = useState('')
  const [courseScope, setCourseScope] = useState('')
  const [campusScope, setCampusScope] = useState('')
  const [minutes, setMinutes] = useState('450')
  const [expiresOn, setExpiresOn] = useState('2027-12-31')
  const [sourceRef, setSourceRef] = useState('')

  // Adjustment state
  const [adjPackageId, setAdjPackageId] = useState('')
  const [adjKind, setAdjKind] = useState('adjust_add')
  const [adjReason, setAdjReason] = useState('')

  // CSV Import state
  const [importKind, setImportKind] = useState<'students' | 'hour_packages'>(
    'students',
  )
  const [csvText, setCsvText] = useState('')
  const [importPreview, setImportPreview] = useState<{
    id: string
    total_rows: number
    valid_rows: number
    error_rows: number
    skipped_rows: number
    rows: Array<{ row_no: number; source_key: string; status: string; error: string }>
  } | null>(null)

  useEffect(() => {
    if (!open || !mode) return
    setImportPreview(null)
    if (mode.kind === 'ledger') {
      setLoadingLedger(true)
      api
        .getStudentHourLedger(mode.student.id)
        .then((res) => setLedger(res))
        .catch((err) => void showToast('error', (err as Error).message))
        .finally(() => setLoadingLedger(false))
    } else if (mode.kind === 'new_package') {
      setStudentId(students[0]?.id ?? '')
      setCourseScope(resources?.courses[0]?.id ?? 'crs_piano_45')
      setCampusScope(resources?.campuses[0]?.id ?? 'cmp_sh')
      setMinutes('450')
      setExpiresOn('2027-12-31')
      setSourceRef(`APPROVAL-2027-${Math.floor(100 + Math.random() * 900)}`)
    } else if (mode.kind === 'new_adjustment') {
      const sid = mode.defaultStudentId || students[0]?.id || ''
      setStudentId(sid)
      const pkg = packages.find((p) => p.student_id === sid)
      setAdjPackageId(pkg?.id ?? '')
      setAdjKind('adjust_add')
      setMinutes('45')
      setAdjReason(t('续课增补 45 分钟（需独立复核审批）', 'Top-up 45 min (independent review required)'))
    } else if (mode.kind === 'csv_import') {
      setImportKind('students')
      setCsvText(
        'code,name,campus_code,guardian_name,relationship,contact_ref\nST-2027-010,陆知夏,SH-01,陆女士,母亲,13800011010',
      )
    }
  }, [open, mode, students, packages, resources, t])

  const studentPackages = packages.filter((p) => p.student_id === studentId)

  const handleSubmit = async () => {
    if (!activeMode) return
    setBusy(true)
    try {
      if (activeMode.kind === 'new_package') {
        await api.createHourPackage({
          student_id: studentId,
          course_scope: courseScope,
          campus_scope: campusScope,
          granted_minutes: Number(minutes) || 0,
          expires_on: expiresOn,
          source_ref: sourceRef.trim(),
        })
        void showToast('success', t('课时包已核准入账', 'Hour package granted'))
        onChanged()
        onClose()
      } else if (activeMode.kind === 'new_adjustment') {
        await api.requestHourAdjustment({
          student_id: studentId,
          package_id: adjPackageId,
          kind: adjKind,
          delta_minutes: adjKind === 'expire' ? 0 : Number(minutes) || 0,
          reason: adjReason.trim(),
        })
        void showToast(
          'success',
          t(
            '课时调整申请已提交，等待独立复核人审批',
            'Adjustment requested, awaiting independent reviewer',
          ),
        )
        onChanged()
        onClose()
      } else if (activeMode.kind === 'csv_import') {
        if (!importPreview) {
          const prev = await api.previewImport(importKind, csvText)
          setImportPreview(prev)
          void showToast(
            prev.error_rows > 0 ? 'warning' : 'success',
            t(
              `预检完成：有效 ${prev.valid_rows} 行，错误 ${prev.error_rows} 行`,
              `Previewed: ${prev.valid_rows} valid, ${prev.error_rows} error(s)`,
            ),
          )
        } else {
          const res = await api.commitImport(importPreview.id)
          void showToast(
            'success',
            t(
              `导入提交成功：落库 ${res.committed_rows} 行`,
              `Committed ${res.committed_rows} row(s)`,
            ),
          )
          onChanged()
          onClose()
        }
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title =
    activeMode?.kind === 'ledger'
      ? `${activeMode.student.name} · ${t('分钟制课时账本', 'Hour Ledger')}`
      : activeMode?.kind === 'new_package'
        ? t('核准新增课时包', 'Grant Hour Package')
        : activeMode?.kind === 'new_adjustment'
          ? t('发起课时调整/冻结申请', 'Request Hour Adjustment')
          : t('CSV 批量导入预检', 'CSV Import Preview')

  const subtitle =
    activeMode?.kind === 'ledger'
      ? `${activeMode.student.code} · ${t('可用 / 冻结 / 失效 / 受限独立子账核算', 'Available / Frozen / Expired / Restricted sub-accounts')}`
      : activeMode?.kind === 'new_package'
        ? t('来源号仅作教务核准依据，不等同于在线收款凭证', 'Academic grant reference, not a payment receipt')
        : t('人工增减、冻结解冻与到期转出严格双人独立审批', 'Dual-person approval enforced')

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass={activeMode?.kind === 'ledger' ? 'md:w-[640px]' : 'md:w-[540px]'}
      footer={
        activeMode?.kind === 'ledger' ? (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] cl-hover-fill transition-colors"
            >
              {t('关闭', 'Close')}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] cl-hover-fill transition-colors"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={
                busy ||
                (activeMode?.kind === 'csv_import' &&
                  importPreview !== null &&
                  importPreview.error_rows > 0)
              }
              onClick={() => void handleSubmit()}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white cl-hover-primary transition-colors disabled:opacity-50"
            >
              {busy
                ? t('处理中...', 'Working...')
                : activeMode?.kind === 'csv_import'
                  ? importPreview
                    ? t('原子提交入库', 'Commit Batch')
                    : t('预检校验', 'Preview CSV')
                  : t('确认提交', 'Submit')}
            </button>
          </div>
        )
      }
    >
      {activeMode?.kind === 'ledger' ? (
        <div className="space-y-4">
          {loadingLedger || !ledger ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              {t('正在核对课时流水...', 'Reconciling hour ledger...')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('可用分钟', 'Available')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--primary-text)] tabular-nums">
                    {ledger.available_minutes}m
                  </div>
                  <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                    ≈ {formatMinutesAsLessons(ledger.available_minutes, 45)}{' '}
                    {t('课时(45m)', 'les.')}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('冻结子账', 'Frozen')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--info-text)] tabular-nums">
                    {ledger.frozen_minutes}m
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('失效子账', 'Expired')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--text-2)] tabular-nums">
                    {ledger.expired_minutes}m
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('受限余额', 'Restricted')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--warning-text)] tabular-nums">
                    {ledger.restricted_minutes}m
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  {ledger.ledger_reconciled
                    ? t(
                        '账本守恒校验通过：全部子账流水汇总与课时包余额完全一致',
                        'Conservation verified: ledger sums match all sub-account balances',
                      )
                    : t('检测到子账核对差异', 'Reconciliation mismatch detected')}
                </span>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {t('课时包明细（按最早到期优先消耗）', 'Hour Packages (Earliest Expiry First)')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {ledger.packages.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text)]">
                          {p.course_name} ·{' '}
                          <span className="text-[var(--text-3)]">
                            {p.source_ref}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          {t('效期至', 'Expires')} {p.expires_on} ·{' '}
                          {t('授予', 'Granted')} {p.granted_minutes}m
                        </div>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-semibold text-[var(--text)]">
                          {p.available_minutes}m
                        </span>
                        <StatusPill
                          label={p.status}
                          tone={
                            p.status === 'active'
                              ? 'primary'
                              : p.status === 'frozen'
                                ? 'info'
                                : 'neutral'
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {t('不可变课时流水', 'Immutable Hour Ledger')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {ledger.entries.map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text)] truncate">
                          {e.reason || e.kind}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          {e.kind} · {e.sub_account} · {e.created_at.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          e.delta_minutes >= 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {e.delta_minutes >= 0 ? `+${e.delta_minutes}m` : `${e.delta_minutes}m`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}

      {activeMode?.kind === 'new_package' ? (
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('学员', 'Student')}
            </label>
            <AppSelect
              value={studentId}
              onValueChange={setStudentId}
              options={students.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.code})`,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('适用课程范围', 'Course Scope')}
              </label>
              <AppSelect
                value={courseScope}
                onValueChange={setCourseScope}
                options={(resources?.courses ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.name} (${c.standard_minutes}m)`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('适用校区', 'Campus Scope')}
              </label>
              <AppSelect
                value={campusScope}
                onValueChange={setCampusScope}
                options={[
                  { value: '', label: t('全校区通用', 'All Campuses') },
                  ...(resources?.campuses ?? []).map((c) => ({
                    value: c.id,
                    label: c.name,
                  })),
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('授予分钟数（正整数）', 'Granted Minutes')}
              </label>
              <input
                type="number"
                min={1}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className="cl-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('到期日期', 'Expiration Date')}
              </label>
              <input
                type="date"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
                className="cl-input"
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('独立核准来源号（非收款凭证）', 'Approved Source Ref')}
            </label>
            <input
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              className="cl-input"
            />
          </div>
        </div>
      ) : null}

      {activeMode?.kind === 'new_adjustment' ? (
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('学员', 'Student')}
            </label>
            <AppSelect
              value={studentId}
              onValueChange={(v) => {
                setStudentId(v)
                const pkg = packages.find((p) => p.student_id === v)
                setAdjPackageId(pkg?.id ?? '')
              }}
              options={students.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.code})`,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('调整类型', 'Adjustment Kind')}
              </label>
              <AppSelect
                value={adjKind}
                onValueChange={setAdjKind}
                options={[
                  { value: 'adjust_add', label: t('核准增补分钟', 'Add Minutes') },
                  { value: 'gift', label: t('赠送课时', 'Gift Minutes') },
                  { value: 'adjust_deduct', label: t('核减可用分钟', 'Deduct Minutes') },
                  { value: 'freeze', label: t('冻结（可用→冻结零和）', 'Freeze (Zero-sum)') },
                  { value: 'unfreeze', label: t('解冻（冻结→可用零和）', 'Unfreeze (Zero-sum)') },
                  { value: 'expire', label: t('到期转出至失效子账', 'Expire Remaining') },
                  { value: 'extend_restricted', label: t('延展受限余额', 'Extend Restricted') },
                  { value: 'transfer_convert', label: t('转班课时换算', 'Transfer Conversion') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('目标课时包', 'Target Package')}
              </label>
              <AppSelect
                value={adjPackageId}
                onValueChange={setAdjPackageId}
                options={studentPackages.map((p) => ({
                  value: p.id,
                  label: `${p.source_ref} (${p.available_minutes}m · ${p.status})`,
                }))}
                placeholder={t('自动选择最早到期包', 'Auto earliest-expiry')}
              />
            </div>
          </div>
          {adjKind !== 'expire' ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('变动分钟数', 'Delta Minutes')}
              </label>
              <input
                type="number"
                min={1}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className="cl-input tabular-nums"
              />
            </div>
          ) : null}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('调整原因（禁止申请人自批）', 'Reason (Self-approval forbidden)')}
            </label>
            <textarea
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              className="cl-textarea"
            />
          </div>
        </div>
      ) : null}

      {activeMode?.kind === 'csv_import' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
            <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
            <span>
              {t(
                '失败批次不会留下半张正式业务单；坏行阻断提交。',
                'Failed batches never leave partial official records; errors block commit.',
              )}
            </span>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('导入模板类型', 'Import Kind')}
            </label>
            <AppSelect
              value={importKind}
              onValueChange={(v) => {
                const k = v as 'students' | 'hour_packages'
                setImportKind(k)
                setImportPreview(null)
                setCsvText(
                  k === 'students'
                    ? 'code,name,campus_code,guardian_name,relationship,contact_ref\nST-2027-010,陆知夏,SH-01,陆女士,母亲,13800011010'
                    : 'student_code,course_code,granted_minutes,expires_on,source_ref\nST-2027-003,PIANO-45,45,2027-12-31,OPENING-2027-010',
                )
              }}
              options={[
                { value: 'students', label: t('学员与监护授权 CSV', 'Students & Guardians CSV') },
                {
                  value: 'hour_packages',
                  label: t('期初课时包核准 CSV（需复核权限）', 'Opening Hour Packages CSV'),
                },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('CSV 数据（UTF-8）', 'CSV Content (UTF-8)')}
            </label>
            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setImportPreview(null)
              }}
              rows={6}
              className="cl-textarea font-mono text-xs"
            />
          </div>
          {importPreview ? (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-2">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                <span>
                  {t(
                    `共 ${importPreview.total_rows} 行：有效 ${importPreview.valid_rows} · 重复跳过 ${importPreview.skipped_rows} · 错误 ${importPreview.error_rows}`,
                    `Total ${importPreview.total_rows}: ${importPreview.valid_rows} valid, ${importPreview.skipped_rows} skipped, ${importPreview.error_rows} error`,
                  )}
                </span>
              </div>
              {importPreview.rows.map((r) => (
                <div
                  key={r.row_no}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="tabular-nums text-[var(--text-2)]">
                    #{r.row_no} {r.source_key}
                  </span>
                  <span
                    className={
                      r.status === 'valid'
                        ? 'text-[var(--primary-text)]'
                        : r.status === 'duplicate'
                          ? 'text-[var(--warning-text)]'
                          : 'text-[var(--danger-text)]'
                    }
                  >
                    {r.status} {r.error ? `· ${r.error}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
