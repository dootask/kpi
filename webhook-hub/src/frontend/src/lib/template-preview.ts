import { getByPath, normalizeWebhookEvent } from '#/lib/parser'
import { PROVIDER_TEMPLATES } from '#/lib/providers'
import type { NormalizedEvent, ProviderType } from '#/lib/types'

export const TEMPLATE_VARIABLES = [
  '{{event}}',
  '{{title}}',
  '{{repo}}',
  '{{actor}}',
  '{{branch}}',
  '{{severity}}',
  '{{summary}}',
  '{{url}}',
] as const

/**
 * 前后端共享纯函数模板渲染器（无任何 Node/DB 依赖）：
 * 支持 {{event}} / {{title}} / {{actor}} / {{repo}} / {{branch}} / {{severity}} /
 * {{status}} / {{summary}} / {{url}} / {{provider}} / {{connector}} / {{timestamp}} 及 {{raw.xxx}}。
 */
export function renderSharedTemplate(
  template: string,
  normalized: NormalizedEvent,
  rawPayload: unknown,
  connectorName?: string,
): string {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_m, rawKey: string) => {
      const key = rawKey.trim()
      if (key === 'connector') return connectorName ?? normalized.repo
      if (key === 'timestamp') return normalized.timestamp
      if (key.startsWith('raw.')) {
        const val = getByPath(rawPayload, key.slice(4))
        return val === undefined || val === null ? '' : String(val)
      }
      const fromNorm = getByPath(normalized, key)
      if (
        fromNorm !== undefined &&
        fromNorm !== null &&
        typeof fromNorm !== 'object'
      ) {
        return String(fromNorm)
      }
      const fromRaw = getByPath(rawPayload, key)
      if (
        fromRaw !== undefined &&
        fromRaw !== null &&
        typeof fromRaw !== 'object'
      ) {
        return String(fromRaw)
      }
      return ''
    },
  )
}

export interface DooTaskCardPreview {
  title: string
  body: string
  url: string
  dedupNote: string
  markdownLines: Array<string>
}

/**
 * 前后端共享的 DooTask 机器人卡片内容构造器（所见即所得）。
 */
export function buildDooTaskCardContent(params: {
  titleTemplate: string
  bodyTemplate: string
  normalized: NormalizedEvent
  rawPayload: unknown
  connectorName: string
  prevSuppressedCount?: number
}): DooTaskCardPreview {
  const title = renderSharedTemplate(
    params.titleTemplate || `**【${params.connectorName}】{{title}}**`,
    params.normalized,
    params.rawPayload,
    params.connectorName,
  )
  const body = renderSharedTemplate(
    params.bodyTemplate || '{{summary}}',
    params.normalized,
    params.rawPayload,
    params.connectorName,
  )
  const url = params.normalized.url || ''
  const dedupNote =
    params.prevSuppressedCount && params.prevSuppressedCount > 0
      ? `*注：上一周期内已聚合去重 ${params.prevSuppressedCount} 次同类事件*`
      : ''

  const markdownLines = [title, body]
  if (url) {
    markdownLines.push(`- **链接**：[查看原文](${url})`)
  }
  if (dedupNote) {
    markdownLines.push('', dedupNote)
  }

  return {
    title,
    body,
    url,
    dedupNote,
    markdownLines: markdownLines.filter((l, idx) => l !== '' || idx > 0),
  }
}

/**
 * 前后端共享的出站 HTTP Webhook Body 渲染器。
 */
export function buildOutboundBodyContent(params: {
  template: string
  normalized: NormalizedEvent
  rawPayload: unknown
  connectorName: string
}): string {
  const trimmed = params.template.trim()
  if (!trimmed) {
    return JSON.stringify(
      {
        connector: params.connectorName,
        ...params.normalized,
      },
      null,
      2,
    )
  }
  return renderSharedTemplate(
    trimmed,
    params.normalized,
    params.rawPayload,
    params.connectorName,
  )
}

/**
 * 获取指定连接器平台的标准样例解析事件（与测试模拟器同源）。
 */
export function getProviderSampleEvent(provider: ProviderType): {
  normalized: NormalizedEvent
  rawPayload: Record<string, unknown>
  sampleLabel: { zh: string; en: string }
} {
  const tpl = PROVIDER_TEMPLATES[provider]
  const sample = tpl.samples[0]
  const headers: Record<string, string> = {}
  if (sample.eventHeader) {
    for (const [k, v] of Object.entries(sample.eventHeader)) {
      headers[k.toLowerCase()] = v
    }
  }
  const normalized = normalizeWebhookEvent({
    provider,
    payload: sample.payload,
    headers,
  })
  return {
    normalized,
    rawPayload: sample.payload,
    sampleLabel: sample.label,
  }
}
