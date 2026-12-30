import { useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { downloadImportTemplate } from '@/lib/export'
import { useLocale } from '@/lib/i18n'
import type { BatchImportResult, CustomFieldDef } from '@/lib/types'

interface FieldSpec {
  key: string
  labelZh: string
  labelEn: string
  aliases: Array<string>
  isDate?: boolean
  isNumber?: boolean
}

const STANDARD_FIELDS: Array<FieldSpec> = [
  {
    key: 'employeeNo',
    labelZh: '员工工号',
    labelEn: 'Employee No.',
    aliases: ['工号', '员工工号', '编号', 'employeeno', 'employee no', 'employee_no', 'emp_no', 'empno'],
  },
  {
    key: 'name',
    labelZh: '姓名（必填）',
    labelEn: 'Full Name (Required)',
    aliases: ['姓名', '员工姓名', '名字', 'name', 'full name', 'fullname', 'employee name'],
  },
  {
    key: 'englishName',
    labelZh: '英文名',
    labelEn: 'English Name',
    aliases: ['英文名', 'englishname', 'english name', 'english_name'],
  },
  {
    key: 'departmentName',
    labelZh: '所属部门',
    labelEn: 'Department',
    aliases: ['部门', '所属部门', 'department', 'dept', 'departmentname', 'department_name'],
  },
  {
    key: 'position',
    labelZh: '岗位名称',
    labelEn: 'Job Title',
    aliases: ['岗位', '岗位名称', '职位', 'position', 'title', 'job title', 'role'],
  },
  {
    key: 'jobLevel',
    labelZh: '职级',
    labelEn: 'Level',
    aliases: ['职级', '级别', 'level', 'joblevel', 'job_level', 'grade'],
  },
  {
    key: 'managerName',
    labelZh: '汇报对象',
    labelEn: 'Reporting Manager',
    aliases: ['汇报对象', '直属上级', '上级', '经理', 'manager', 'managername', 'manager_name', 'reporting manager'],
  },
  {
    key: 'status',
    labelZh: '员工状态',
    labelEn: 'Status',
    aliases: ['状态', '员工状态', '在职状态', 'status'],
  },
  {
    key: 'employmentType',
    labelZh: '用工类型',
    labelEn: 'Employment Type',
    aliases: ['用工类型', '雇佣类型', '员工类型', 'employmenttype', 'employment type', 'employment_type', 'type'],
  },
  {
    key: 'gender',
    labelZh: '性别',
    labelEn: 'Gender',
    aliases: ['性别', 'gender', 'sex'],
  },
  {
    key: 'phone',
    labelZh: '手机号',
    labelEn: 'Phone',
    aliases: ['手机号', '手机', '电话', '联系电话', 'phone', 'mobile', 'tel'],
  },
  {
    key: 'email',
    labelZh: '工作邮箱',
    labelEn: 'Work Email',
    aliases: ['邮箱', '工作邮箱', '电子邮箱', 'email', 'mail', 'work email'],
  },
  {
    key: 'workLocation',
    labelZh: '工作地点',
    labelEn: 'Work Location',
    aliases: ['工作地点', '办公地点', '地点', '城市', 'location', 'worklocation', 'work location', 'work_location'],
  },
  {
    key: 'hireDate',
    labelZh: '入职日期',
    labelEn: 'Hire Date',
    aliases: ['入职日期', '入职时间', 'hiredate', 'hire date', 'hire_date', 'join date'],
    isDate: true,
  },
  {
    key: 'probationEndDate',
    labelZh: '试用期截止日',
    labelEn: 'Probation End Date',
    aliases: ['试用期截止', '试用期截止日', '试用期结束', 'probationenddate', 'probation end', 'probation_end_date'],
    isDate: true,
  },
  {
    key: 'regularDate',
    labelZh: '转正日期',
    labelEn: 'Regularization Date',
    aliases: ['转正日期', 'regulardate', 'regular date', 'regular_date'],
    isDate: true,
  },
  {
    key: 'contractType',
    labelZh: '合同类型',
    labelEn: 'Contract Type',
    aliases: ['合同类型', 'contracttype', 'contract type', 'contract_type'],
  },
  {
    key: 'contractStartDate',
    labelZh: '合同起始日',
    labelEn: 'Contract Start',
    aliases: ['合同起始日', '合同开始', '合同开始日期', 'contractstartdate', 'contract start', 'contract_start_date'],
    isDate: true,
  },
  {
    key: 'contractEndDate',
    labelZh: '合同到期日',
    labelEn: 'Contract End',
    aliases: ['合同到期日', '合同结束', '合同结束日期', 'contractenddate', 'contract end', 'contract_end_date'],
    isDate: true,
  },
  {
    key: 'birthday',
    labelZh: '出生日期',
    labelEn: 'Birthday',
    aliases: ['出生日期', '生日', 'birthday', 'dob', 'birth date'],
    isDate: true,
  },
  {
    key: 'education',
    labelZh: '最高学历',
    labelEn: 'Education',
    aliases: ['学历', '最高学历', 'education', 'degree'],
  },
  {
    key: 'school',
    labelZh: '毕业院校',
    labelEn: 'School / University',
    aliases: ['毕业院校', '院校', '学校', 'school', 'university'],
  },
  {
    key: 'major',
    labelZh: '所学专业',
    labelEn: 'Major',
    aliases: ['专业', '所学专业', 'major'],
  },
  {
    key: 'idCardNo',
    labelZh: '证件号码',
    labelEn: 'ID Card No.',
    aliases: ['证件号码', '身份证号', '身份证', 'idcardno', 'id card no', 'id_card_no', 'id number'],
  },
  {
    key: 'monthlySalary',
    labelZh: '税前月薪',
    labelEn: 'Monthly Salary',
    aliases: ['月薪', '税前月薪', '薪资', 'salary', 'monthlysalary', 'monthly salary', 'monthly_salary'],
    isNumber: true,
  },
  {
    key: 'emergencyContactName',
    labelZh: '紧急联系人',
    labelEn: 'Emergency Contact',
    aliases: ['紧急联系人', 'emergencycontactname', 'emergency contact', 'emergency_contact_name'],
  },
  {
    key: 'emergencyContactRelation',
    labelZh: '紧急联系人关系',
    labelEn: 'Emergency Relation',
    aliases: ['紧急联系人关系', '联系人关系', 'relation', 'emergency relation', 'emergency_contact_relation'],
  },
  {
    key: 'emergencyContactPhone',
    labelZh: '紧急联系电话',
    labelEn: 'Emergency Phone',
    aliases: ['紧急联系电话', '紧急联系人电话', 'emergency phone', 'emergency_contact_phone'],
  },
  {
    key: 'notes',
    labelZh: '备注',
    labelEn: 'Notes',
    aliases: ['备注', '备注信息', '说明', 'notes', 'note', 'remark'],
  },
]

const DATE_FIELDS = new Set(
  STANDARD_FIELDS.filter((f) => f.isDate).map((f) => f.key),
)

function normalizeCellValue(val: unknown): string {
  if (val === null || val === undefined) return ''
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10)
  }
  return String(val).trim()
}

