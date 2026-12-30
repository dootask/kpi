import {
  EMPLOYMENT_TYPE_LABELS_ZH,
  JOB_STATUS_LABELS_ZH,
  RECOMMENDATION_LABELS_ZH,
  SOURCE_LABELS_ZH,
  STAGE_LABELS_ZH,
  autoCols,
} from '@/lib/domain'
import type { AnalyticsResponse, Candidate, Job } from '@/lib/types'

/**
 * 使用 SheetJS（xlsx）在前端构造双工作表真 Excel（.xlsx）并返回 Base64：
 * - 工作表 1：「候选人台账」
 * - 工作表 2：「各职位招聘漏斗汇总」
 * 自动按中英文字符宽度计算 !cols 列宽。
 * 按需动态加载 xlsx，避免进入首屏 bundle。
 */
export async function buildRecruitingXlsxBase64(params: {
  candidates: Array<Candidate>
  analytics: AnalyticsResponse
  jobs: Array<Job>
}): Promise<string> {
  const XLSX = await import('xlsx')
  const { candidates, analytics, jobs } = params
  const jobMap = new Map(jobs.map((j) => [j.id, j]))

  const candidateAoa: Array<Array<string | number>> = [
    [
      '投递编号',
      '候选人姓名',
      '应聘职位',
      '所属部门',
      '当前阶段',
      '渠道来源',
      '手机号',
      '邮箱',
      '期望薪资',
      '简历附件',
      '招聘负责人',
      '面试次数',
      '面评均分',
      '最新面评结论',
      '投递时间',
      '备注',
    ],
  ]

  for (const c of candidates) {
    candidateAoa.push([
      c.applicationCode,
      c.name,
      c.jobTitle,
      c.jobDepartmentName || '-',
      STAGE_LABELS_ZH[c.stage],
      SOURCE_LABELS_ZH[c.source],
      c.phone || '-',
      c.email || '-',
      c.expectedSalary || '-',
      c.resumeFileName || '未上传',
      c.ownerName || '-',
      c.interviewCount,
      c.avgScore !== null ? c.avgScore : '-',
      c.latestRecommendation
        ? RECOMMENDATION_LABELS_ZH[c.latestRecommendation]
        : '-',
      c.createdAt.slice(0, 16).replace('T', ' '),
      c.notes || '',
    ])
  }

  const funnelAoa: Array<Array<string | number>> = [
    [
      '职位名称',
      '所属部门',
      '工作地点',
      '雇佣类型',
      '薪资范围',
      '职位状态',
      '招聘人数(HC)',
      '总候选人',
      '新投递',
      '初筛通过',
      '一面',
      '复试',
      'Offer',
      '已入职',
      '已淘汰',
      'HC 达成率',
      'Offer 转化率',
    ],
  ]

  for (const row of analytics.jobProgress) {
    const job = jobMap.get(row.jobId)
    funnelAoa.push([
      row.title,
      row.departmentName || '-',
      row.location || '-',
      job ? EMPLOYMENT_TYPE_LABELS_ZH[job.employmentType] : '全职',
      row.salaryRange || '-',
      JOB_STATUS_LABELS_ZH[row.status],
      row.headcount,
      row.totalCandidates,
      row.newCount,
      row.screeningCount,
      row.interview1Count,
      row.interview2Count,
      row.offerCount,
      row.hiredCount,
      row.rejectedCount,
      `${row.hcCompletionRate}%`,
      `${row.offerConversionRate}%`,
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsCandidates = XLSX.utils.aoa_to_sheet(candidateAoa)
  wsCandidates['!cols'] = autoCols(candidateAoa)
  XLSX.utils.book_append_sheet(wb, wsCandidates, '候选人台账')

  const wsFunnel = XLSX.utils.aoa_to_sheet(funnelAoa)
  wsFunnel['!cols'] = autoCols(funnelAoa)
  XLSX.utils.book_append_sheet(wb, wsFunnel, '各职位招聘漏斗汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
