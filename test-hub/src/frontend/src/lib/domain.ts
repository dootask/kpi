import type {
  CasePriority,
  CaseType,
  ExecutionStatus,
  ModuleHealthItem,
  PlanStats,
  QualityVerdict,
  TestPlanItem,
  TestStep,
} from '#/lib/types'

export const DEMO_PROJECT_ID = 90001
export const DEMO_PROJECT_NAME = '企业协作平台 v2.5（演示项目）'

export const CASE_PRIORITIES: Array<CasePriority> = ['P0', 'P1', 'P2', 'P3']

export const CASE_TYPES: Array<CaseType> = [
  'functional',
  'api',
  'performance',
  'security',
  'compatibility',
]

export const EXECUTION_STATUSES: Array<ExecutionStatus> = [
  'untested',
  'passed',
  'failed',
  'blocked',
  'skipped',
]

export const CASE_TYPE_LABEL_ZH: Record<CaseType, string> = {
  functional: '功能测试',
  api: '接口测试',
  performance: '性能测试',
  security: '安全测试',
  compatibility: '兼容性测试',
}

export const EXECUTION_STATUS_LABEL_ZH: Record<ExecutionStatus, string> = {
  untested: '未测',
  passed: '通过',
  failed: '失败',
  blocked: '阻塞',
  skipped: '跳过',
}

export const VERDICT_LABEL_ZH: Record<QualityVerdict, string> = {
  pass: '建议通过',
  risk: '有风险',
  block: '禁止发版',
}

export function todayIsoDate(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() + days)
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function formatCaseCode(seq: number): string {
  return `TC-${String(Math.max(1, seq)).padStart(3, '0')}`
}

export function normalizeSteps(
  rawSteps: Array<{ id?: string; action?: string; expected?: string }>,
): Array<TestStep> {
  return rawSteps
    .map((s) => ({
      id:
        typeof s.id === 'string' && s.id.trim()
          ? s.id.trim()
          : `stp_${Math.random().toString(36).slice(2, 10)}`,
      action: String(s.action ?? '').trim(),
      expected: String(s.expected ?? '').trim(),
    }))
    .filter((s) => s.action.length > 0 || s.expected.length > 0)
}

export function normalizeTags(raw: Array<string> | string | undefined): Array<string> {
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : raw.split(/[,，;；\s]+/)
  const seen = new Set<string>()
  const out: Array<string> = []
  for (const item of list) {
    const clean = String(item).trim().slice(0, 32)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= 12) break
  }
  return out
}

export function computePlanStats(
  items: Array<
    Pick<TestPlanItem, 'priority' | 'status' | 'linkedBugs'>
  >,
): PlanStats {
  let untested = 0
  let passed = 0
  let failed = 0
  let blocked = 0
  let skipped = 0
  let p0FailedCount = 0
  let p0BlockedCount = 0
  const bugMap = new Map<number, boolean>()

  for (const item of items) {
    switch (item.status) {
      case 'passed':
        passed += 1
        break
      case 'failed':
        failed += 1
        if (item.priority === 'P0') p0FailedCount += 1
        break
      case 'blocked':
        blocked += 1
        if (item.priority === 'P0') p0BlockedCount += 1
        break
      case 'skipped':
        skipped += 1
        break
      default:
        untested += 1
        break
    }
    for (const b of item.linkedBugs ?? []) {
      if (b.taskId > 0) {
        const prev = bugMap.get(b.taskId)
        bugMap.set(b.taskId, prev === undefined ? b.completed : prev && b.completed)
      }
    }
  }

  const total = items.length
  const executed = total - untested
  const effectiveDenominator = passed + failed + blocked
  const passRate =
    effectiveDenominator > 0
      ? Math.round((passed / effectiveDenominator) * 1000) / 10
      : total > 0 && skipped === total
        ? 100
        : 0
  const executionRate =
    total > 0 ? Math.round((executed / total) * 1000) / 10 : 0

  let unresolvedBugCount = 0
  for (const completed of bugMap.values()) {
    if (!completed) unresolvedBugCount += 1
  }

  let verdict: QualityVerdict = 'pass'
  let verdictReason = ''

  if (total === 0) {
    verdict = 'risk'
    verdictReason = '测试计划尚未纳入任何用例'
  } else if (p0FailedCount > 0) {
    verdict = 'block'
    verdictReason = `存在 ${p0FailedCount} 条未解决 P0 失败用例，禁止发版`
  } else if (p0BlockedCount > 0) {
    verdict = 'block'
    verdictReason = `存在 ${p0BlockedCount} 条 P0 阻塞用例，禁止发版`
  } else if (failed > 0 || blocked > 0) {
    verdict = 'risk'
    verdictReason = `存在 ${failed} 条失败、${blocked} 条阻塞用例，建议修复后发版`
  } else if (untested > 0) {
    verdict = 'risk'
    verdictReason = `仍有 ${untested} 条用例未测（当前执行率 ${executionRate}%）`
  } else if (passRate < 95) {
    verdict = 'risk'
    verdictReason = `通过率 ${passRate}% 低于 95% 质量基线`
  } else {
    verdict = 'pass'
    verdictReason = `全部用例已验收完成，通过率 ${passRate}%，无阻塞缺陷`
  }

  return {
    total,
    untested,
    passed,
    failed,
    blocked,
    skipped,
    executed,
    passRate,
    executionRate,
    linkedBugCount: bugMap.size,
    unresolvedBugCount,
    p0FailedCount,
    p0BlockedCount,
    verdict,
    verdictReason,
  }
}