function autoMatchHeader(
  header: string,
  customFields: Array<CustomFieldDef>,
): string {
  const norm = header.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!norm) return '__ignore__'
  for (const spec of STANDARD_FIELDS) {
    if (
      spec.key.toLowerCase() === norm ||
      spec.labelZh.toLowerCase() === norm ||
      spec.labelEn.toLowerCase() === norm ||
      spec.aliases.some((a) => a === norm)
    ) {
      return spec.key
    }
  }
  for (const cf of customFields) {
    if (
      cf.label.trim().toLowerCase() === norm ||
      cf.fieldKey.trim().toLowerCase() === norm
    ) {
      return `cf:${cf.fieldKey}`
    }
  }
  return '__ignore__'
}

function isLikelyDate(val: string): boolean {
  if (!val) return true
  return /^\d{4}-\d{2}-\d{2}$/.test(val)
}

export function BatchImportDrawer({
  open,
  customFields,
  onOpenChange,
  onImported,
}: {
  open: boolean
  customFields: Array<CustomFieldDef>
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const { locale, t } = useLocale()
  const fileRef = useRef<HTMLInputElement>(null)

  const [fileName, setFileName] = useState('')
  const [headers, setHeaders] = useState<Array<string>>([])
  const [rawRows, setRawRows] = useState<Array<Record<string, string>>>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [strategy, setStrategy] = useState<'skip' | 'overwrite'>('skip')
  const [importing, setImporting] = useState(false)
  const [report, setReport] = useState<BatchImportResult | null>(null)

  const targetOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: '__ignore__', label: t('mappingIgnore') },
      ...STANDARD_FIELDS.map((f) => ({
        value: f.key,
        label: locale === 'zh' ? f.labelZh : f.labelEn,
      })),
    ]
    for (const cf of customFields) {
      opts.push({
        value: `cf:${cf.fieldKey}`,
        label: `[${t('mappingCustomGroup')}] ${cf.label}`,
      })
    }
    return opts
  }, [customFields, locale, t])

  function resetAll() {
    setFileName('')
    setHeaders([])
    setRawRows([])
    setMapping({})
    setReport(null)
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array', cellDates: true })
      const sheetName = wb.SheetNames[0]
      if (!sheetName) {
        await showToast('warning', t('noData'))
        return
      }
      const ws = wb.Sheets[sheetName]
      const matrix = XLSX.utils.sheet_to_json<Array<unknown>>(ws, {
        header: 1,
        defval: '',
      })
      if (matrix.length < 2) {
        await showToast('warning', t('noData'))
        return
      }
      const rawHdrs = (matrix[0] ?? []).map((h, i) => {
        const s = normalizeCellValue(h)
        return s || `Col ${i + 1}`
      })
      const parsedRows: Array<Record<string, string>> = []
      for (let r = 1; r < matrix.length; r++) {
        const rowArr = matrix[r] ?? []
        const obj: Record<string, string> = {}
        let hasAny = false
        for (let c = 0; c < rawHdrs.length; c++) {
          const val = normalizeCellValue(rowArr[c])
          obj[rawHdrs[c]] = val
          if (val !== '') hasAny = true
        }
        if (hasAny) parsedRows.push(obj)
      }
      const autoMap: Record<string, string> = {}
      for (const h of rawHdrs) {
        autoMap[h] = autoMatchHeader(h, customFields)
      }
      setFileName(file.name)
      setHeaders(rawHdrs)
      setRawRows(parsedRows)
      setMapping(autoMap)
      setReport(null)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  const mappedPreview = useMemo(() => {
    return rawRows.map((row, idx) => {
      const out: Record<string, unknown> = { rowNumber: idx + 2 }
      const cfValues: Record<string, string> = {}
      const warnings: Array<string> = []

      for (const h of headers) {
        const target = mapping[h]
        if (!target || target === '__ignore__') continue
        const val = row[h] ?? ''
        if (target.startsWith('cf:')) {
          const cfKey = target.slice(3)
          if (val !== '') cfValues[cfKey] = val
        } else {
          out[target] = val
          if (DATE_FIELDS.has(target) && val !== '' && !isLikelyDate(val)) {
            warnings.push(`${target}: ${t('previewInvalidDate')}`)
          }
        }
      }
      if (Object.keys(cfValues).length > 0) {
        out.customFields = cfValues
      }
      const nameVal = String(out.name ?? '').trim()
      const hasError = !nameVal
      if (hasError) warnings.unshift(t('previewMissingName'))
      return {
        rowNumber: idx + 2,
        payload: out,
        name: nameVal,
        employeeNo: String(out.employeeNo ?? ''),
        departmentName: String(out.departmentName ?? ''),
        position: String(out.position ?? ''),
        phone: String(out.phone ?? ''),
        hasError,
        warnings,
      }
    })
  }, [rawRows, headers, mapping, t])

  const validCount = mappedPreview.filter((r) => !r.hasError).length
  const errorCount = mappedPreview.length - validCount

  async function handleRunImport() {
    if (mappedPreview.length === 0) return
    setImporting(true)
    try {
      const res = await api.batchImportEmployees({
        conflictStrategy: strategy,
        rows: mappedPreview.map((r) => r.payload),
      })
      setReport(res)
      onImported()
      await showToast(
        'success',
        `${t('importCreated')} ${res.created} · ${t('importUpdated')} ${res.updated} · ${t('importSkipped')} ${res.skipped}`,
      )
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setImporting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
      }}
      title={t('batchImportTitle')}
      description={t('batchImportDesc')}
      sizeClassName="md:max-w-[760px]"
      footer={
        report ? (
          <>
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
            >
              {t('importReset')}
            </button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary"
            >
              {t('close')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={importing || mappedPreview.length === 0}
              onClick={() => void handleRunImport()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-50"
            >
              {importing
                ? t('importing')
                : t('startImport', { count: mappedPreview.length })}
            </button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {/* Template Download Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <span>{t('uploadImportHint')}</span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void downloadImportTemplate('xlsx', customFields, locale)
              }
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill"
            >
              <Download className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('downloadXlsxTpl')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadImportTemplate('csv', customFields, locale)
              }
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rs-hover-fill"
            >
              <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('downloadCsvTpl')}</span>
            </button>
          </div>
        </div>

        {/* File Upload Dropzone */}
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
        {headers.length === 0 ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--fill-strong)] bg-[var(--block-2)] px-6 py-12 text-center transition-colors hover:border-[var(--brand)]"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <Upload className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-[var(--text)]">
              {t('uploadImportFile')}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              .xlsx / .xls / .csv
            </span>
          </button>
        ) : report ? (
          /* Import Result Report */
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <CheckCircle2 className="h-5 w-5 text-[var(--primary-text)]" />
              <span>{t('importReportTitle')}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--primary-soft)] p-3">
                <div className="text-[11px] text-[var(--primary-text)]">
                  {t('importCreated')}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--primary-text)]">
                  {report.created}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--info-soft)] p-3">
                <div className="text-[11px] text-[var(--info-text)]">
                  {t('importUpdated')}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--info-text)]">
                  {report.updated}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-3">
                <div className="text-[11px] text-[var(--warning-text)]">
                  {t('importSkipped')}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--warning-text)]">
                  {report.skipped}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-3">
                <div className="text-[11px] text-[var(--danger-text)]">
                  {t('importFailed')}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--danger-text)]">
                  {report.failed}
                </div>
              </div>
            </div>

            {report.errors.length > 0 && (
              <div className="space-y-1.5 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                {report.errors.map((err, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Row #{err.rowNumber}: {err.reason}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Active File: Strategy + Column Mapping + Live Preview */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-[var(--text)]">
                  {fileName}
                </span>
                <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 tabular-nums text-[11px] text-[var(--text-2)]">
                  {rawRows.length} rows
                </span>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{t('reuploadFile')}</span>
              </button>
            </div>

            {/* Conflict Strategy */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('conflictStrategy')}
              </div>
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                {(
                  [
                    ['skip', t('conflictSkip')],
                    ['overwrite', t('conflictOverwrite')],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setStrategy(val)}
                    className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                      strategy === val
                        ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Visual Column Mapping */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('mappingSectionTitle')}
              </div>
              <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2.5 pr-3 pl-3 font-medium">
                        {t('mappingColSource')}
                      </th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-medium">
                        {t('mappingColSample')}
                      </th>
                      <th className="whitespace-nowrap py-2.5 pr-3 pl-3 font-medium">
                        {t('mappingColTarget')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {headers.map((h) => (
                      <tr key={h}>
                        <td className="whitespace-nowrap py-2 pr-3 pl-3 font-medium text-[var(--text)]">
                          {h}
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-2 text-[var(--text-3)]">
                          {rawRows[0]?.[h] || '-'}
                        </td>
                        <td className="w-56 py-1.5 pr-3 pl-3">
                          <AppSelect
                            value={mapping[h] ?? '__ignore__'}
                            onValueChange={(v) =>
                              setMapping((prev) => ({ ...prev, [h]: v }))
                            }
                            options={targetOptions}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Preview & Validation */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('previewSectionTitle')}
                </span>
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium tabular-nums text-[var(--primary-text)]">
                    {t('previewValidCount', { valid: validCount })}
                  </span>
                  {errorCount > 0 && (
                    <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold tabular-nums text-[var(--danger-text)]">
                      {t('previewErrorCount', { errors: errorCount })}
                    </span>
                  )}
                </div>
              </div>
              <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2 pr-2 pl-3 font-medium">
                        #
                      </th>
                      <th className="whitespace-nowrap px-2 py-2 font-medium">
                        {t('fieldEmployeeNo')}
                      </th>
                      <th className="whitespace-nowrap px-2 py-2 font-medium">
                        {t('fieldName')}
                      </th>
                      <th className="whitespace-nowrap px-2 py-2 font-medium">
                        {t('fieldDepartment')}
                      </th>
                      <th className="whitespace-nowrap px-2 py-2 font-medium">
                        {t('fieldPosition')}
                      </th>
                      <th className="whitespace-nowrap py-2 pr-3 pl-2 font-medium">
                        {t('fieldPhone')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {mappedPreview.slice(0, 12).map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.hasError ? 'bg-[var(--danger-soft)]' : ''
                        }
                      >
                        <td className="whitespace-nowrap py-2 pr-2 pl-3 tabular-nums text-[var(--text-3)]">
                          {row.rowNumber}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 font-mono text-[var(--text-2)]">
                          {row.employeeNo || '-'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 font-medium text-[var(--text)]">
                          {row.name || (
                            <span className="font-semibold text-[var(--danger-text)]">
                              {t('previewMissingName')}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-[var(--text-2)]">
                          {row.departmentName || '-'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-[var(--text-2)]">
                          {row.position || '-'}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 pl-2 tabular-nums text-[var(--text-2)]">
                          {row.phone || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
