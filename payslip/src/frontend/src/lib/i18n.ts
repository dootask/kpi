import { useMemo, useSyncExternalStore } from 'react'
import type { Locale } from 'date-fns'
import {
  de,
  enUS,
  fr,
  id,
  ja,
  ko,
  ru,
  zhCN,
  zhTW,
} from 'date-fns/locale'
import { DICT } from '#/lib/i18n-dict'

// 轻量界面国际化（中/英双语）。
// 语言：首屏由 URL ?lang 决定，握手后及 DooTask 切换语言时跟随 @dootask/tools 的语言，缺省中文。
// 判定规则（产品约定）：lang 含 "zh"（含繁体 zh-CHT）→ 简体中文；否则英文。实际只两套文案：zh / en。
// data-lang 仍存完整 DooTask 语言码（用于 date-fns / Intl 的日期本地化），UI 文案经 uiLang() 折叠为 zh|en。

export type Lang =
  | 'zh'
  | 'zh-CHT'
  | 'en'
  | 'ko'
  | 'ja'
  | 'de'
  | 'fr'
  | 'id'
  | 'ru'

/** UI 文案语言：只有中文与英文两套。 */
export type UiLang = 'zh' | 'en'

const DEFAULT_LANG: Lang = 'zh'

// DooTask 语言码 → date-fns Locale（用于 react-day-picker 日历的月/星期名本地化）。
const DATE_FNS: Record<Lang, Locale> = {
  zh: zhCN,
  'zh-CHT': zhTW,
  en: enUS,
  ko,
  ja,
  de,
  fr,
  id,
  ru,
}

// DooTask 语言码 → BCP-47（用于 Intl.DateTimeFormat 生成月份名/年份等）。
const INTL: Record<Lang, string> = {
  zh: 'zh-CN',
  'zh-CHT': 'zh-TW',
  en: 'en-US',
  ko: 'ko',
  ja: 'ja',
  de: 'de',
  fr: 'fr',
  id: 'id',
  ru: 'ru',
}

/** 当前界面语言（完整 DooTask 码）：读首屏/握手写入的 <html data-lang>，缺省中文。 */
export function currentLang(): Lang {
  if (typeof document !== 'undefined') {
    const l = document.documentElement.getAttribute('data-lang')
    if (l && l in DATE_FNS) return l as Lang
  }
  return DEFAULT_LANG
}

/**
 * 折叠为 UI 两套文案语言（产品规则）：data-lang 含 "zh"（含繁体）→ zh，其它任何语言码 → en；
 * 缺省（服务端无 document / 未设）→ zh。直接读原始 data-lang，不经 DATE_FNS 校验，
 * 故未在 date-fns 映射内的非 zh 码（理论上 DooTask 不会下发）也按英文处理。
 */
export function uiLang(): UiLang {
  if (typeof document !== 'undefined') {
    const l = document.documentElement.getAttribute('data-lang')
    if (l) return l.startsWith('zh') ? 'zh' : 'en'
  }
  return 'zh'
}

/** 二选一便捷取词：按当前 UI 语言返回 zh 或 en 值（用于不进字典的少量动态文案）。 */
export function pick<T>(zh: T, en: T): T {
  return uiLang() === 'zh' ? zh : en
}

// ---- 语言变更订阅（供 useT 在握手改语言后触发组件重渲染）----
let version = 0
const listeners = new Set<() => void>()
function emit(): void {
  version += 1
  for (const l of listeners) l()
}
function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
// 客户端快照：用「版本号|语言」字符串，语言变化即触发更新；SSR/水合统一返回默认 zh，避免首屏文本水合不匹配。
function getSnapshot(): string {
  return `${version}|${uiLang()}`
}
function getServerSnapshot(): string {
  return `0|zh`
}

/** 写入界面语言：握手后及 DooTask 切换语言时调用（首屏由 URL ?lang 先行写入）。 */
export function setLang(lang: string): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (lang in DATE_FNS) {
    root.setAttribute('data-lang', lang)
    emit()
  }
}

/** 当前语言对应的 date-fns Locale（供 react-day-picker 的 locale 属性）。 */
export function dateFnsLocale(): Locale {
  return DATE_FNS[currentLang()]
}

/** 当前语言对应的 BCP-47（供 Intl.DateTimeFormat）。 */
export function intlLocale(): string {
  return INTL[currentLang()]
}

// ---- 取词 ----
function interpolate(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? String(vars[k]) : m,
  )
}

/** 据当前 UI 语言取词。未命中 key 返回 key 本身（便于开发期暴露缺失）。 */
export function t(key: string, vars?: Record<string, string | number>): string {
  return translate(key, uiLang(), vars)
}

/** 指定语言取词（hook 内部用，保证 SSR/水合一致）。 */
function translate(
  key: string,
  lang: UiLang,
  vars?: Record<string, string | number>,
): string {
  const entry = DICT[key]
  if (!entry) return key
  return interpolate(lang === 'zh' ? entry.zh : entry.en, vars)
}

/**
 * React hook：返回与当前语言绑定的取词器 t 与 lang。
 * 用 useSyncExternalStore：SSR/水合阶段统一用 getServerSnapshot（zh）渲染，
 * 与服务端 HTML 一致；水合后若客户端语言为 en，React 自动重渲染切到英文（无水合警告）。
 */
export function useT(): {
  t: (key: string, vars?: Record<string, string | number>) => string
  lang: UiLang
} {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const lang = (snap.split('|')[1] as UiLang) || 'zh'
  // t 必须按 lang 记忆化、保持引用稳定：很多组件把 t 放进 useEffect/useCallback 依赖数组
  // （如 index.tsx 的 loadAll/loadList），若每次渲染都新建 t，这些 effect 会每渲染重跑 →
  // 数据加载无限刷新循环（无论请求 200/429 都循环）。仅当语言切换时才更换 t。
  const t = useMemo(
    () =>
      (key: string, vars?: Record<string, string | number>): string =>
        translate(key, lang, vars),
    [lang],
  )
  return useMemo(() => ({ t, lang }), [t, lang])
}

// 日期/时间选择器内的少量 UI 文案（保持独立，date-picker 直接用 dt）。
const PICKER = {
  pickDate: { zh: '选择日期', en: 'Pick a date' },
  pickMonth: { zh: '选择月份', en: 'Pick a month' },
  time: { zh: '时间', en: 'Time' },
  confirm: { zh: '确定', en: 'OK' },
} as const

export function dt(key: keyof typeof PICKER): string {
  return PICKER[key][uiLang()]
}
