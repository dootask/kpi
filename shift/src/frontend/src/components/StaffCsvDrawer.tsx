import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileSpreadsheet } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { CsvPreviewRow, EmployeeRecord, StoreRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

export type StaffDrawerMode = 'employee' | 'qualification' | 'availability' | 'csv'

const SAMPLE_CSV = `empCode,name,storeId,primaryPosition,certCode,expiresAt,unavailableDay
00108,黄文杰,store_thwxc,收银,CERT-SY-2610,2027-08-31,2
00109,孙雨晴,store_thwxc,服务台,CERT-FW-2611,2027-09-30,6
00110,异常示例行,unknown_store,收银,CERT-BAD,2027/01/01,9`

export interface StaffCsvDrawerProps {
  open: boolean
  mode: StaffDrawerMode
  onClose: () => void
  stores: StoreRecord[]
  employees: EmployeeRecord[]
  onSaved: () => void
}

export default function StaffCsvDrawer({
  open,
  mode,
  onClose,
  stores,
  employees,
  onSaved,
}: StaffCsvDrawerProps) {
  const { lang, t } = useI18n()
  const snapMode = useFrozenSnapshot(mode, open) ?? 'employee'

  // Employee fields
  const [empCode, setEmpCode] = useState('')
  const [empName, setEmpName] = useState('')
  const [storeId, setStoreId] = useState('')
  const [primaryPosition, setPrimaryPosition] = useState('收银')
  const [department, setDepartment] = useState('')
  const [phoneMasked, setPhoneMasked] = useState('')

  // Qualification fields
  const [employeeId, setEmployeeId] = useState('')
  const [position, setPosition] = useState('收银')
  const [certCode, setCertCode] = useState('')
  const [expiresAt, setExpiresAt] = useState('2027-12-31')
  const [qualNotes, setQualNotes] = useState('')

  // Availability fields
  const [dayOfWeek, setDayOfWeek] = useState('3')
  const [specificDate, setSpecificDate] = useState('')
  const [reason, setReason] = useState('')

  // CSV fields
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [previewRows, setPreviewRows] = useState<CsvPreviewRow[]>([])
  const [previewMeta, setPreviewMeta] = useState<{
    valid: number
    error: number
  } | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  useEffect(() => {
    if (!open) return
    setErrMsg('')
    setStoreId(stores[0]?.id || 'store_thwxc')
    setEmployeeId(employees[0]?.id || '')
    setEmpCode('')
    setEmpName('')
    setPrimaryPosition('收银')
    setDepartment('')
    setPhoneMasked('')
    setPosition('收银')
    setCertCode('')
    setExpiresAt('2027-12-31')
    setQualNotes('')
    setDayOfWeek('3')
    setSpecificDate('')
    setReason('')
    setPreviewRows([])
    setPreviewMeta(null)
  }, [open, mode, stores, employees])

  const handlePreviewCsv = async () => {
    setSubmitting(true)
    setErrMsg('')
    try {
      const res = await api.previewEmployeesCsv(csvText)
      setPreviewRows(res.rows)
      setPreviewMeta({ valid: res.validCount, error: res.errorCount })
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleCommitCsv = async () => {
    setSubmitting(true)
    setErrMsg('')
    try {
      const res = await api.importEmployeesCsv(csvText)
      await hostToast(
        'success',
        lang === 'en'
          ? `Imported ${res.importedCount} rows (skipped ${res.skippedCount} invalid)`
          : `成功导入 ${res.importedCount} 条，跳过错误行 ${res.skippedCount} 条`,
      )
      onSaved()
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrMsg('')
    try {
      if (snapMode === 'employee') {
        await api.createEmployee(
          {
            empCode,
            name: empName,
            storeId,
            primaryPosition,
            department,
            phoneMasked,
          },
          `emp-${empCode}-${Date.now()}`,
        )
        await hostToast(
          'success',
          lang === 'en' ? 'Employee added' : '员工建档成功',
        )
      } else if (snapMode === 'qualification') {
        await api.createQualification({
          employeeId,
          position,
          certCode,
          expiresAt,
          notes: qualNotes,
        })
        await hostToast(
          'success',
          lang === 'en' ? 'Qualification recorded' : '岗位资格登记成功',
        )
      } else if (snapMode === 'availability') {
        await api.createAvailability({
          employeeId,
          dayOfWeek: specificDate ? 0 : Number(dayOfWeek),
          specificDate,
          kind: 'unavailable',
          reason,
        })
        await hostToast(
          'success',
          lang === 'en' ? 'Unavailability recorded' : '不可用时段已登记',
        )
      }
      onSaved()
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    snapMode === 'csv'
      ? t('importCsv')
      : snapMode === 'qualification'
        ? t('addQual')
        : snapMode === 'availability'
          ? t('addUnavail')
          : t('addEmployee')

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={title}
      widthClass={snapMode === 'csv' ? 'md:w-[640px]' : 'md:w-[520px]'}
      footer={
        snapMode === 'csv' ? (
          <>
            <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
            <SecondaryButton disabled={submitting} onClick={handlePreviewCsv}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {lang === 'en' ? 'Preview & Validate' : '校验预览'}
            </SecondaryButton>
            <PrimaryButton
              disabled={submitting || (previewMeta !== null && previewMeta.valid === 0)}
              onClick={handleCommitCsv}
            >
              {lang === 'en' ? 'Import Valid Rows' : '确认导入有效行'}
            </PrimaryButton>
          </>
        ) : (
          <>
            <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
            <PrimaryButton
              disabled={submitting}
              onClick={() => {
                const f = document.getElementById(
                  'staff-drawer-form',
                ) as HTMLFormElement | null
                f?.requestSubmit()
              }}
            >
              {submitting ? t('loading') : t('btnSave')}
            </PrimaryButton>
          </>
        )
      }
    >
      {errMsg ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger-text)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      ) : null}

      {snapMode === 'csv' ? (
        <div className="space-y-4">
          <div className="text-xs leading-relaxed text-[var(--text-2)]">
            {lang === 'en'
              ? 'Columns: empCode,name,storeId,primaryPosition,certCode,expiresAt,unavailableDay (1=Mon..7=Sun). Leading zeros in empCode are preserved.'
              : '列格式：工号,姓名,门店ID,主岗位,证书编号,到期日(YYYY-MM-DD),固定不可用星期(1-7)。支持前导零工号与逐行错误预览。'}
          </div>
          <textarea
            className="sh-textarea min-h-[140px] font-mono text-xs"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          {previewMeta ? (
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1 text-[var(--primary-text)] font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {lang === 'en'
                  ? `Valid: ${previewMeta.valid}`
                  : `通过校验：${previewMeta.valid} 行`}
              </span>
              {previewMeta.error > 0 ? (
                <span className="inline-flex items-center gap-1 text-[var(--danger-text)] font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {lang === 'en'
                    ? `Errors: ${previewMeta.error}`
                    : `错误行：${previewMeta.error} 行（导入时将跳过）`}
                </span>
              ) : null}
            </div>
          ) : null}
          {previewRows.length > 0 ? (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {previewRows.map((row) => (
                <div
                  key={row.line}
                  className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums text-[var(--text-3)]">
                        L{row.line}
                      </span>
                      <span className="font-mono font-medium">
                        {row.empCode}
                      </span>
                      <span className="font-medium">{row.name}</span>
                      <span className="text-[var(--text-3)]">
                        {row.storeId} · {row.primaryPosition}
                      </span>
                    </div>
                    {!row.valid ? (
                      <div className="mt-1 text-[var(--danger-text)]">
                        {row.error}
                      </div>
                    ) : null}
                  </div>
                  <StatusPill
                    label={
                      row.valid
                        ? lang === 'en'
                          ? 'OK'
                          : '通过'
                        : lang === 'en'
                          ? 'Error'
                          : '错误'
                    }
                    tone={row.valid ? 'success' : 'danger'}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <form
          id="staff-drawer-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {snapMode === 'employee' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Employee Code' : '员工工号'}
                  </FieldLabel>
                  <input
                    type="text"
                    className="sh-input font-mono"
                    value={empCode}
                    onChange={(e) => setEmpCode(e.target.value)}
                    placeholder="00108"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Full Name' : '姓名'}
                  </FieldLabel>
                  <input
                    type="text"
                    className="sh-input"
                    value={empName}
                    onChange={(e) => setEmpName(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Store' : '所属门店'}
                  </FieldLabel>
                  <AppSelect
                    value={storeId}
                    onValueChange={setStoreId}
                    options={stores.map((s) => ({
                      value: s.id,
                      label: s.name,
                    }))}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Primary Position' : '主岗位'}
                  </FieldLabel>
                  <AppSelect
                    value={primaryPosition}
                    onValueChange={setPrimaryPosition}
                    options={[
                      { value: '收银', label: '收银' },
                      { value: '服务台', label: '服务台' },
                      { value: '夜班补货', label: '夜班补货' },
                      { value: '导购', label: '导购' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <FieldLabel>
                    {lang === 'en' ? 'Department' : '班组/部门'}
                  </FieldLabel>
                  <input
                    type="text"
                    className="sh-input"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>
                    {lang === 'en' ? 'Masked Phone' : '脱敏手机号'}
                  </FieldLabel>
                  <input
                    type="text"
                    className="sh-input"
                    value={phoneMasked}
                    onChange={(e) => setPhoneMasked(e.target.value)}
                    placeholder="138****0000"
                  />
                </div>
              </div>
            </>
          ) : snapMode === 'qualification' ? (
            <>
              <div>
                <FieldLabel required>
                  {lang === 'en' ? 'Employee' : '员工'}
                </FieldLabel>
                <AppSelect
                  value={employeeId}
                  onValueChange={setEmployeeId}
                  options={employees.map((e) => ({
                    value: e.id,
                    label: `${e.name} (${e.empCode})`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Position' : '认证岗位'}
                  </FieldLabel>
                  <AppSelect
                    value={position}
                    onValueChange={setPosition}
                    options={[
                      { value: '收银', label: '收银' },
                      { value: '服务台', label: '服务台' },
                      { value: '夜班补货', label: '夜班补货' },
                      { value: '导购', label: '导购' },
                    ]}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'en' ? 'Expires At' : '资格有效期至'}
                  </FieldLabel>
                  <input
                    type="date"
                    className="sh-input"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <FieldLabel>
                  {lang === 'en' ? 'Certificate Code' : '资格证编号'}
                </FieldLabel>
                <input
                  type="text"
                  className="sh-input font-mono"
                  value={certCode}
                  onChange={(e) => setCertCode(e.target.value)}
                  placeholder="CERT-SY-2612"
                />
              </div>
              <div>
                <FieldLabel>{lang === 'en' ? 'Notes' : '备注'}</FieldLabel>
                <textarea
                  className="sh-textarea"
                  value={qualNotes}
                  onChange={(e) => setQualNotes(e.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <FieldLabel required>
                  {lang === 'en' ? 'Employee' : '员工'}
                </FieldLabel>
                <AppSelect
                  value={employeeId}
                  onValueChange={setEmployeeId}
                  options={employees.map((e) => ({
                    value: e.id,
                    label: `${e.name} (${e.empCode})`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <FieldLabel>
                    {lang === 'en' ? 'Weekly Recurring Day' : '每周固定不可用'}
                  </FieldLabel>
                  <AppSelect
                    value={dayOfWeek}
                    onValueChange={setDayOfWeek}
                    options={[
                      { value: '1', label: t('mon') },
                      { value: '2', label: t('tue') },
                      { value: '3', label: t('wed') },
                      { value: '4', label: t('thu') },
                      { value: '5', label: t('fri') },
                      { value: '6', label: t('sat') },
                      { value: '7', label: t('sun') },
                    ]}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>
                    {lang === 'en' ? 'Or Specific Date' : '或指定具体日期'}
                  </FieldLabel>
                  <input
                    type="date"
                    className="sh-input"
                    value={specificDate}
                    onChange={(e) => setSpecificDate(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <FieldLabel>{lang === 'en' ? 'Reason' : '不可用原因'}</FieldLabel>
                <textarea
                  className="sh-textarea"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'Course, approved leave reference...'
                      : '例如：个人课程 / 外部假期单号引用'
                  }
                />
              </div>
            </>
          )}
        </form>
      )}
    </RightDrawer>
  )
}
