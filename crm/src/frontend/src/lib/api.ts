// 前端 API 封装：统一前缀 /apps/crm/api。在 DooTask 里自动带上应用令牌（Authorization: Bearer），
// 服务端据此向 DooTask 验明身份；直接用浏览器打开时不带令牌，服务端在非生产环境回退到种子管理员。
import { hostedTools } from '#/lib/dootask'

const API_BASE = '/apps/crm/api'

async function authHeaders(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {}
  const tools = await hostedTools()
  if (!tools) return {}
  try {
    return { authorization: `Bearer ${await tools.getAppToken()}` }
  } catch {
    return {}
  }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** 发起请求，自动解析 { data } / { error }。GET 用 api(path)；写操作传 method+body。 */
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
      (payload as { error?: string } | null)?.error || `请求失败 (${res.status})`
    throw new ApiError(msg, res.status)
  }
  return (payload as { data?: T } | null)?.data as T
}
