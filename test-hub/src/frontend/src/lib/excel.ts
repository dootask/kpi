import {
  CASE_TYPE_LABEL_ZH,
  EXECUTION_STATUS_LABEL_ZH,
  VERDICT_LABEL_ZH,
  autoCols,
  normalizeSteps,
  normalizeTags,
} from '#/lib/domain'
import type {
  CasePriority,
  CaseType,
  ImportPreviewResult,
  ParsedImportRow,
  TestCase,
  TestPlan,
  TestPlanItem,
} from '#/lib/types'

async function loadXlsx() {
  return await import('xlsx')
}

const ALLOWED_EXTENSIONS = new Set(['xlsx', 'csv'])
const FORBIDDEN_MIME_FRAGMENTS = [
  'html',
  'javascript',
  'svg',
  'php',
  'x-sh',
  'x-msdownload',
  'x-executable',
]

function containsDangerousMarkup(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('<script') ||
    lower.includes('</script') ||
    lower.includes('<svg') ||
    lower.includes('<iframe') ||
    lower.includes('javascript:') ||
    lower.includes('onerror=') ||
    lower.includes('onload=')
  )
}

function formatStepsToText(steps: Array<{ action: string; expected: string }>): {
  actionsText: string
  expectedText: string
} {
  if (!steps.length) return { actionsText: '', expectedText: '' }
  return {
    actionsText: steps.map((s, i) => `${i + 1}. ${s.action}`).join('\n'),
    expectedText: steps.map((s, i) => `${i + 1}. ${s.expected}`).join('\n'),
  }
}

function parseLinesToSteps(
  actionsRaw: string,
  expectedRaw: string,
): Array<{ action: string; expected: string }> {
  const stripNum = (s: string) => s.replace(/^\s*\d+[\.\)、\s]+/, '').trim()
  const actions = actionsRaw
    .split(/\r?\n/)
    .map(stripNum)
    .filter(Boolean)
  const expecteds = expectedRaw
    .split(/\r?\n/)
    .map(stripNum)
    .filter(Boolean)

  const count = Math.max(actions.length, expecteds.length)
  if (count === 0) return []
  const out: Array<{ action: string; expected: string }> = []
  for (let i = 0; i < count; i += 1) {
    out.push({
      action: actions[i] ?? '',
      expected: expecteds[i] ?? '',
    })
  }
  return out
}

function normalizePriority(raw: string): CasePriority {
  const v = raw.trim().toUpperCase()
  if (v === 'P0' || v === '高' || v === 'URGENT' || v === 'CRITICAL') return 'P0'
  if (v === 'P1' || v === '中高' || v === 'HIGH') return 'P1'
  if (v === 'P2' || v === '中' || v === 'MEDIUM') return 'P2'
  if (v === 'P3' || v === '低' || v === 'LOW') return 'P3'
  return 'P1'
}

function normalizeCaseType(raw: string): CaseType {
  const v = raw.trim().toLowerCase()
  if (v.includes('接口') || v === 'api') return 'api'
  if (v.includes('性能') || v.includes('perf')) return 'performance'
  if (v.includes('安全') || v.includes('sec')) return 'security'
  if (v.includes('兼容') || v.includes('compat')) return 'compatibility'
  return 'functional'
}

