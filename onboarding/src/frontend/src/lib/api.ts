import { clearAppTokenCache, getAppTokenSafe } from '@/lib/dootask'
import type {
  DashboardSummary,
  DepartmentCompletionStat,
  DepartmentLite,
  DooTaskProjectLite,
  EmployeeProcess,
  MeResponse,
  OwnerRole,
  ProbationDecision,
  ProcessAttachment,
  ProcessDetail,
  ProcessItem,
  ProcessStage,
  ProcessStatus,
  ProcessTemplate,
  ProcessType,
  TemplateItem,
} from '@/lib/types'

const BASE = '/apps/onboarding'

export class ApiError extends Error {
  status: number
  code: string
  data: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    data: Record<string, unknown> = {},
  ) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    formData?: FormData
  } = {},
): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = {}
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    let body: BodyInit | undefined
    if (options.formData) {
      body = options.formData
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }

    return fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
    })
  }

  let res = await send()
  if (res.status === 401) {
    clearAppTokenCache()
    res = await send()
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      String(data.error || data.message || `请求失败 (HTTP ${res.status})`),
      res.status,
      String(data.code || 'API_ERROR'),
      data,
    )
  }
  return data as T
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/me')
}

export function fetchDashboard(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>('/api/dashboard')
}

export function fetchMyOnboarding(): Promise<{
  found: boolean
  detail: ProcessDetail | null
}> {
  return apiFetch('/api/my-onboarding')
}

export function fetchDepartments(): Promise<{ items: Array<DepartmentLite> }> {
  return apiFetch('/api/dootask/departments')
}

export function fetchProjects(): Promise<{ items: Array<DooTaskProjectLite> }> {
  return apiFetch('/api/dootask/projects')
}

export function fetchUserPendingTasks(
  userid: number,
): Promise<{ userid: number; pendingTasks: number }> {
  return apiFetch(`/api/dootask/users/${userid}/pending-tasks`)
}

export function fetchTemplates(
  type?: ProcessType | 'all',
): Promise<{ items: Array<ProcessTemplate>; total: number }> {
  const qs = type && type !== 'all' ? `?type=${encodeURIComponent(type)}` : ''
  return apiFetch(`/api/templates${qs}`)
}

export function createTemplateApi(payload: {
  name: string
  processType: ProcessType
  departmentName: string
  description: string
  isDefault: boolean
  items: Array<Omit<TemplateItem, 'id' | 'templateId'>>
}): Promise<{ template: ProcessTemplate }> {
  return apiFetch('/api/templates', { method: 'POST', body: payload })
}

export function updateTemplateApi(
  id: string,
  payload: {
    name?: string
    departmentName?: string
    description?: string
    isDefault?: boolean
    items?: Array<Partial<TemplateItem>>
  },
): Promise<{ template: ProcessTemplate }> {
  return apiFetch(`/api/templates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteTemplateApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/templates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchProcesses(params?: {
  type?: ProcessType | 'all'
  status?: ProcessStatus | 'all'
  department?: string
  keyword?: string
  probationSoon?: boolean
  mine?: boolean
}): Promise<{ items: Array<EmployeeProcess>; total: number }> {
  const qs = new URLSearchParams()
  if (params?.type && params.type !== 'all') qs.set('type', params.type)
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.department && params.department !== 'all') {
    qs.set('department', params.department)
  }
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  if (params?.probationSoon) qs.set('probationSoon', 'true')
  if (params?.mine) qs.set('mine', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/api/processes${suffix}`)
}

export function fetchProcessDetail(id: string): Promise<ProcessDetail> {
  return apiFetch(`/api/processes/${encodeURIComponent(id)}`)
}

export function createProcessApi(payload: {
  processType: ProcessType
  employeeUserId?: number
  employeeName: string
  employeeAvatar?: string
  jobTitle?: string
  departmentName?: string
  templateId?: string
  startDate: string
  probationEndDate?: string
  managerId?: number
  managerName?: string
  managerAvatar?: string
  mentorId?: number
  mentorName?: string
  mentorAvatar?: string
  hrId?: number
  hrName?: string
  hrAvatar?: string
  itId?: number
  itName?: string
  itAvatar?: string
  notifyGroupId?: number
  notifyGroupName?: string
  leaveReason?: string
  dootaskPendingTasks?: number
  dootaskProjectId?: number
  notes?: string
}): Promise<ProcessDetail> {
  return apiFetch('/api/processes', { method: 'POST', body: payload })
}

