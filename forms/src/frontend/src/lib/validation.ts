import { getActiveFormFields } from '@/lib/pagination'
import type {
  FieldCondition,
  FormField,
  FormSettings,
  UploadedFileRef,
} from '@/lib/types'

export const OTHER_OPTION_PREFIX = '__other__:'

export function isOtherOptionValue(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith(OTHER_OPTION_PREFIX)
}

export function makeOtherOptionValue(text: string): string {
  return `${OTHER_OPTION_PREFIX}${text}`
}

export function extractOtherOptionText(v: string): string {
  return v.startsWith(OTHER_OPTION_PREFIX)
    ? v.slice(OTHER_OPTION_PREFIX.length)
    : v
}

export function formatOptionDisplay(v: string): string {
  if (isOtherOptionValue(v)) {
    const txt = extractOtherOptionText(v).trim()
    return txt ? `其他：${txt}` : '其他'
  }
  return v
}

export const DEFAULT_TASK_TITLE_TEMPLATE = '[{{form_title}}] {{submitter}} 的提交'

export const DEFAULT_FORM_SETTINGS: FormSettings = {
  accessMode: 'public',
  anonymous: false,
  accessPassword: '',
  maxResponses: null,
  deadlineAt: null,
  limitOnePerUser: false,
  successMessage: '',
  notifyUserIds: [],
  autoPushGroupEnabled: false,
  targetDialogId: null,
  targetDialogName: '',
  autoCreateTaskEnabled: false,
  targetProjectId: null,
  targetProjectName: '',
  taskTitleTemplate: DEFAULT_TASK_TITLE_TEMPLATE,
  taskOwnerIds: [],
}

const RECEIPT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** 生成人类可读唯一填报回执编号，格式如 FM-20261222-A7K9（去除 0/O/1/I 等易混字符） */
export function generateReceiptCode(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  let suffix = ''
  for (let i = 0; i < 4; i++) {
    suffix += RECEIPT_ALPHABET[Math.floor(Math.random() * RECEIPT_ALPHABET.length)]
  }
  return `FM-${y}${m}${d}-${suffix}`
}

/** 渲染自动创建任务的标题模板，支持 {{form_title}}、{{submitter}}、{{receipt_code}}、{{field:<fieldId>}} */
export function renderTaskTitleTemplate(
  template: string | undefined,
  ctx: {
    formTitle: string
    submitter: string
    receiptCode?: string | null
    answers: Record<string, unknown>
    fields: Array<FormField>
  },
): string {
  const raw = template?.trim() || DEFAULT_TASK_TITLE_TEMPLATE
  const formatVal = (fieldId: string): string => {
    const val = ctx.answers[fieldId]
    if (val === undefined || val === null || val === '') return ''
    const field = ctx.fields.find((f) => f.id === fieldId)
    if (field?.type === 'consent') return val === true ? '已同意' : '未勾选'
    if (field?.type === 'signature') return '已签名'
    if (field?.type === 'datetime') return String(val).replace('T', ' ')
    if (Array.isArray(val)) {
      return val
        .map((item) =>
          item && typeof item === 'object' && 'name' in item
            ? String((item as { name: string }).name)
            : formatOptionDisplay(String(item)),
        )
        .join('、')
    }
    return formatOptionDisplay(String(val))
  }

  return raw
    .replace(/\{\{\s*form_title\s*\}\}/g, ctx.formTitle)
    .replace(/\{\{\s*submitter\s*\}\}/g, ctx.submitter)
    .replace(/\{\{\s*receipt_code\s*\}\}/g, ctx.receiptCode || '')
    .replace(/\{\{\s*field:([^}\s]+)\s*\}\}/g, (_, fid: string) => formatVal(fid))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

/** 校验单选 / 多选 / 下拉选项名额上限，返回超额字段的错误映射 */
export function validateOptionQuotas(
  fields: Array<FormField>,
  sanitizedAnswers: Record<string, unknown>,
  optionUsage: Record<string, Record<string, number>>,
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    if (
      (field.type !== 'radio' &&
        field.type !== 'checkbox' &&
        field.type !== 'select') ||
      !field.optionQuotas
    ) {
      continue
    }
    const val = sanitizedAnswers[field.id]
    if (val === undefined || val === null || val === '') continue
    const selected = Array.isArray(val) ? val.map(String) : [String(val)]
    const usageForField = optionUsage[field.id] ?? {}

    for (const opt of selected) {
      if (isOtherOptionValue(opt)) continue
      const limit = field.optionQuotas[opt]
      if (typeof limit === 'number' && Number.isInteger(limit) && limit > 0) {
        const used = usageForField[opt] ?? 0
        if (used >= limit) {
          errors[field.id] = `「${opt}」名额已满`
          break
        }
      }
    }
  }
  return errors
}

