import type {
  AnalyticsData,
  DifficultyLevel,
  PartialCreditRule,
  QuestionItem,
  QuestionOption,
  QuestionType,
} from '@/lib/types'

function displayWidth(val: unknown): number {
  const str = val == null ? '' : String(val)
  let w = 0
  for (const ch of str) {
    w += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  return w
}

function autoCols(aoa: Array<Array<unknown>>): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[colIdx])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(52, Math.max(10, maxW + 3)) }
  })
}

const QTYPE_ZH: Record<QuestionType, string> = {
  single: '单选',
  multiple: '多选',
  judge: '判断',
  blank: '填空',
  essay: '简答',
}

const DIFF_ZH: Record<DifficultyLevel, string> = {
  easy: '易',
  medium: '中',
  hard: '难',
}

/**
 * 动态加载 SheetJS 生成标准题库导入模板（.xlsx Base64）
 */
export async function buildQuestionTemplateXlsxBase64(): Promise<string> {
  const XLSX = await import('xlsx')
  const rows: Array<Array<string | number>> = [
    [
      '题型(单选/多选/判断/填空/简答)',
      '知识点分类',
      '难度(易/中/难)',
      '题干',
      '选项A',
      '选项B',
      '选项C',
      '选项D',
      '正确答案',
      '默认分值',
      '多选评分(漏选得半分/全对得分)',
      '答案解析',
    ],
    [
      '单选',
      '信息安全',
      '易',
      '发现可疑钓鱼邮件时，以下哪项做法最安全？',
      '点击链接核实',
      '直接转发给全员群',
      '不点击链接并通过官方通道核实举报',
      '回复邮件询问对方',
      'C',
      10,
      '漏选得半分',
      '切勿点击可疑链接，应通过独立官方通道核验。',
    ],
    [
      '多选',
      '信息安全',
      '中',
      '以下哪些措施能提升账号安全？（多选）',
      '开启双因素认证(2FA)',
      '使用 12 位以上独立强密码',
      '离开工位锁定屏幕',
      '多平台复用同一个简单密码',
      'A,B,C',
      15,
      '漏选得半分',
      '启用 MFA、独立强密码和锁屏均为核心安全基线。',
    ],
    [
      '判断',
      '效率协作',
      '易',
      '在群聊求助时应尽量一次性说清背景、卡点与期望协助事项。',
      '',
      '',
      '',
      '',
      '正确',
      10,
      '漏选得半分',
      '提供完整上下文能有效降低异步沟通成本。',
    ],
    [
      '填空',
      '效率协作',
      '中',
      'SMART 目标原则中，字母 M 代表______（多个答案用 | 分隔）。',
      '',
      '',
      '',
      '',
      '可衡量|Measurable',
      10,
      '漏选得半分',
      'M 代表 Measurable（可衡量）。',
    ],
    [
      '简答',
      '信息安全',
      '难',
      '请结合本岗位简述至少 2 条保护客户隐私数据的落地措施。',
      '',
      '',
      '',
      '',
      '参考要点：1）传输加密与禁止私发；2）截图与对外展示脱敏。',
      20,
      '漏选得半分',
      '人工阅卷题，言之有理且可执行即可得分。',
    ],
  ]

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = autoCols(rows)
  XLSX.utils.book_append_sheet(wb, ws, '题库导入模板')
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/**
 * 动态加载 SheetJS 导出当前题库（.xlsx Base64）
 */
export async function buildQuestionsExportXlsxBase64(
  questions: Array<QuestionItem>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const rows: Array<Array<string | number>> = [
    [
      '题型',
      '知识点分类',
      '难度',
      '题干',
      '选项A',
      '选项B',
      '选项C',
      '选项D',
      '正确答案',
      '默认分值',
      '多选评分规则',
      '解析说明',
    ],
  ]
  for (const q of questions) {
    const optMap = new Map(q.options.map((o) => [o.key.toUpperCase(), o.text]))
    const ansText = Array.isArray(q.answer)
      ? q.qType === 'blank'
        ? q.answer.join('|')
        : q.answer.join(',')
      : String(q.answer ?? '')
    rows.push([
      QTYPE_ZH[q.qType] ?? q.qType,
      q.category,
      DIFF_ZH[q.difficulty] ?? q.difficulty,
      q.stem,
      optMap.get('A') ?? '',
      optMap.get('B') ?? '',
      optMap.get('C') ?? '',
      optMap.get('D') ?? '',
      ansText,
      q.defaultScore,
      q.partialCreditRule === 'all' ? '全对得分' : '漏选得半分',
      q.explanation,
    ])
  }
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = autoCols(rows)
  XLSX.utils.book_append_sheet(wb, ws, '企业题库明细')
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

export interface ParsedImportQuestion {
  qType: QuestionType
  category: string
  difficulty: DifficultyLevel
  stem: string
  options: Array<QuestionOption>
  answer: string | Array<string>
  defaultScore: number
  partialCreditRule: PartialCreditRule
  explanation: string
}

function checkNoXss(text: string): void {
  const l = text.toLowerCase()
  if (
    l.includes('<script') ||
    l.includes('javascript:') ||
    l.includes('onerror=') ||
    l.includes('onload=') ||
    l.includes('<svg') ||
    l.includes('<iframe')
  ) {
    throw new Error('导入文件包含潜在脚本或危险 HTML 内容，已安全拦截')
  }
}

function sanitizeCellFormula(val: unknown): string {
  const s = val == null ? '' : String(val).trim()
  checkNoXss(s)
  if (s.length > 0 && ['=', '+', '@', '\t', '\r'].includes(s[0])) {
    return `'${s}`
  }
  if (s.length > 1 && s[0] === '-' && !/^\d/.test(s[1])) {
    return `'${s}`
  }
  return s
}

/**
 * 解析上传的 .xlsx / .csv 题库文件，双层拦截非法扩展名/魔数/XSS/公式注入
 */
export async function parseQuestionExcelFile(
  file: File,
): Promise<Array<ParsedImportQuestion>> {
  const lowerName = file.name.toLowerCase()
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
    throw new Error('仅支持 .xlsx 或 .csv 格式的题库文件')
  }
  const buf = await file.arrayBuffer()
  const bytes = new Uint8Array(buf)
  if (lowerName.endsWith('.xlsx')) {
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error('无效的 .xlsx 文件格式（ZIP 魔数校验未通过）')
    }
  }

  const XLSX = await import('xlsx')
  const wb = XLSX.read(buf, { type: 'array' })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) throw new Error('工作簿中未找到有效工作表')
  const sheet = wb.Sheets[sheetName]
  const rawRows = XLSX.utils.sheet_to_json<Array<unknown>>(sheet, {
    header: 1,
    defval: '',
  })
  if (rawRows.length <= 1) {
    throw new Error('文件中未找到题目数据行')
  }

  const out: Array<ParsedImportQuestion> = []
  for (let i = 1; i < rawRows.length; i++) {
    const r = rawRows[i]
    if (!Array.isArray(r) || r.every((c) => String(c ?? '').trim() === '')) {
      continue
    }
    const rawType = sanitizeCellFormula(r[0]).toLowerCase()
    let qType: QuestionType = 'single'
    if (['multiple', '多选', '多选题'].includes(rawType)) qType = 'multiple'
    else if (['judge', '判断', '判断题'].includes(rawType)) qType = 'judge'
    else if (['blank', '填空', '填空题'].includes(rawType)) qType = 'blank'
    else if (['essay', '简答', '简答题'].includes(rawType)) qType = 'essay'

    const category = sanitizeCellFormula(r[1]) || '综合知识'
    const rawDiff = sanitizeCellFormula(r[2]).toLowerCase()
    const difficulty: DifficultyLevel = ['easy', '易', '简单'].includes(rawDiff)
      ? 'easy'
      : ['hard', '难', '困难'].includes(rawDiff)
        ? 'hard'
        : 'medium'
    const stem = sanitizeCellFormula(r[3])
    if (!stem) continue

    const options: Array<QuestionOption> = []
    if (qType === 'single' || qType === 'multiple') {
      const keys = ['A', 'B', 'C', 'D']
      keys.forEach((k, idx) => {
        const txt = sanitizeCellFormula(r[4 + idx])
        if (txt) options.push({ key: k, text: txt })
      })
    } else if (qType === 'judge') {
      options.push({ key: 'T', text: '正确' }, { key: 'F', text: '错误' })
    }

    const rawAns = sanitizeCellFormula(r[8])
    let answer: string | Array<string> = rawAns
    if (qType === 'multiple') {
      answer = rawAns
        .split(/[,，\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    } else if (qType === 'judge') {
      answer = ['t', 'true', '对', '正确', 'a', 'yes'].includes(
        rawAns.toLowerCase(),
      )
        ? 'T'
        : 'F'
    } else if (qType === 'blank') {
      answer = rawAns
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (qType === 'single') {
      answer = rawAns.toUpperCase()
    }

    const scoreNum = Number(r[9])
    const defaultScore =
      Number.isFinite(scoreNum) && scoreNum > 0 ? scoreNum : 10
    const rawRule = sanitizeCellFormula(r[10]).toLowerCase()
    const partialCreditRule: PartialCreditRule = [
      'all',
      'strict',
      '全对得分',
    ].includes(rawRule)
      ? 'all'
      : 'half'
    const explanation = sanitizeCellFormula(r[11])

    out.push({
      qType,
      category,
      difficulty,
      stem,
      options,
      answer,
      defaultScore,
      partialCreditRule,
      explanation,
    })
  }
  return out
}

/**
 * 构造双工作表 .xlsx（工作表 1：学员考试成绩明细；工作表 2：电子证书颁发台账）
 */
export async function buildAnalyticsDualSheetXlsxBase64(
  data: AnalyticsData,
): Promise<string> {
  const XLSX = await import('xlsx')

  const statusMap: Record<string, string> = {
    graded: '已判分',
    pending_review: '待人工阅卷',
    in_progress: '答题中',
  }

  const sheet1: Array<Array<string | number>> = [
    [
      '答题记录ID',
      '考试名称',
      '学员姓名',
      '学员ID',
      '状态',
      '客观题得分',
      '主观题得分',
      '总分',
      '满分',
      '是否及格',
      '切屏次数',
      '是否强制交卷',
      '电子证书编号',
      '交卷时间',
    ],
  ]
  for (const a of data.attempts) {
    sheet1.push([
      a.id,
      a.examTitle,
      a.userName,
      a.userId,
      statusMap[a.status] ?? a.status,
      a.objectiveScore,
      a.subjectiveScore,
      a.totalScore,
      a.maxScore,
      a.status === 'graded' ? (a.passed ? '通过' : '未通过') : '-',
      a.tabSwitches,
      a.forceSubmitted ? '是' : '否',
      a.certCode || '-',
      a.submittedAt ? a.submittedAt.slice(0, 19).replace('T', ' ') : '-',
    ])
  }

  const sheet2: Array<Array<string | number>> = [
    [
      '防伪证书编码',
      '证书名称',
      '持证学员',
      '学员ID',
      '关联考试',
      '关联课程',
      '考试成绩',
      '满分',
      '证书状态',
      '颁发日期',
    ],
  ]
  for (const c of data.certificates) {
    sheet2.push([
      c.certCode,
      c.certTitle,
      c.holderName,
      c.userId,
      c.examTitle,
      c.courseTitle || '-',
      c.score,
      c.maxScore,
      c.status === 'valid' ? '有效' : '已吊销',
      c.issuedDate,
    ])
  }

  const wb = XLSX.utils.book_new()
  const ws1 = XLSX.utils.aoa_to_sheet(sheet1)
  ws1['!cols'] = autoCols(sheet1)
  XLSX.utils.book_append_sheet(wb, ws1, '学员考试成绩明细')

  const ws2 = XLSX.utils.aoa_to_sheet(sheet2)
  ws2['!cols'] = autoCols(sheet2)
  XLSX.utils.book_append_sheet(wb, ws2, '电子证书颁发台账')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
