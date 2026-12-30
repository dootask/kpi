import { createExportLink } from '#/lib/api'
import {
  downloadDooTaskFile,
  getCachedUserProfile,
  prefetchUserProfiles,
} from '#/lib/dootask'
import { formatYmdUtc } from '#/lib/gantt-utils'
import type { GanttDataPayload } from '#/lib/types'

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

function userLabel(userid: number): string {
  if (!userid) return '-'
  const cached = getCachedUserProfile(userid)
  return cached?.nickname || `#${userid}`
}

/**
 * Lazy-load SheetJS (`xlsx`) and export a 2-sheet workbook:
 * - Sheet 1: Project Schedule & Baseline Variance
 * - Sheet 2: Member Schedule & Conflict Details
 * Uploads to backend `POST /api/exports` to obtain a 60s one-time download link.
 */
export async function exportGanttWorkbook(
  data: GanttDataPayload,
  locale: 'zh' | 'en',
): Promise<void> {
  const allUserIds: Array<number> = []
  for (const t of [...data.tasks, ...data.unscheduledTasks]) {
    for (const uid of t.assigneeIds) allUserIds.push(uid)
  }
  for (const m of data.memberSchedules) allUserIds.push(m.userid)
  await prefetchUserProfiles(allUserIds)

  const XLSX = await import('xlsx')
  const projectMap = new Map(data.projects.map((p) => [p.projectId, p.name]))
  const colMap = new Map(data.columns.map((c) => [c.columnId, c.name]))
  const isZh = locale === 'zh'

  // Sheet 1: Project Schedule & Baseline Variance
  const allTasks = [...data.tasks, ...data.unscheduledTasks]
  const sheet1Rows = allTasks.map((t) => {
    const assignees =
      t.assigneeIds.length > 0
        ? t.assigneeIds.map(userLabel).join(', ')
        : '-'
    const status = t.completed
      ? isZh
        ? '已完成'
        : 'Completed'
      : t.overdue
        ? isZh
          ? '已逾期'
          : 'Overdue'
        : t.scheduled
          ? isZh
            ? '进行中'
            : 'In Progress'
          : isZh
            ? '未排期'
            : 'Unscheduled'
    const variance =
      t.baseline !== null
        ? t.baseline.endDeltaDays > 0
          ? `+${t.baseline.endDeltaDays}`
          : String(t.baseline.endDeltaDays)
        : '-'

    return isZh
      ? {
          项目名称: projectMap.get(t.projectId) || `#${t.projectId}`,
          列表: t.columnName || colMap.get(t.columnId) || '-',
          任务ID: t.taskId,
          任务名称: t.name,
          负责人: assignees,
          开始日期: t.startDate || '-',
          结束日期: t.endDate || '-',
          '工期(天)': t.durationDays || 0,
          状态: status,
          关键路径: t.isCritical ? '是' : '否',
          基线结束日期: t.baseline?.baselineEndDate || '-',
          '基线偏差(天)': variance,
        }
      : {
          Project: projectMap.get(t.projectId) || `#${t.projectId}`,
          Column: t.columnName || colMap.get(t.columnId) || '-',
          'Task ID': t.taskId,
          'Task Name': t.name,
          Assignees: assignees,
          'Start Date': t.startDate || '-',
          'End Date': t.endDate || '-',
          'Duration (d)': t.durationDays || 0,
          Status: status,
          'Critical Path': t.isCritical ? 'Yes' : 'No',
          'Baseline End': t.baseline?.baselineEndDate || '-',
          'Variance (d)': variance,
        }
  })

  // Sheet 2: Member Schedule & Conflict Details
  const sheet2Rows = data.memberSchedules.map((m) => {
    const conflictDetail =
      m.conflicts.length > 0
        ? m.conflicts
            .map(
              (c) =>
                `${c.startDate}~${c.endDate} (${c.parallelCount}${isZh ? '项并行' : ' parallel'})`,
            )
            .join('; ')
        : isZh
          ? '无冲突'
          : 'No conflict'

    return isZh
      ? {
          成员: userLabel(m.userid),
          成员ID: m.userid,
          排期任务数: m.totalTasks,
          进行中任务: m.activeTasks,
          逾期任务: m.overdueTasks,
          最高并行数: m.maxParallel,
          冲突天数: m.conflictDays,
          '排期饱和度(%)': m.saturationPct,
          冲突区间明细: conflictDetail,
        }
      : {
          Member: userLabel(m.userid),
          'User ID': m.userid,
          'Total Tasks': m.totalTasks,
          Active: m.activeTasks,
          Overdue: m.overdueTasks,
          'Max Parallel': m.maxParallel,
          'Conflict Days': m.conflictDays,
          'Saturation (%)': m.saturationPct,
          'Conflict Windows': conflictDetail,
        }
  })

  const wb = XLSX.utils.book_new()
  const ws1 = XLSX.utils.json_to_sheet(
    sheet1Rows.length > 0
      ? sheet1Rows
      : [isZh ? { 提示: '暂无任务数据' } : { Note: 'No tasks available' }],
  )
  const ws2 = XLSX.utils.json_to_sheet(
    sheet2Rows.length > 0
      ? sheet2Rows
      : [isZh ? { 提示: '暂无成员排期数据' } : { Note: 'No member schedules' }],
  )
  ws1['!cols'] = [
    { wch: 22 },
    { wch: 16 },
    { wch: 10 },
    { wch: 30 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
  ]
  ws2['!cols'] = [
    { wch: 18 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 42 },
  ]

  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    isZh ? '项目排期与基线偏差' : 'Project Schedule',
  )
  XLSX.utils.book_append_sheet(
    wb,
    ws2,
    isZh ? '成员档期与冲突明细' : 'Member Conflicts',
  )

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  const bytes = new Uint8Array(buf)
  const filename = `gantt-schedule-${formatYmdUtc(Date.now())}.xlsx`

  try {
    const res = await createExportLink({
      filename,
      contentBase64: uint8ToBase64(bytes),
    })
    await downloadDooTaskFile(res.downloadUrl, filename)
  } catch {
    // Graceful client-side blob fallback if unauthenticated/offline
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5_000)
  }
}