/**
 * 判断某道题目在当前答案下是否可见（条件显示逻辑）。
 */
export function isFieldVisible(
  field: FormField,
  answers: Record<string, unknown>,
  allFields?: Array<FormField>,
): boolean {
  const cond: FieldCondition | null | undefined = field.condition
  if (!cond || !cond.fieldId) return true

  // 防止循环或依赖已隐藏的父题
  if (allFields) {
    const parent = allFields.find((f) => f.id === cond.fieldId)
    if (!parent || parent.type === 'section' || parent.type === 'page_break') return true
    if (parent.id !== field.id && parent.condition) {
      if (!isFieldVisible(parent, answers)) return false
    }
  }

  const raw = answers[cond.fieldId]
  const isEmpty =
    raw === undefined ||
    raw === null ||
    (typeof raw === 'string' && raw.trim() === '') ||
    (Array.isArray(raw) && raw.length === 0)

  // 源题尚未作答时，不触发依赖显示（含 not_equals）
  if (isEmpty) return false

  const target = cond.value ?? ''

  if (cond.operator === 'equals') {
    if (Array.isArray(raw)) return raw.map(String).includes(target)
    return String(raw) === target
  }
  if (cond.operator === 'not_equals') {
    if (Array.isArray(raw)) return !raw.map(String).includes(target)
    return String(raw) !== target
  }
  if (cond.operator === 'includes') {
    if (Array.isArray(raw)) return raw.map(String).includes(target)
    return String(raw).includes(target)
  }
  return true
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^[+\d][\d\s\-()]{5,20}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/
const MAX_SIGNATURE_DATA_URL_LEN = 2 * 1024 * 1024

export interface ValidationResult {
  valid: boolean
  errors: Record<string, string>
  sanitizedAnswers: Record<string, unknown>
}

function sanitizeUploadedFiles(
  val: unknown,
  expectedKind: 'image' | 'file',
  maxFiles: number,
): Array<UploadedFileRef> | null {
  if (!Array.isArray(val)) return null
  if (val.length > maxFiles) return null
  const out: Array<UploadedFileRef> = []
  for (const item of val) {
    if (!item || typeof item !== 'object') return null
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const url = typeof rec.url === 'string' ? rec.url.trim() : ''
    const mimeType =
      typeof rec.mimeType === 'string' ? rec.mimeType.trim() : 'application/octet-stream'
    const size = Number(rec.size)
    if (!id || !name || !url || !Number.isFinite(size) || size < 0) return null
    out.push({
      id,
      name,
      size,
      mimeType,
      url,
      kind: expectedKind,
    })
  }
  return out
}

/**
 * 严格校验提交答案：跳过分节说明题与条件隐藏题目，校验必填项与字段类型/选项合法性。
 */
export function validateSubmissionAnswers(
  fields: Array<FormField>,
  rawAnswers: Record<string, unknown>,
  allFields?: Array<FormField>,
): ValidationResult {
  const errors: Record<string, string> = {}
  const sanitizedAnswers: Record<string, unknown> = {}
  const lookupFields = allFields ?? fields
  const fieldsToValidate = allFields
    ? fields
    : getActiveFormFields(fields, rawAnswers)

  for (const field of fieldsToValidate) {
    // 分节标题/说明文案与分页符纯展示，不收集答案、不参与校验
    if (field.type === 'section' || field.type === 'page_break') {
      continue
    }

    if (!isFieldVisible(field, rawAnswers, lookupFields)) {
      continue
    }

    const val = rawAnswers[field.id]

    // 条款同意/确认勾选单独处理布尔语义
    if (field.type === 'consent') {
      const agreed = val === true || val === 'true' || val === 1
      if (field.required && !agreed) {
        errors[field.id] = `请勾选同意「${field.consentText || field.title}」`
      } else {
        sanitizedAnswers[field.id] = agreed
      }
      continue
    }

    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === 'string' && val.trim() === '') ||
      (Array.isArray(val) && val.length === 0)

    if (isEmpty) {
      if (field.required) {
        errors[field.id] = `「${field.title}」为必填项`
      }
      continue
    }

    switch (field.type) {
      case 'text':
      case 'textarea': {
        const str = String(val).trim()
        if (str.length > 5000) {
          errors[field.id] = `「${field.title}」内容过长（最多 5000 字）`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'radio': {
        const str = String(val).trim()
        if (isOtherOptionValue(str)) {
          if (!field.allowOther) {
            errors[field.id] = `「${field.title}」未开启其他补充项`
            break
          }
          const otherText = extractOtherOptionText(str).trim()
          if (!otherText) {
            errors[field.id] = `「${field.title}」选择「其他」时请填写具体内容`
            break
          }
          if (otherText.length > 500) {
            errors[field.id] = `「${field.title}」其他补充内容过长`
            break
          }
          sanitizedAnswers[field.id] = makeOtherOptionValue(otherText)
        } else if (field.options && field.options.length > 0 && !field.options.includes(str)) {
          errors[field.id] = `「${field.title}」包含无效选项`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'select': {
        const str = String(val).trim()
        if (field.options && field.options.length > 0 && !field.options.includes(str)) {
          errors[field.id] = `「${field.title}」包含无效选项`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'checkbox': {
        const arr = Array.isArray(val)
          ? val.map((item) => String(item).trim()).filter(Boolean)
          : [String(val).trim()].filter(Boolean)
        if (arr.length === 0) {
          if (field.required) {
            errors[field.id] = `「${field.title}」为必填项`
          }
          break
        }
        const cleaned: Array<string> = []
        let failed = false
        for (const item of arr) {
          if (isOtherOptionValue(item)) {
            if (!field.allowOther) {
              errors[field.id] = `「${field.title}」未开启其他补充项`
              failed = true
              break
            }
            const otherText = extractOtherOptionText(item).trim()
            if (!otherText) {
              errors[field.id] = `「${field.title}」勾选「其他」时请填写具体内容`
              failed = true
              break
            }
            cleaned.push(makeOtherOptionValue(otherText.slice(0, 500)))
          } else if (
            field.options &&
            field.options.length > 0 &&
            !field.options.includes(item)
          ) {
            errors[field.id] = `「${field.title}」包含无效选项`
            failed = true
            break
          } else {
            cleaned.push(item)
          }
        }
        if (!failed) {
          sanitizedAnswers[field.id] = Array.from(new Set(cleaned))
        }
        break
      }
      case 'number': {
        const num = typeof val === 'number' ? val : Number(String(val).trim())
        if (!Number.isFinite(num)) {
          errors[field.id] = `「${field.title}」请输入有效数字`
        } else {
          sanitizedAnswers[field.id] = num
        }
        break
      }
      case 'rating': {
        const max = field.ratingMax === 10 ? 10 : 5
        const num = typeof val === 'number' ? val : Number(String(val).trim())
        if (!Number.isInteger(num) || num < 1 || num > max) {
          errors[field.id] = `「${field.title}」请选择 1 到 ${max} 之间的评分`
        } else {
          sanitizedAnswers[field.id] = num
        }
        break
      }
      case 'date': {
        const str = String(val).trim()
        if (!DATE_RE.test(str)) {
          errors[field.id] = `「${field.title}」日期格式应为 YYYY-MM-DD`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'datetime': {
        const str = String(val).trim()
        if (!DATETIME_RE.test(str)) {
          errors[field.id] = `「${field.title}」日期时间格式应为 YYYY-MM-DD HH:mm`
        } else {
          sanitizedAnswers[field.id] = str.replace(' ', 'T').slice(0, 16)
        }
        break
      }
      case 'email': {
        const str = String(val).trim()
        if (!EMAIL_RE.test(str)) {
          errors[field.id] = `「${field.title}」请输入有效的邮箱地址`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'phone': {
        const str = String(val).trim()
        if (!PHONE_RE.test(str)) {
          errors[field.id] = `「${field.title}」请输入有效的手机号或电话`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
      case 'url': {
        const str = String(val).trim()
        try {
          const parsed = new URL(str)
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            errors[field.id] = `「${field.title}」仅支持 http:// 或 https:// 网址`
          } else {
            sanitizedAnswers[field.id] = str
          }
        } catch {
          errors[field.id] = `「${field.title}」请输入以 http:// 或 https:// 开头的有效网址`
        }
        break
      }
      case 'image': {
        const max = Math.min(9, Math.max(1, field.maxFiles ?? 5))
        const files = sanitizeUploadedFiles(val, 'image', max)
        if (!files) {
          errors[field.id] = `「${field.title}」图片列表格式无效或超出最多 ${max} 张上限`
        } else if (files.length === 0 && field.required) {
          errors[field.id] = `「${field.title}」请至少上传 1 张图片`
        } else if (files.length > 0) {
          sanitizedAnswers[field.id] = files
        }
        break
      }
      case 'file': {
        const max = Math.min(10, Math.max(1, field.maxFiles ?? 3))
        const files = sanitizeUploadedFiles(val, 'file', max)
        if (!files) {
          errors[field.id] = `「${field.title}」附件列表格式无效或超出最多 ${max} 个上限`
        } else if (files.length === 0 && field.required) {
          errors[field.id] = `「${field.title}」请至少上传 1 个文件`
        } else if (files.length > 0) {
          sanitizedAnswers[field.id] = files
        }
        break
      }
      case 'signature': {
        const str = String(val).trim()
        if (
          !str.startsWith('data:image/png;base64,') &&
          !str.startsWith('/apps/forms/api/uploads/')
        ) {
          errors[field.id] = `「${field.title}」签名数据无效，请重新手写签名`
        } else if (str.length > MAX_SIGNATURE_DATA_URL_LEN) {
          errors[field.id] = `「${field.title}」签名图片体积过大`
        } else {
          sanitizedAnswers[field.id] = str
        }
        break
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitizedAnswers,
  }
}

export function normalizeSettings(input?: Partial<FormSettings> | null): FormSettings {
  const s = input ?? {}
  const accessMode =
    s.accessMode === 'internal' || s.accessMode === 'public' || s.accessMode === 'password'
      ? s.accessMode
      : 'public'
  const maxResponses =
    typeof s.maxResponses === 'number' && Number.isInteger(s.maxResponses) && s.maxResponses > 0
      ? s.maxResponses
      : null
  const deadlineAt =
    typeof s.deadlineAt === 'string' && s.deadlineAt.trim() !== ''
      ? s.deadlineAt.trim()
      : null
  const notifyUserIds = Array.isArray(s.notifyUserIds)
    ? Array.from(
        new Set(
          s.notifyUserIds
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n > 0),
        ),
      )
    : []

  const taskOwnerIds = Array.isArray(s.taskOwnerIds)
    ? Array.from(
        new Set(
          s.taskOwnerIds
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n > 0),
        ),
      )
    : []

  const targetDialogId =
    typeof s.targetDialogId === 'number' &&
    Number.isInteger(s.targetDialogId) &&
    s.targetDialogId > 0
      ? s.targetDialogId
      : null

  const targetProjectId =
    typeof s.targetProjectId === 'number' &&
    Number.isInteger(s.targetProjectId) &&
    s.targetProjectId > 0
      ? s.targetProjectId
      : null

  return {
    accessMode,
    anonymous: Boolean(s.anonymous),
    accessPassword: typeof s.accessPassword === 'string' ? s.accessPassword.trim() : '',
    maxResponses,
    deadlineAt,
    limitOnePerUser: Boolean(s.limitOnePerUser),
    successMessage: typeof s.successMessage === 'string' ? s.successMessage.trim() : '',
    notifyUserIds,
    autoPushGroupEnabled: Boolean(s.autoPushGroupEnabled),
    targetDialogId,
    targetDialogName:
      typeof s.targetDialogName === 'string' ? s.targetDialogName.trim() : '',
    autoCreateTaskEnabled: Boolean(s.autoCreateTaskEnabled),
    targetProjectId,
    targetProjectName:
      typeof s.targetProjectName === 'string' ? s.targetProjectName.trim() : '',
    taskTitleTemplate:
      typeof s.taskTitleTemplate === 'string' && s.taskTitleTemplate.trim()
        ? s.taskTitleTemplate.trim()
        : DEFAULT_TASK_TITLE_TEMPLATE,
    taskOwnerIds,
  }
}