export function computeModuleHealth(
  items: Array<Pick<TestPlanItem, 'modulePath' | 'moduleName' | 'status' | 'linkedBugs'>>,
): Array<ModuleHealthItem> {
  const map = new Map<
    string,
    {
      total: number
      passed: number
      failed: number
      blocked: number
      skipped: number
      untested: number
      bugIds: Set<number>
    }
  >()

  for (const item of items) {
    const key = item.modulePath || item.moduleName || '未分组'
    let bucket = map.get(key)
    if (!bucket) {
      bucket = {
        total: 0,
        passed: 0,
        failed: 0,
        blocked: 0,
        skipped: 0,
        untested: 0,
        bugIds: new Set(),
      }
      map.set(key, bucket)
    }
    bucket.total += 1
    bucket[item.status] += 1
    for (const b of item.linkedBugs ?? []) {
      if (b.taskId > 0) bucket.bugIds.add(b.taskId)
    }
  }

  return Array.from(map.entries())
    .map(([modulePath, b]) => {
      const denom = b.passed + b.failed + b.blocked
      const passRate =
        denom > 0 ? Math.round((b.passed / denom) * 1000) / 10 : 0
      return {
        modulePath,
        total: b.total,
        passed: b.passed,
        failed: b.failed,
        blocked: b.blocked,
        skipped: b.skipped,
        untested: b.untested,
        passRate,
        bugCount: b.bugIds.size,
      }
    })
    .sort((a, b) => b.failed + b.blocked - (a.failed + a.blocked) || b.total - a.total)
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 将纯文本安全转换为 DooTask 任务描述所需的 HTML 段落（每行包 `<p>...</p>`，防 XSS） */
export function textToTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n')
  return normalized
    .split('\n')
    .map((line) => {
      if (line.trim() === '') return '<p><br></p>'
      const escaped = escapeHtml(line).replace(/^ +/, (spaces) =>
        '&nbsp;'.repeat(spaces.length),
      )
      return `<p>${escaped}</p>`
    })
    .join('')
}

export function buildBugTaskPrefill(params: {
  planTitle: string
  version: string
  item: Pick<
    TestPlanItem,
    'caseCode' | 'title' | 'priority' | 'modulePath' | 'preconditions' | 'steps' | 'actualResult' | 'status'
  >
}): { name: string; content: string } {
  const { planTitle, version, item } = params
  const statusText = EXECUTION_STATUS_LABEL_ZH[item.status] ?? item.status
  const stepLines =
    item.steps.length > 0
      ? item.steps
          .map(
            (s, i) =>
              `${i + 1}. 操作：${s.action || '-'}\n   预期：${s.expected || '-'}`,
          )
          .join('\n')
      : '（无结构化步骤）'

  const plainText = [
    `【来源测试计划】${planTitle}（${version}）`,
    `【关联用例】${item.caseCode} · ${item.title}`,
    `【所属模块】${item.modulePath || '未分组'} ｜ 【优先级】${item.priority} ｜ 【当前状态】${statusText}`,
    '',
    '【前置条件】',
    item.preconditions || '无',
    '',
    '【复现步骤与预期结果】',
    stepLines,
    '',
    '【实际结果】',
    item.actualResult || '测试执行未通过，请排查日志与接口返回。',
  ].join('\n')

  return {
    name: `[Bug] ${item.title}`,
    content: textToTaskHtml(plainText),
  }
}

export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

/** 计算中英文混排字符显示宽度（用于 SheetJS `!cols` 自动列宽） */
export function displayWidth(val: unknown): number {
  const s = val === null || val === undefined ? '' : String(val)
  let maxLine = 0
  for (const line of s.split(/\r?\n/)) {
    let w = 0
    for (const ch of line) {
      w += ch.charCodeAt(0) > 255 ? 2 : 1
    }
    if (w > maxLine) maxLine = w
  }
  return maxLine
}

export function autoCols(
  aoa: Array<Array<string | number>>,
  minWch = 10,
  maxWch = 56,
): Array<{ wch: number }> {
  const colCount = aoa.reduce((m, r) => Math.max(m, r.length), 0)
  const widths: Array<{ wch: number }> = []
  for (let c = 0; c < colCount; c += 1) {
    let best = minWch
    for (const row of aoa) {
      const w = displayWidth(row[c]) + 3
      if (w > best) best = w
    }
    widths.push({ wch: Math.min(maxWch, best) })
  }
  return widths
}
