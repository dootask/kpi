import type { ExportDataResponse, UserLite } from '#/lib/types'

async function loadXlsx() {
  return await import('xlsx')
}

function visualWidth(str: string): number {
  let w = 0
  for (const ch of str) {
    const code = ch.charCodeAt(0)
    w += code > 255 ? 2.1 : 1.05
  }
  return Math.ceil(w)
}

function autoCols(
  aoa: Array<Array<string | number>>,
  minW = 10,
  maxW = 48,
): Array<{ wch: number }> {
  const widths: Array<number> = []
  for (const row of aoa) {
    for (let i = 0; i < row.length; i += 1) {
      const cell = row[i]
      const str = cell == null ? '' : String(cell)
      const longestLine = str
        .split(/\r?\n/)
        .reduce((acc, line) => Math.max(acc, visualWidth(line)), 0)
      widths[i] = Math.max(widths[i] ?? minW, Math.min(maxW, longestLine + 3))
    }
  }
  return widths.map((wch) => ({ wch }))
}

/**
 * 动态按需加载 SheetJS，构造三工作表 .xlsx 管理报表（Base64），
 * 提交 POST /api/exports 换取 60 秒一次性安全下载短链。
 */
export async function buildBiInsightsWorkbookBase64(
  data: ExportDataResponse,
  userProfiles: Map<number, UserLite>,
  locale: 'zh' | 'en',
): Promise<string> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()
  const isZh = locale === 'zh'

  const userName = (uid: number) => {
    if (!uid || uid <= 0) return isZh ? '未指派' : 'Unassigned'
    const p = userProfiles.get(uid)
    return p?.nickname ? `${p.nickname} (#${uid})` : `#${uid}`
  }

  const healthLabel = (status: string) => {
    if (status === 'red') return isZh ? '红灯预警' : 'Red (Critical)'
    if (status === 'yellow') return isZh ? '黄灯关注' : 'Yellow (Watch)'
    return isZh ? '绿灯健康' : 'Green (Healthy)'
  }

  // Sheet 1: Project Health Summary
  const s1Rows: Array<Array<string | number>> = [
    isZh
      ? [
          '项目 ID',
          '项目名称',
          '健康状态',
          '健康分',
          '总任务数',
          '已完成',
          '进行中',
          '已逾期',
          '停滞任务',
          '完成率(%)',
          '逾期率(%)',
          '按期交付率(%)',
          '近7天活跃',
          '成员数',
        ]
      : [
          'Project ID',
          'Project Name',
          'Health Status',
          'Health Score',
          'Total Tasks',
          'Completed',
          'In Progress',
          'Overdue',
          'Stale',
          'Completion %',
          'Overdue %',
          'On-Time %',
          '7d Active',
          'Members',
        ],
    ...data.projects.map((p) => [
      p.projectId,
      p.projectName,
      healthLabel(p.healthStatus),
      p.healthScore,
      p.totalTasks,
      p.completedTasks,
      p.inProgressTasks,
      p.overdueTasks,
      p.staleTasks,
      p.completionRate,
      p.overdueRate,
      p.onTimeRate,
      p.recent7dActive,
      p.memberCount,
    ]),
  ]
  const ws1 = XLSX.utils.aoa_to_sheet(s1Rows)
  ws1['!cols'] = autoCols(s1Rows, 10, 42)
  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    isZh ? '项目健康度汇总' : 'Project Health',
  )

  // Sheet 2: Member Workload Distribution
  const s2Rows: Array<Array<string | number>> = [
    isZh
      ? [
          '成员 ID',
          '成员姓名',
          '负荷状态',
          '进行中任务',
          '已逾期任务',
          '高优任务',
          '停滞任务',
          '近7天完成',
          '参与项目数',
          '负荷比',
        ]
      : [
          'User ID',
          'Member',
          'Load Status',
          'In Progress',
          'Overdue',
          'High Priority',
          'Stale',
          'Completed 7d',
          'Projects',
          'Load Ratio',
        ],
    ...data.workload.map((m) => [
      m.userid,
      userName(m.userid),
      m.isOverloaded
        ? isZh
          ? '超负荷'
          : 'Overloaded'
        : isZh
          ? '正常'
          : 'Balanced',
      m.inProgressCount,
      m.overdueCount,
      m.highPriorityCount,
      m.staleCount,
      m.completedLast7dCount,
      m.projectCount,
      `${Math.round(m.loadRatio * 100)}%`,
    ]),
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(s2Rows)
  ws2['!cols'] = autoCols(s2Rows, 10, 36)
  XLSX.utils.book_append_sheet(
    wb,
    ws2,
    isZh ? '成员负荷分布' : 'Member Workload',
  )

  // Sheet 3: Overdue & Stale Risk Tasks
  const s3Rows: Array<Array<string | number>> = [
    isZh
      ? [
          '任务 ID',
          '所属项目',
          '任务标题',
          '风险类型',
          '优先级',
          '负责人',
          '计划截止日',
          '逾期天数',
          '最近更新',
          '停滞天数',
          '当前列表/状态',
        ]
      : [
          'Task ID',
          'Project',
          'Task Title',
          'Risk Type',
          'Priority',
          'Assignee',
          'Due Date',
          'Overdue Days',
          'Last Updated',
          'Stale Days',
          'Column / Flow',
        ],
    ...data.risks.map((r) => [
      r.taskId,
      r.projectName,
      r.name,
      r.riskType === 'both'
        ? isZh
          ? '逾期且停滞'
          : 'Overdue & Stale'
        : r.riskType === 'overdue'
          ? isZh
            ? '已逾期'
            : 'Overdue'
          : isZh
            ? '停滞预警'
            : 'Stale',
      r.pName,
      (r.assigneeIds.length > 0 ? r.assigneeIds : [r.ownerUserid])
        .map(userName)
        .join(', '),
      r.endAt || '-',
      r.overdueDays,
      r.updatedAt || '-',
      r.staleDays,
      r.flowItemName || r.columnName || '-',
    ]),
  ]
  const ws3 = XLSX.utils.aoa_to_sheet(s3Rows)
  ws3['!cols'] = autoCols(s3Rows, 10, 48)
  XLSX.utils.book_append_sheet(
    wb,
    ws3,
    isZh ? '逾期与停滞风险清单' : 'Risk Tasks',
  )

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
