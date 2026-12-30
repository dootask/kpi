import { uiLang } from '#/lib/i18n'
import type { UiLang } from '#/lib/i18n'

// 金额一律以「分」整数存储与计算，仅展示层 ÷100 格式化为「元」。

/** 元（可为字符串/数字，支持小数）→ 分（四舍五入取整）。非法输入视为 0。 */
export function yuanToCents(yuan: number | string): number {
  const n = typeof yuan === 'string' ? Number(yuan.trim()) : yuan
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

/** 分 → 元（number，可能含小数）。用于把库里的分回填到「元」输入框。 */
export function centsToYuan(cents: number): number {
  const n = Number.isFinite(cents) ? cents : 0
  return n / 100
}

// 金额格式化：接收「分」整数 → 展示「¥元」（千分位，两位小数）。
// 币种恒为人民币（¥），仅数字分组随语言；lang 缺省取当前界面语言（服务端需显式传入）。
export function formatMoney(cents: number, lang: UiLang = uiLang()): string {
  const yuan = centsToYuan(cents)
  return `¥${yuan.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

// 月份 YYYY-MM → zh: "2026 年 6 月"；en: "June 2026"。lang 缺省取当前界面语言。
export function formatPeriod(period: string, lang: UiLang = uiLang()): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period)
  if (!m) return period
  if (lang === 'zh') return `${m[1]} 年 ${Number(m[2])} 月`
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(Number(m[1]), Number(m[2]) - 1, 1))
}

// 当前月份 YYYY-MM（表单默认值）。
export function currentPeriod(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${d.getFullYear()}-${mm}`
}

// ---- 定时发放时间在「UTC 存储」与「本地展示/输入」之间转换 ----

// 把数据库里的 UTC 时间字符串（'YYYY-MM-DD HH:MM:SS'）解析为本地 Date。
// SQLite 存的是 UTC 墙钟时间，无时区标识，故补 'T' 与 'Z' 让 Date 按 UTC 解析。
function parseDbUtc(utc: string): Date | null {
  const iso = utc.includes('T') ? utc : utc.replace(' ', 'T')
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

// UTC 存储时间 → 本地可读展示（如 2026/06/26 18:00）。无值/非法返回 '—'。
export function formatDateTime(utc: string | null): string {
  if (!utc) return '—'
  const d = parseDbUtc(utc)
  if (!d) return utc
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(
    d.getHours(),
  )}:${p(d.getMinutes())}`
}

// UTC 存储时间 → datetime-local 输入框值（本地 'YYYY-MM-DDTHH:mm'）。无值返回 ''。
export function utcToLocalInput(utc: string | null): string {
  if (!utc) return ''
  const d = parseDbUtc(utc)
  if (!d) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
    d.getHours(),
  )}:${p(d.getMinutes())}`
}

// datetime-local 输入值（本地时间）→ ISO 字符串（UTC）供提交；空/非法返回 null。
export function localInputToISO(local: string): string | null {
  const v = local.trim()
  if (!v) return null
  const d = new Date(v) // datetime-local 无时区，按本地时间解析
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// 当前浏览器时区的 GMT 偏移标签，如 'GMT+8' / 'GMT+5:30' / 'GMT-3'（B8：定时发放时区透明）。
export function localTimeZoneLabel(): string {
  // getTimezoneOffset 返回「本地比 UTC 慢多少分钟」，取负得到 GMT 偏移分钟数。
  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMin)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `GMT${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

// 把 datetime-local 本地值回显为可读的「YYYY-MM-DD HH:mm」（本地时区）；空/非法返回 null。
export function describeLocalSchedule(local: string): string | null {
  const v = local.trim()
  if (!v) return null
  const d = new Date(v) // datetime-local 无时区，按本地时间解析
  if (Number.isNaN(d.getTime())) return null
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(
    d.getHours(),
  )}:${p(d.getMinutes())}`
}

// 默认定时发放时间：当天此刻 + 1 小时，取整到分（datetime-local 初始值）。
export function defaultScheduleInput(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
    d.getHours(),
  )}:${p(d.getMinutes())}`
}