/** 前端 SheetJS 生成标准双工作表 .xlsx 测试用例导入模板（动态按需加载 xlsx，返回 Base64，提交 POST /api/exports 换取 60s 一次性短链） */
export async function buildCaseTemplateXlsxBase64(): Promise<string> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()

  const templateAoa: Array<Array<string | number>> = [
    [
      '所属模块',
      '用例标题',
      '优先级',
      '用例类型',
      '前置条件',
      '操作步骤',
      '预期结果',
      '标签',
    ],
    [
      '用户认证 / 登录',
      '手机号验证码正常登录',
      'P0',
      '功能测试',
      '手机号已注册且短信通道正常',
      '1. 输入手机号并点击获取验证码\n2. 输入收到的 6 位验证码并点击登录',
      '1. 60 秒内收到短信验证码\n2. 登录成功并进入工作台首页',
      '冒烟,登录',
    ],
    [
      '订单支付',
      '超时未支付订单自动关闭并释放库存',
      'P1',
      '接口测试',
      '商品 SKU 库存为 10，下单锁库存 1 件',
      '1. 创建订单但不发起支付\n2. 等待 15 分钟超时任务触发',
      '1. 订单状态变更为「已关闭」\n2. 商品可用库存恢复为 10',
      '订单,库存',
    ],
  ]

  const guideAoa: Array<Array<string | number>> = [
    ['字段名称', '是否必填', '填报说明'],
    ['所属模块', '选填', '支持用「 / 」表示多级模块路径，如「用户认证 / 登录」；留空则导入到所选目标模块'],
    ['用例标题', '必填', '简明描述验证场景，不超过 200 字'],
    ['优先级', '选填', '支持 P0 / P1 / P2 / P3（默认 P1）'],
    ['用例类型', '选填', '功能测试 / 接口测试 / 性能测试 / 安全测试 / 兼容性测试（默认功能测试）'],
    ['前置条件', '选填', '执行用例前需具备的账号、数据或环境条件'],
    ['操作步骤', '选填', '多条步骤按换行分隔（如 1. ...\\n2. ...），系统自动拆分为结构化步骤'],
    ['预期结果', '选填', '与操作步骤逐行对应，按换行分隔'],
    ['标签', '选填', '多个标签用英文或中文逗号分隔，如：冒烟,回归'],
  ]

  const wsTemplate = XLSX.utils.aoa_to_sheet(templateAoa)
  wsTemplate['!cols'] = autoCols(templateAoa, 12, 50)
  XLSX.utils.book_append_sheet(wb, wsTemplate, '测试用例模板')

  const wsGuide = XLSX.utils.aoa_to_sheet(guideAoa)
  wsGuide['!cols'] = autoCols(guideAoa, 14, 62)
  XLSX.utils.book_append_sheet(wb, wsGuide, '填写说明')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/** 前端 SheetJS 导出项目测试用例库为双工作表真 .xlsx（动态按需加载 xlsx，返回 Base64） */
