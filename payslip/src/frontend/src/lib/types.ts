// 当前请求用户的身份（由 lib/auth.resolveUser 解析）。
export interface AuthUser {
  userId: number
  isAdmin: boolean
}

// 工资条明细项：一行收入或扣除。amount 单位为「分」整数（避免浮点误差）。
export interface PayslipItem {
  label: string
  amount: number // 分
  type: 'earning' | 'deduction'
}

// 工资条状态机：draft 草稿（仅管理员可见）/ scheduled 定时发放（到期前仅管理员可见，到期由调度任务转 issued）/
// issued 已发放（员工可见）/ revoked 已撤回（员工不可见）。
export type PayslipStatus = 'draft' | 'scheduled' | 'issued' | 'revoked'

// 一条工资条。金额字段均为「分」整数；net = gross - deduction，由服务端计算后存储。
export interface Payslip {
  id: number
  userId: number
  period: string // YYYY-MM
  gross: number // 分
  deduction: number // 分
  net: number // 分
  items: Array<PayslipItem>
  remark: string | null
  status: PayslipStatus
  issuedAt: string | null // 发放时间；draft 为 null
  scheduledAt: string | null // 定时发放时间（UTC 'YYYY-MM-DD HH:MM:SS'）；仅 scheduled 状态有值
  batchId: number | null // 最近写入该条的批量发放批次；手动录入为 null
  notifyStatus: 'sent' | 'failed' | null // 通知状态：null 未通知 / sent 已通知 / failed 发送失败
  notifiedAt: string | null // 最近一次给员工发送通知的时间
  viewedAt: string | null // 员工首次查看时间；null 表示未查看
  acknowledgedAt: string | null // 员工签收确认时间；null 表示未签收
  feedback: string | null // 员工签收时留下的反馈意见
  hasSignature: boolean // 是否已有手写签名（签名图本身经 /signature 端点单独取）
  createdBy: number
  createdAt: string
  updatedAt: string
  // 列表接口附带的员工昵称（服务端用 DooTask SDK 解析，独立模式为占位名）。
  employeeName?: string
  // 启用「查看密码」且员工未解锁时，服务端会脱敏并置 locked=true（金额/明细被清空），前端据此弹密码门。
  locked?: boolean
}

// 工资条列表分页结果（GET /api/payslips）。items 为当前页，total 为符合过滤条件的总条数。
export interface PayslipPage {
  items: Array<Payslip>
  total: number
  page: number
  pageSize: number
}

// 录入工资条的入参（POST /api/payslips）。金额字段均为「分」整数。
// status 接受 draft / scheduled / issued（撤回走 PATCH 状态接口）。
// scheduled 时须带 scheduledAt（ISO 时间字符串，服务端转 UTC 存储）。
export interface PayslipInput {
  userId: number
  period: string
  gross: number // 分
  deduction: number // 分
  items?: Array<PayslipItem>
  remark?: string | null
  status?: Exclude<PayslipStatus, 'revoked'>
  scheduledAt?: string | null
}

// 工资项模板的一行：default_amount 为可空的「分」整数（套用时作为该明细的预设金额）。
export interface SalaryTemplateItem {
  label: string
  type: 'earning' | 'deduction'
  defaultAmount: number | null // 分，可空
}

// 一套工资项模板。
export interface SalaryTemplate {
  id: number
  name: string
  items: Array<SalaryTemplateItem>
  createdBy: number
  createdAt: string
  updatedAt: string
}

// 模板增改入参（POST/PUT /api/salary-templates）。
export interface SalaryTemplateInput {
  name: string
  items: Array<SalaryTemplateItem>
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
}

// ---- 批量发放 ----

// 一个批量发放批次（管理员一次给多人录入/导入）。counts 为该批次下各状态工资条的实时计数。
export interface PayslipBatch {
  id: number
  period: string // YYYY-MM
  intentStatus: PayslipStatus // 发放意图：draft / issued
  total: number
  createdBy: number
  createdAt: string
  counts: { draft: number; scheduled: number; issued: number; revoked: number }
}

// 批量校验/提交时，单行的员工标识与明细入参。
// 员工三选一：userId 优先；否则用 email 或 name 经主程序解析为 userid。金额单位「分」整数。
export interface BatchRowInput {
  idx: number // 行序号（前端用于把校验结果映射回原行）
  userId?: number | null
  email?: string | null
  name?: string | null
  period: string
  items: Array<PayslipItem>
  remark?: string | null
}

// 批量校验后单行的结果：解析出的 userId/昵称、合计（分）与错误原因（errors 非空即该行无效，预览标红）。
export interface BatchValidatedRow {
  idx: number
  userId: number | null
  employeeName: string | null
  period: string
  gross: number
  deduction: number
  net: number
  items: Array<PayslipItem>
  remark: string | null
  errors: Array<string>
}

// 批量提交单行的结果。
export interface BatchCommitRow {
  idx: number
  userId: number
  ok: boolean
  error?: string
}

// ---- 员工异议 / 申诉（B4）----

// 一条员工异议。员工对自己「已发放」的工资条提出疑问（个税/社保算错等），可多次提交；管理员回复并标记解决。
export interface PayslipDispute {
  id: number
  payslipId: number
  userId: number
  message: string
  status: 'open' | 'resolved' // open 待处理 / resolved 已解决
  adminReply: string | null
  createdAt: string
  resolvedAt: string | null
  // 管理员清单附带（JOIN payslips）；员工侧上下文已知工资条，可为空。
  period?: string
  net?: number
  employeeName?: string
}

// ---- 审计日志（A4：管理员「操作记录」查看）----

// 一条审计记录。detail 为入库的 JSON 字符串（前端按需解析展示）；actorUserId=0 表示系统（定时发放等无操作人场景）。
export interface AuditLogEntry {
  id: number
  actorUserId: number
  actorName?: string // 服务端解析的操作人昵称；系统为「系统」
  action: string
  targetType: string | null
  targetId: string | null
  detail: string | null
  createdAt: string
}

// 审计查询分页响应。
export interface AuditLogPage {
  items: Array<AuditLogEntry>
  total: number
  limit: number
  offset: number
}
