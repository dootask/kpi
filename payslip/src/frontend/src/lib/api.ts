// 前端 API 封装：统一前缀 /apps/payslip/api。
// 在 DooTask 里时带上应用令牌（Authorization: Bearer），服务端用它向主程序反查当前用户
// （见 lib/auth.ts resolveUser）；直接用浏览器打开时不带。

import { pick } from '#/lib/i18n'

const API_BASE = '/apps/payslip/api'

/** 每次请求时向 DooTask 取应用令牌（SDK 负责缓存和续期）；不在 DooTask 里返回 null。 */
async function appToken(): Promise<string | null> {
  try {
    const tools = await import('@dootask/tools')
    return await tools.getAppToken()
  } catch {
    return null
  }
}

// 「查看密码」解锁口令：员工输入校验通过后缓存于 sessionStorage（仅当前会话），
// 以 UTF-8 Base64 编码后随请求头 x-view-password-b64 透传（纯 ASCII，兼容中文与任意 Unicode），
// 服务端逐请求复核才返回真实金额。
const VIEW_PW_KEY = 'payslip:view-password'

/** 将任意 UTF-8 字符串编码为纯 ASCII Base64，用于安全放入 HTTP Header；异常时返回 null 不抛错。 */
function encodeHeaderBase64(value: string): string | null {
  try {
    const bytes = new TextEncoder().encode(value)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i])
    }
    return btoa(bin)
  } catch {
    return null
  }
}

/** 设置/清除已解锁的查看密码（null 清除）。仅浏览器侧调用。 */
export function setViewPassword(pw: string | null): void {
  try {
    if (pw) sessionStorage.setItem(VIEW_PW_KEY, pw)
    else sessionStorage.removeItem(VIEW_PW_KEY)
  } catch {
    /* SSR / 隐私模式无 sessionStorage，忽略 */
  }
}

/** 取已缓存的查看密码（无或异常值则 null）。 */
export function getViewPassword(): string | null {
  try {
    const val = sessionStorage.getItem(VIEW_PW_KEY)
    return typeof val === 'string' && val.length > 0 ? val : null
  } catch {
    return null
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const h: Record<string, string> = {}
  const token = await appToken()
  if (token) h.authorization = `Bearer ${token}`
  const pw = getViewPassword()
  if (pw) {
    const encoded = encodeHeaderBase64(pw)
    if (encoded) h['x-view-password-b64'] = encoded
  }
  // 透传当前界面语言，供服务端按语言返回错误消息 / 通知模板（详见 lib/i18n-server.ts）。
  try {
    const l = document.documentElement.getAttribute('data-lang')
    if (l) h['x-lang'] = l
  } catch {
    /* SSR 无 document，忽略 */
  }
  return h
}

export class ApiError extends Error {
  status: number
  // 服务端返回的完整响应体（含 error 外的附加字段，如 needConfirm/breaches），供前端做二次确认重试。
  payload: unknown
  constructor(message: string, status: number, payload?: unknown) {
    super(message)
    this.status = status
    this.payload = payload
  }
}

/** 服务端要求二次确认时的响应体（成本超阈值 / 已签收重发等）。 */
export function getNeedConfirm(
  e: unknown,
): { error: string; needConfirm: true } | null {
  if (
    e instanceof ApiError &&
    e.payload &&
    typeof e.payload === 'object' &&
    (e.payload as { needConfirm?: unknown }).needConfirm === true
  ) {
    return e.payload as { error: string; needConfirm: true }
  }
  return null
}

/** 发起请求，自动解析 { data } / { error }。GET 用 api(path)；写操作传 method+json。 */
export async function api<T = unknown>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const headers: Record<string, string> = {
    ...(await authHeaders()),
    ...(init?.headers as Record<string, string> | undefined),
  }
  let body = init?.body
  if (init?.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(init.json)
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, body })
  let payload: unknown = null
  try {
    payload = await res.json()
  } catch {
    /* 无 body */
  }
  if (!res.ok) {
    const msg =
      (payload as { error?: string } | null)?.error ||
      pick(`请求失败 (${res.status})`, `Request failed (${res.status})`)
    throw new ApiError(msg, res.status, payload)
  }
  return (payload as { data?: T } | null)?.data as T
}
