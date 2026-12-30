import { validateCnIdCard, validateUscc } from '@/tools/office-tools'
import type { ToolId } from '@/lib/types'

export interface ClipboardMatch {
  toolId: ToolId
  badgeZh: string
  badgeEn: string
  summaryZh: string
  summaryEn: string
  payload: Record<string, unknown>
}

function tryDecodeBase64Utf8(raw: string): string | null {
  const s = raw.trim()
  if (s.length < 8 || s.length % 4 !== 0 || !/^[A-Za-z0-9+/=_-]+$/.test(s)) return null
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64)
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    // Require mostly printable characters
    const printable = decoded.replace(/[\x09\x0a\x0d\x20-\x7e\u4e00-\u9fff]/g, '')
    if (printable.length > decoded.length * 0.2) return null
    return decoded
  } catch {
    return null
  }
}

export function detectClipboardMatches(raw: string): Array<ClipboardMatch> {
  const text = raw.trim()
  if (!text) return []
  const matches: Array<ClipboardMatch> = []

  // 1. JWT Token
  const bareJwt = text.replace(/^Bearer\s+/i, '')
  if (/^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/.test(bareJwt)) {
    try {
      const h = bareJwt.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')
      const parsed = JSON.parse(atob(h + '==='.slice((h.length + 3) % 4)))
      if (parsed && typeof parsed === 'object' && ('alg' in parsed || 'typ' in parsed)) {
        matches.push({
          toolId: 'jwt-inspector',
          badgeZh: 'JWT 令牌',
          badgeEn: 'JWT Token',
          summaryZh: `检测到标准 JWT（算法 ${String(parsed.alg || 'unknown')}），直达解析与过期检查`,
          summaryEn: `Detected JWT (${String(parsed.alg || 'unknown')}), inspect Header & Payload`,
          payload: { token: bareJwt },
        })
      }
    } catch {
      // ignore
    }
  }

  // 2. JSON Object / Array
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try {
      JSON.parse(text)
      matches.push({
        toolId: 'json-formatter',
        badgeZh: 'JSON 数据',
        badgeEn: 'JSON Payload',
        summaryZh: '有效 JSON 结构，一键格式化、校验或生成 TypeScript 接口',
        summaryEn: 'Valid JSON payload — format, validate, or generate TypeScript',
        payload: { input: text, indent: 2 },
      })
      matches.push({
        toolId: 'yaml-json',
        badgeZh: 'JSON → YAML',
        badgeEn: 'JSON → YAML',
        summaryZh: '将此 JSON 配置转换为 YAML 格式',
        summaryEn: 'Convert this JSON into YAML format',
        payload: { input: text, direction: 'json2yaml' },
      })
    } catch {
      // ignore
    }
  }

  // 3. Unix Timestamp (10-digit seconds or 13-digit ms)
  if (/^\d{10}$/.test(text) || /^\d{13}$/.test(text)) {
    const num = Number(text)
    const ms = text.length === 10 ? num * 1000 : num
    const d = new Date(ms)
    if (d.getFullYear() >= 1990 && d.getFullYear() <= 2100) {
      matches.push({
        toolId: 'timestamp-converter',
        badgeZh: text.length === 10 ? 'Unix 秒级时间戳' : 'Unix 毫秒时间戳',
        badgeEn: text.length === 10 ? 'Unix Seconds' : 'Unix Milliseconds',
        summaryZh: `对应本地时间：${d.toLocaleString()}`,
        summaryEn: `Local time: ${d.toLocaleString()}`,
        payload: { input: text },
      })
    }
  }

  // 4. URL
  if (/^https?:\/\/\S+$/i.test(text)) {
    matches.push({
      toolId: 'url-codec',
      badgeZh: 'URL 链接',
      badgeEn: 'URL',
      summaryZh: '拆解编辑 Query 参数或编解码链接',
      summaryEn: 'Parse & edit query parameters or encode/decode URL',
      payload: { url: text },
    })
    matches.push({
      toolId: 'qr-codec',
      badgeZh: '生成二维码',
      badgeEn: 'Generate QR',
      summaryZh: '将该链接生成可下载的 PNG / SVG 二维码',
      summaryEn: 'Generate downloadable PNG / SVG QR code for this URL',
      payload: { text },
    })
  }

  // 5. Color HEX / RGB
  const hexMatch = text.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  if (hexMatch) {
    matches.push({
      toolId: 'color-converter',
      badgeZh: 'HEX 色值',
      badgeEn: 'HEX Color',
      summaryZh: `转换 ${text.toUpperCase()} 为 RGB / HSL / OKLCH 并测 WCAG 对比度`,
      summaryEn: `Convert ${text.toUpperCase()} to RGB / HSL / OKLCH & WCAG contrast`,
      payload: { hex: text.toUpperCase() },
    })
  }

  // 6. IPv4 CIDR
  if (/^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/.test(text)) {
    matches.push({
      toolId: 'cidr-calculator',
      badgeZh: 'IPv4 CIDR',
      badgeEn: 'IPv4 CIDR',
      summaryZh: '计算网段掩码、广播地址与可用主机范围',
      summaryEn: 'Calculate subnet mask, broadcast & usable host range',
      payload: { cidr: text },
    })
  }

  // 7. Cron Expression (5 or 6 fields)
  const cronParts = text.split(/\s+/)
  if (
    (cronParts.length === 5 || cronParts.length === 6) &&
    cronParts.every((p) => /^[\d*,/?-]+$/.test(p)) &&
    cronParts.some((p) => p === '*' || p.includes('/') || p.includes('-'))
  ) {
    matches.push({
      toolId: 'cron-parser',
      badgeZh: `${cronParts.length} 段 Cron`,
      badgeEn: `${cronParts.length}-Field Cron`,
      summaryZh: '解析计划任务并预览未来 10 次触发时间',
      summaryEn: 'Parse schedule and preview next 10 executions',
      payload: { expression: text, mode: cronParts.length === 6 ? '6' : '5' },
    })
  }

  // 8. CN Mobile / ID Card / USCC
  if (/^1[3-9]\d{9}$/.test(text)) {
    matches.push({
      toolId: 'id-mask-validator',
      badgeZh: '手机号',
      badgeEn: 'CN Mobile',
      summaryZh: '识别号段运营商或进行合规脱敏',
      summaryEn: 'Identify carrier or apply privacy masking',
      payload: { single: text },
    })
  } else if (/^\d{17}[\dXx]$/.test(text) && validateCnIdCard(text).valid) {
    matches.push({
      toolId: 'id-mask-validator',
      badgeZh: '身份证号',
      badgeEn: 'CN ID Card',
      summaryZh: 'GB 11643 校验通过，解析出生日期/性别/籍贯',
      summaryEn: 'Valid GB 11643 ID — inspect birthday, age & region',
      payload: { single: text },
    })
  } else if (text.length === 18 && validateUscc(text).valid) {
    matches.push({
      toolId: 'id-mask-validator',
      badgeZh: '企业税号 / 信用代码',
      badgeEn: 'USCC Tax ID',
      summaryZh: 'GB 32100 校验通过，解析登记部门与地区',
      summaryEn: 'Valid GB 32100 code — inspect registry & region',
      payload: { single: text },
    })
  } else if (
    text.includes('\n') &&
    (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(text) || /(?<!\d)\d{17}[\dXx](?!\d)/.test(text))
  ) {
    matches.push({
      toolId: 'id-mask-validator',
      badgeZh: '含敏感信息文本',
      badgeEn: 'Sensitive Text',
      summaryZh: '检测到手机号/证件号，一键批量脱敏防泄露',
      summaryEn: 'Detected phone/ID numbers — batch mask locally',
      payload: { text },
    })
  }

  // 9. Financial Amount -> RMB Uppercase
  if (
    /^[¥￥]?-?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$/.test(text) ||
    /^[¥￥]?-?\d+(?:\.\d{1,2})$/.test(text)
  ) {
    matches.push({
      toolId: 'rmb-uppercase',
      badgeZh: '财务金额',
      badgeEn: 'Currency Amount',
      summaryZh: '转为规范人民币大写（开票 / 合同 / 报销）',
      summaryEn: 'Convert to formal Chinese RMB uppercase & thousands format',
      payload: { amount: text },
    })
  }

  // 10. CSV / TSV multi-line table
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length >= 2) {
    const firstTabs = (lines[0].match(/\t/g) || []).length
    const firstCommas = (lines[0].match(/,/g) || []).length
    if (
      (firstTabs >= 1 && lines[1].includes('\t')) ||
      (firstCommas >= 2 && lines[1].includes(','))
    ) {
      matches.push({
        toolId: 'csv-table-tool',
        badgeZh: firstTabs >= 1 ? 'Excel 表格数据' : 'CSV 表格数据',
        badgeEn: firstTabs >= 1 ? 'Excel / TSV Table' : 'CSV Table',
        summaryZh: `检测到 ${lines.length} 行表格，支持去重、转置、列提取与转 JSON`,
        summaryEn: `Detected ${lines.length} rows — dedupe, transpose, pick columns & export`,
        payload: { input: text },
      })
    }
  }

  // 11. Base64
  if (matches.length === 0) {
    const decoded = tryDecodeBase64Utf8(text)
    if (decoded) {
      matches.push({
        toolId: 'base64-codec',
        badgeZh: 'Base64 编码',
        badgeEn: 'Base64 String',
        summaryZh: `可解码为：${decoded.slice(0, 48)}${decoded.length > 48 ? '…' : ''}`,
        summaryEn: `Decodes to: ${decoded.slice(0, 48)}${decoded.length > 48 ? '…' : ''}`,
        payload: { input: text, mode: 'decode' },
      })
    }
  }

  return matches
}