export async function buildCasesExportXlsxBase64(
  cases: Array<TestCase>,
  projectName: string,
): Promise<string> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()

  const aoa: Array<Array<string | number>> = [
    [
      '用例编号',
      '所属模块',
      '用例标题',
      '优先级',
      '用例类型',
      '前置条件',
      '操作步骤',
      '预期结果',
      '负责人',
      '标签',
      '更新时间',
    ],
  ]

  for (const c of cases) {
    const { actionsText, expectedText } = formatStepsToText(c.steps)
    aoa.push([
      c.caseCode,
      c.modulePath || c.moduleName || '未分组',
      c.title,
      c.priority,
      CASE_TYPE_LABEL_ZH[c.caseType] ?? c.caseType,
      c.preconditions,
      actionsText,
      expectedText,
      c.ownerName,
      c.tags.join(', '),
      c.updatedAt.slice(0, 19).replace('T', ' '),
    ])
  }

  const wsCases = XLSX.utils.aoa_to_sheet(aoa)
  wsCases['!cols'] = autoCols(aoa, 10, 52)
  XLSX.utils.book_append_sheet(wb, wsCases, '测试用例库')

  const summaryAoa: Array<Array<string | number>> = [
    ['项目名称', projectName || '未命名项目'],
    ['导出时间', new Date().toISOString().slice(0, 19).replace('T', ' ')],
    ['用例总数', cases.length],
    ['P0 数量', cases.filter((c) => c.priority === 'P0').length],
    ['P1 数量', cases.filter((c) => c.priority === 'P1').length],
    ['P2 数量', cases.filter((c) => c.priority === 'P2').length],
    ['P3 数量', cases.filter((c) => c.priority === 'P3').length],
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = autoCols(summaryAoa, 14, 48)
  XLSX.utils.book_append_sheet(wb, wsSummary, '用例库统计')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/** 前端 SheetJS 导出双工作表发版质检 .xlsx 报告（动态按需加载 xlsx，测试计划总览 + 用例执行明细与关联 Bug，返回 Base64） */
export async function buildQualityReportXlsxBase64(
  plan: TestPlan,
  items: Array<TestPlanItem>,
): Promise<string> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()
  const s = plan.stats

  const overviewAoa: Array<Array<string | number>> = [
    ['指标项', '数值 / 详情'],
    ['测试计划名称', plan.title],
    ['关联项目', plan.projectName || `项目 #${plan.projectId}`],
    ['发版版本号', plan.version],
    ['计划负责人', plan.ownerName || '-'],
    ['截止日期', plan.dueDate || '-'],
    ['发版质检结论', VERDICT_LABEL_ZH[s.verdict] ?? s.verdict],
    ['结论依据', s.verdictReason],
    ['总用例数', s.total],
    ['已执行数', `${s.executed}（${s.executionRate}%）`],
    ['通过（Passed）', s.passed],
    ['失败（Failed）', s.failed],
    ['阻塞（Blocked）', s.blocked],
    ['跳过（Skipped）', s.skipped],
    ['未测（Untested）', s.untested],
    ['通过率', `${s.passRate}%`],
    ['未解决 P0 失败/阻塞', `${s.p0FailedCount} 失败 / ${s.p0BlockedCount} 阻塞`],
    ['关联缺陷总数', s.linkedBugCount],
    ['未关闭缺陷数', s.unresolvedBugCount],
    ['报告导出时间', new Date().toISOString().slice(0, 19).replace('T', ' ')],
  ]

  const detailAoa: Array<Array<string | number>> = [
    [
      '用例编号',
      '所属模块',
      '用例标题',
      '优先级',
      '用例类型',
      '执行状态',
      '实际结果与备注',
      '关联 Bug 任务',
      '执行人',
      '执行时间',
    ],
  ]

  for (const item of items) {
    const bugsText =
      item.linkedBugs.length > 0
        ? item.linkedBugs
            .map(
              (b) =>
                `#${b.taskId} ${b.title} [${b.completed ? '已完成' : '处理中'}]`,
            )
            .join('\n')
        : ''
    detailAoa.push([
      item.caseCode,
      item.modulePath || item.moduleName || '未分组',
      item.title,
      item.priority,
      CASE_TYPE_LABEL_ZH[item.caseType] ?? item.caseType,
      EXECUTION_STATUS_LABEL_ZH[item.status] ?? item.status,
      item.actualResult,
      bugsText,
      item.executedByName || '-',
      item.executedAt ? item.executedAt.slice(0, 19).replace('T', ' ') : '-',
    ])
  }

  const wsOverview = XLSX.utils.aoa_to_sheet(overviewAoa)
  wsOverview['!cols'] = autoCols(overviewAoa, 18, 56)
  XLSX.utils.book_append_sheet(wb, wsOverview, '测试计划总览')

  const wsDetails = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetails['!cols'] = autoCols(detailAoa, 12, 52)
  XLSX.utils.book_append_sheet(wb, wsDetails, '用例执行明细与关联 Bug')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/** 前端严格安全校验 + SheetJS 解析 .xlsx/.csv 用例文件（拦截伪装 .svg/.html/非 ZIP） */
export async function validateAndParseImportFile(
  file: File,
): Promise<ImportPreviewResult> {
  const safeName = (file.name || '').trim().slice(0, 180)
  if (!safeName) {
    throw new Error('文件名不能为空')
  }

  const dotIdx = safeName.lastIndexOf('.')
  const ext =
    dotIdx > 0 && dotIdx < safeName.length - 1
      ? safeName.slice(dotIdx + 1).toLowerCase()
      : ''

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `仅支持上传 .xlsx 或 .csv 用例文件，已拦截不安全的文件类型（.${ext || '未知'}）`,
    )
  }

  const lowerMime = (file.type || '').toLowerCase()
  for (const bad of FORBIDDEN_MIME_FRAGMENTS) {
    if (lowerMime.includes(bad)) {
      throw new Error('文件 MIME 类型存在安全风险，已拒绝解析')
    }
  }

  const maxBytes = 15 * 1024 * 1024
  if (file.size <= 0) {
    throw new Error('上传的文件为空')
  }
  if (file.size > maxBytes) {
    throw new Error('上传文件不能超过 15MB')
  }

  const arrayBuffer = await file.arrayBuffer()
  const bytes = new Uint8Array(arrayBuffer)

  if (ext === 'xlsx') {
    const isZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05) &&
      (bytes[3] === 0x04 || bytes[3] === 0x06)
    if (!isZip) {
      throw new Error('文件并非有效的 .xlsx 格式（文件头 ZIP 魔数校验失败）')
    }
  } else {
    // .csv check for NUL bytes or disguised HTML/SVG/script
    const headLen = Math.min(bytes.length, 1024)
    for (let i = 0; i < headLen; i += 1) {
      if (bytes[i] === 0) {
        throw new Error('CSV 文件包含非法二进制内容，已拦截')
      }
    }
    const headText = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, headLen))
      .toLowerCase()
    if (
      headText.includes('<script') ||
      headText.includes('<!doctype html') ||
      headText.includes('<html') ||
      headText.includes('<svg')
    ) {
      throw new Error('CSV 文件包含非法 HTML/SVG/脚本内容，已拦截')
    }
  }

  const XLSX = await loadXlsx()
  const wb = XLSX.read(bytes, { type: 'array' })
  const firstSheetName = wb.SheetNames[0]
  if (!firstSheetName) {
    throw new Error('文件中未找到任何工作表')
  }
  const sheet = wb.Sheets[firstSheetName]
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  })

  if (rawRows.length === 0) {
    throw new Error('工作表内容为空，请使用标准模板填写测试用例后重试')
  }

  const sliced = rawRows.slice(0, 500)
  const pick = (row: Record<string, unknown>, keys: Array<string>): string => {
    for (const key of keys) {
      for (const [k, v] of Object.entries(row)) {
        if (k.trim().toLowerCase() === key.toLowerCase()) {
          return String(v ?? '').trim()
        }
      }
    }
    return ''
  }

  const parsedRows: Array<ParsedImportRow> = sliced.map((row, idx) => {
    const rowNumber = idx + 2
    const modulePath = pick(row, ['所属模块', '模块', 'module', 'modulePath'])
    const title = pick(row, ['用例标题', '标题', 'title', '名称'])
    const priorityRaw = pick(row, ['优先级', 'priority', '等级'])
    const typeRaw = pick(row, ['用例类型', '类型', 'type', 'caseType'])
    const preconditions = pick(row, ['前置条件', 'preconditions', '前提'])
    const actionsRaw = pick(row, ['操作步骤', '步骤', 'steps', 'actions'])
    const expectedRaw = pick(row, ['预期结果', '预期', 'expected'])
    const tagsRaw = pick(row, ['标签', 'tags'])

    const errors: Array<string> = []
    if (!title) {
      errors.push('缺少必填字段「用例标题」')
    } else if (title.length > 200) {
      errors.push('用例标题不能超过 200 字符')
    }
    if (
      containsDangerousMarkup(title) ||
      containsDangerousMarkup(modulePath) ||
      containsDangerousMarkup(preconditions) ||
      containsDangerousMarkup(actionsRaw) ||
      containsDangerousMarkup(expectedRaw)
    ) {
      errors.push('包含不安全的脚本/HTML 标记')
    }

    const steps = normalizeSteps(parseLinesToSteps(actionsRaw, expectedRaw))
    return {
      rowNumber,
      modulePath,
      title,
      priority: normalizePriority(priorityRaw),
      caseType: normalizeCaseType(typeRaw),
      preconditions,
      steps,
      tags: normalizeTags(tagsRaw),
      valid: errors.length === 0,
      errors,
    }
  })

  const validRows = parsedRows.filter((r) => r.valid).length
  return {
    filename: safeName,
    totalRows: parsedRows.length,
    validRows,
    invalidRows: parsedRows.length - validRows,
    rows: parsedRows,
  }
}