export function updateProcessApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<ProcessDetail> {
  return apiFetch(`/api/processes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteProcessApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/processes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function completeProcessApi(
  id: string,
  note?: string,
): Promise<ProcessDetail> {
  return apiFetch(`/api/processes/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    body: { note: note ?? '' },
  })
}

export function remindProcessApi(
  id: string,
  payload?: { itemId?: string; message?: string },
): Promise<{ ok: boolean; notifiedUsers: number; pendingItems: number }> {
  return apiFetch(`/api/processes/${encodeURIComponent(id)}/remind`, {
    method: 'POST',
    body: payload ?? {},
  })
}

export function addProcessItemApi(
  processId: string,
  payload: {
    stage: ProcessStage
    title: string
    description?: string
    ownerRole: OwnerRole
    mandatory?: boolean
    dueDate: string
    resourceUrl?: string
    resourceLabel?: string
  },
): Promise<{ item: ProcessItem }> {
  return apiFetch(`/api/processes/${encodeURIComponent(processId)}/items`, {
    method: 'POST',
    body: payload,
  })
}

export function updateProcessItemApi(
  itemId: string,
  payload: {
    status?: 'pending' | 'completed'
    signoffNote?: string
    dueDate?: string
    mandatory?: boolean
    assigneeId?: number
    assigneeName?: string
    assigneeAvatar?: string
  },
): Promise<{ item: ProcessItem; process: EmployeeProcess | null }> {
  return apiFetch(`/api/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteProcessItemApi(itemId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  })
}

export function dispatchItemTaskApi(
  itemId: string,
  projectId: number,
): Promise<{ task: { id: number; name: string; project_id: number }; item: ProcessItem }> {
  return apiFetch(`/api/items/${encodeURIComponent(itemId)}/dispatch-task`, {
    method: 'POST',
    body: { projectId },
  })
}

export function saveProbationReviewApi(
  processId: string,
  payload: {
    selfSummary?: string
    selfAchievements?: string
    mentorComment?: string
    managerScorePerformance?: number
    managerScoreCollaboration?: number
    managerScoreCulture?: number
    managerComment?: string
    decision?: ProbationDecision
    extendedToDate?: string
  },
): Promise<ProcessDetail> {
  return apiFetch(`/api/processes/${encodeURIComponent(processId)}/probation`, {
    method: 'PUT',
    body: payload,
  })
}

export function uploadAttachmentApi(
  processId: string,
  file: File,
  itemId?: string,
): Promise<{ attachment: ProcessAttachment }> {
  const fd = new FormData()
  fd.append('file', file)
  if (itemId) fd.append('itemId', itemId)
  return apiFetch(
    `/api/processes/${encodeURIComponent(processId)}/attachments`,
    {
      method: 'POST',
      formData: fd,
    },
  )
}

export function signAttachmentApi(
  attachmentId: string,
  inline = false,
): Promise<{ url: string; filename: string; mime: string }> {
  return apiFetch(`/api/attachments/${encodeURIComponent(attachmentId)}/sign`, {
    method: 'POST',
    body: { inline },
  })
}

export function deleteAttachmentApi(
  attachmentId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
  })
}

export function createExportShortLinkApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ url: string; filename: string }> {
  return apiFetch('/api/exports', { method: 'POST', body: payload })
}

export function triggerAlertScanApi(): Promise<{
  scannedProcesses: number
  probationAlerts: number
  overdueAlerts: number
}> {
  return apiFetch('/api/alerts/scan', { method: 'POST' })
}

/**
 * 动态懒加载 SheetJS (`xlsx`) 构造双工作表 Excel：
 * - 工作表 1：入离职与转正总台账
 * - 工作表 2：各部门清单按期完成率明细
 * 经 `POST /api/exports` 换取 60 秒一次性短链下载
 */
export async function buildDualSheetExcelBase64(
  processes: Array<EmployeeProcess>,
  deptStats: Array<DepartmentCompletionStat>,
  locale: 'zh' | 'en',
): Promise<{ filename: string; contentBase64: string }> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  const isZh = locale === 'zh'
  const decisionZh: Record<string, string> = {
    pending: '待评估',
    regular: '按期转正',
    early: '提前转正',
    extended: '延长试用期',
    terminated: '不予录用',
  }
  const statusZh: Record<string, string> = {
    in_progress: '进行中',
    probation_review: '待转正评估',
    completed: '已办结归档',
    cancelled: '已取消',
  }

  const sheet1Rows = processes.map((p) =>
    isZh
      ? {
          流程ID: p.id,
          类型: p.processType === 'offboarding' ? '离职交接' : '新员工入职',
          状态: statusZh[p.status] || p.status,
          员工姓名: p.employeeName,
          岗位: p.jobTitle,
          部门: p.departmentName,
          选用模板: p.templateName,
          '入/离职日期': p.startDate,
          试用期截止: p.probationEndDate || '-',
          直属主管: p.managerName || '-',
          导师: p.mentorName || '-',
          HR负责人: p.hrName || '-',
          IT负责人: p.itName || '-',
          已完成项数: p.metrics.completedItems,
          总清单项数: p.metrics.totalItems,
          '完成进度(%)': p.metrics.progressPct,
          强制签收完成: `${p.metrics.mandatoryCompleted}/${p.metrics.mandatoryTotal}`,
          逾期项数: p.metrics.overdueItems,
          转正结论:
            p.processType === 'onboarding'
              ? decisionZh[p.probationDecision] || p.probationDecision
              : '-',
        }
      : {
          'Process ID': p.id,
          Type: p.processType,
          Status: p.status,
          Employee: p.employeeName,
          'Job Title': p.jobTitle,
          Department: p.departmentName,
          Template: p.templateName,
          'Start / Leave Date': p.startDate,
          'Probation End': p.probationEndDate || '-',
          Manager: p.managerName || '-',
          Mentor: p.mentorName || '-',
          HR: p.hrName || '-',
          IT: p.itName || '-',
          Completed: p.metrics.completedItems,
          Total: p.metrics.totalItems,
          'Progress (%)': p.metrics.progressPct,
          'Mandatory Sign-off': `${p.metrics.mandatoryCompleted}/${p.metrics.mandatoryTotal}`,
          Overdue: p.metrics.overdueItems,
          'Probation Decision':
            p.processType === 'onboarding' ? p.probationDecision : '-',
        },
  )

  const sheet2Rows = deptStats.map((d) =>
    isZh
      ? {
          部门: d.departmentName,
          流程档案数: d.processCount,
          总清单项数: d.totalItems,
          已完成项数: d.completedItems,
          按期完成项数: d.onTimeItems,
          当前逾期项数: d.overdueItems,
          '按期完成率(%)': `${d.onTimeRatePct}%`,
        }
      : {
          Department: d.departmentName,
          Processes: d.processCount,
          'Total Items': d.totalItems,
          'Completed Items': d.completedItems,
          'On-Time Items': d.onTimeItems,
          'Overdue Items': d.overdueItems,
          'On-Time Rate': `${d.onTimeRatePct}%`,
        },
  )

  const ws1 = XLSX.utils.json_to_sheet(
    sheet1Rows.length > 0 ? sheet1Rows : [{ [isZh ? '说明' : 'Note']: '-' }],
  )
  const ws2 = XLSX.utils.json_to_sheet(
    sheet2Rows.length > 0 ? sheet2Rows : [{ [isZh ? '说明' : 'Note']: '-' }],
  )

  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    isZh ? '入离职与转正总台账' : 'Master Ledger',
  )
  XLSX.utils.book_append_sheet(
    wb,
    ws2,
    isZh ? '各部门按期完成率明细' : 'Dept On-Time Rates',
  )

  const b64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }) as string
  const today = new Date().toISOString().slice(0, 10)
  return {
    filename: `onboarding-ledger-${today}.xlsx`,
    contentBase64: b64,
  }
}
