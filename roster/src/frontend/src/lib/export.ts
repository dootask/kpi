import * as XLSX from 'xlsx'
import { api } from '@/lib/api'
import { triggerDownloadUrl } from '@/lib/dootask'
import type { Locale } from '@/lib/i18n'
import type { CustomFieldDef, Employee, Movement } from '@/lib/types'

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

export async function exportEmployeesExcel(
  employees: Array<Employee>,
  locale: Locale,
  customFields: Array<CustomFieldDef> = [],
): Promise<void> {
  const rows = employees.map((e) => {
    const base: Record<string, string> =
      locale === 'zh'
        ? {
            工号: e.employeeNo,
            姓名: e.name,
            部门: e.departmentName,
            岗位: e.position,
            职级: e.jobLevel,
            汇报对象: e.managerName,
            状态: e.status,
            用工类型: e.employmentType,
            入职日期: e.hireDate,
            试用期截止: e.probationEndDate,
            司龄: e.tenureLabelZh,
            合同起始日: e.contractStartDate,
            合同到期日: e.contractEndDate,
            手机号: e.phone,
            邮箱: e.email,
            工作地点: e.workLocation,
            最高学历: e.education,
            毕业院校: e.school,
          }
        : {
            'Employee No': e.employeeNo,
            Name: e.name,
            Department: e.departmentName,
            Position: e.position,
            Level: e.jobLevel,
            Manager: e.managerName,
            Status: e.status,
            Type: e.employmentType,
            'Hire Date': e.hireDate,
            'Probation End': e.probationEndDate,
            Tenure: e.tenureLabelEn,
            'Contract Start': e.contractStartDate,
            'Contract End': e.contractEndDate,
            Phone: e.phone,
            Email: e.email,
            Location: e.workLocation,
            Education: e.education,
            School: e.school,
          }
    for (const cf of customFields) {
      base[cf.label] = e.customFields?.[cf.fieldKey] ?? ''
    }
    return base
  })
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(rows)
  XLSX.utils.book_append_sheet(wb, ws, locale === 'zh' ? '花名册' : 'Roster')
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  const b64 = uint8ToBase64(new Uint8Array(out))
  const today = new Date().toISOString().slice(0, 10)
  const res = await api.exportFile({
    scope: 'employees',
    filename: `roster-employees-${today}.xlsx`,
    contentBase64: b64,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerDownloadUrl(res.url, res.filename)
}

export async function downloadImportTemplate(
  format: 'xlsx' | 'csv',
  customFields: Array<CustomFieldDef>,
  locale: Locale,
): Promise<void> {
  const sampleRow: Record<string, string> =
    locale === 'zh'
      ? {
          工号: 'EMP-2026-201',
          姓名: '张明远',
          部门: '研发中心',
          岗位: '全栈开发工程师',
          职级: 'P6',
          汇报对象: '林致远',
          状态: '试用期',
          用工类型: '全职',
          性别: '男',
          入职日期: '2026-10-15',
          试用期截止: '2027-01-15',
          合同类型: '固定期限',
          合同起始日: '2026-10-15',
          合同到期日: '2029-10-14',
          手机号: '13800138201',
          邮箱: 'zhang.mingyuan@example.com',
          工作地点: '上海总部 · A座12F',
          出生日期: '1996-05-12',
          最高学历: '本科',
          毕业院校: '浙江大学',
          所学专业: '软件工程',
          证件号码: '330106199605121234',
          税前月薪: '26000',
          紧急联系人: '张先生',
          紧急联系人关系: '父亲',
          紧急联系电话: '13900139201',
          备注: '校园/社会招聘示例行，可覆盖修改后导入',
        }
      : {
          'Employee No': 'EMP-2026-201',
          Name: 'Mingyuan Zhang',
          Department: 'Engineering',
          Position: 'Full-Stack Engineer',
          Level: 'P6',
          Manager: 'Zhiyuan Lin',
          Status: 'probation',
          'Employment Type': 'full_time',
          Gender: 'male',
          'Hire Date': '2026-10-15',
          'Probation End': '2027-01-15',
          'Contract Type': 'fixed_term',
          'Contract Start': '2026-10-15',
          'Contract End': '2029-10-14',
          Phone: '13800138201',
          Email: 'zhang.mingyuan@example.com',
          Location: 'Shanghai HQ · 12F',
          Birthday: '1996-05-12',
          Education: 'bachelor',
          School: 'Zhejiang University',
          Major: 'Software Engineering',
          'ID Card No': '330106199605121234',
          'Monthly Salary': '26000',
          'Emergency Contact': 'Mr. Zhang',
          'Emergency Relation': 'Father',
          'Emergency Phone': '13900139201',
          Notes: 'Sample row for batch import',
        }
  for (const cf of customFields) {
    sampleRow[cf.label] =
      cf.fieldType === 'select' && cf.options.length > 0 ? cf.options[0] : ''
  }

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet([sampleRow])
  XLSX.utils.book_append_sheet(
    wb,
    ws,
    locale === 'zh' ? '花名册导入模板' : 'Import Template',
  )

  if (format === 'csv') {
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws)
    const bytes = new TextEncoder().encode(csv)
    const b64 = uint8ToBase64(bytes)
    const res = await api.exportFile({
      scope: 'employees',
      filename: 'roster-import-template.csv',
      contentBase64: b64,
      mime: 'text/csv; charset=utf-8',
    })
    triggerDownloadUrl(res.url, res.filename)
    return
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  const b64 = uint8ToBase64(new Uint8Array(out))
  const res = await api.exportFile({
    scope: 'employees',
    filename: 'roster-import-template.xlsx',
    contentBase64: b64,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerDownloadUrl(res.url, res.filename)
}

export async function exportMovementsExcel(
  movements: Array<Movement>,
  locale: Locale,
): Promise<void> {
  const rows = movements.map((m) =>
    locale === 'zh'
      ? {
          生效日期: m.effectiveDate,
          工号: m.employeeNo,
          姓名: m.employeeName,
          异动类型: m.movementType,
          异动前部门: m.beforeDepartment,
          异动后部门: m.afterDepartment,
          异动前岗位: m.beforePosition,
          异动后岗位: m.afterPosition,
          异动前职级: m.beforeLevel,
          异动后职级: m.afterLevel,
          异动前状态: m.beforeStatus,
          异动后状态: m.afterStatus,
          异动原因: m.reason,
          操作人: m.operatorName,
        }
      : {
          'Effective Date': m.effectiveDate,
          'Employee No': m.employeeNo,
          Name: m.employeeName,
          Type: m.movementType,
          'Before Dept': m.beforeDepartment,
          'After Dept': m.afterDepartment,
          'Before Role': m.beforePosition,
          'After Role': m.afterPosition,
          'Before Level': m.beforeLevel,
          'After Level': m.afterLevel,
          'Before Status': m.beforeStatus,
          'After Status': m.afterStatus,
          Reason: m.reason,
          Operator: m.operatorName,
        },
  )
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(rows)
  XLSX.utils.book_append_sheet(
    wb,
    ws,
    locale === 'zh' ? '异动台账' : 'Movements',
  )
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  const b64 = uint8ToBase64(new Uint8Array(out))
  const today = new Date().toISOString().slice(0, 10)
  const res = await api.exportFile({
    scope: 'movements',
    filename: `roster-movements-${today}.xlsx`,
    contentBase64: b64,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerDownloadUrl(res.url, res.filename)
}

export async function exportServerCsv(
  scope: 'employees' | 'movements',
): Promise<void> {
  const res = await api.exportFile({ scope })
  triggerDownloadUrl(res.url, res.filename)
}
