import type { FormField, PageJumpRule } from '@/lib/types'
import { isFieldVisible } from '@/lib/validation'

export const FIRST_PAGE_ID = '__first__'
export const SUBMIT_PAGE_TARGET = '__submit__'

export interface FormPage {
  /** 稳定页标识：若由 page_break 开启则为该分页符的 field.id，否则为 '__first__' */
  id: string
  /** 0-based 页索引 */
  index: number
  /** 页标题（来自开启该页的 page_break.title） */
  title: string
  /** 页说明（来自开启该页的 page_break.description） */
  description: string
  /** 开启该页的 page_break（首页无前置分页符时为 null） */
  startBreakField: FormField | null
  /** 结束该页（进入下一页前）的 page_break（末页为 null） */
  endBreakField: FormField | null
  /** 本页包含的题目（不含 page_break） */
  fields: Array<FormField>
}

export type NextPageResolution =
  | { action: 'goto'; pageIndex: number }
  | { action: 'submit' }

/**
 * 将表单字段按 `page_break` 切分为有序页面数组。
 * - 若表单不含 `page_break`，返回仅含 1 页的数组（保持单页模式零侵入）。
 * - 若首项本身是 `page_break`，直接将其作为第 1 页的页头，避免产生空白首页。
 */
export function splitFormIntoPages(fields: Array<FormField>): Array<FormPage> {
  const hasBreak = fields.some((f) => f.type === 'page_break')
  if (!hasBreak) {
    return [
      {
        id: FIRST_PAGE_ID,
        index: 0,
        title: '',
        description: '',
        startBreakField: null,
        endBreakField: null,
        fields: [...fields],
      },
    ]
  }

  const pages: Array<FormPage> = []
  let current: FormPage | null = null

  for (const field of fields) {
    if (field.type === 'page_break') {
      if (current === null) {
        current = {
          id: field.id,
          index: 0,
          title: field.title,
          description: field.description ?? '',
          startBreakField: field,
          endBreakField: null,
          fields: [],
        }
      } else {
        current.endBreakField = field
        pages.push(current)
        current = {
          id: field.id,
          index: pages.length,
          title: field.title,
          description: field.description ?? '',
          startBreakField: field,
          endBreakField: null,
          fields: [],
        }
      }
    } else {
      if (current === null) {
        current = {
          id: FIRST_PAGE_ID,
          index: 0,
          title: '',
          description: '',
          startBreakField: null,
          endBreakField: null,
          fields: [],
        }
      }
      current.fields.push(field)
    }
  }

  if (current !== null) {
    pages.push(current)
  }

  return pages.map((p, idx) => ({ ...p, index: idx }))
}

/** 返回某页在当前答案下的可见题目（保留可见的 section） */
export function getVisiblePageFields(
  page: FormPage,
  answers: Record<string, unknown>,
  allFields: Array<FormField>,
): Array<FormField> {
  return page.fields.filter((f) => isFieldVisible(f, answers, allFields))
}

/**
 * 判断某页在当前答案下是否应自动跳过：
 * - 页面本身没有任何题目；或
 * - 页面内所有题目均被条件逻辑隐藏（若页面包含交互题但全部交互题都被隐藏，也视为空页跳过）。
 */
export function isPageEffectivelyEmpty(
  page: FormPage,
  answers: Record<string, unknown>,
  allFields: Array<FormField>,
): boolean {
  if (page.fields.length === 0) return true
  const visible = getVisiblePageFields(page, answers, allFields)
  if (visible.length === 0) return true
  const hasInteractiveInDef = page.fields.some((f) => f.type !== 'section')
  if (hasInteractiveInDef) {
    return !visible.some((f) => f.type !== 'section')
  }
  return false
}

/** 评估分页跳转规则是否命中当前答案 */
export function evaluatePageJumpRule(
  rule: PageJumpRule | null | undefined,
  answers: Record<string, unknown>,
): boolean {
  if (!rule || !rule.fieldId || !rule.targetPageId) return false
  const raw = answers[rule.fieldId]
  const isEmpty =
    raw === undefined ||
    raw === null ||
    (typeof raw === 'string' && raw.trim() === '') ||
    (Array.isArray(raw) && raw.length === 0)
  if (isEmpty) return false

  const target = rule.value ?? ''
  if (rule.operator === 'equals') {
    if (Array.isArray(raw)) return raw.map(String).includes(target)
    return String(raw) === target
  }
  if (rule.operator === 'not_equals') {
    if (Array.isArray(raw)) return !raw.map(String).includes(target)
    return String(raw) !== target
  }
  if (rule.operator === 'includes') {
    if (Array.isArray(raw)) return raw.map(String).includes(target)
    return String(raw).includes(target)
  }
  return false
}

/** 从 startIndex 起向后寻找第一页非空页索引；若后续全为空页则返回 -1 */
export function findNextNonEmptyPageIndex(
  pages: Array<FormPage>,
  startIndex: number,
  answers: Record<string, unknown>,
  allFields: Array<FormField>,
): number {
  for (let i = Math.max(0, startIndex); i < pages.length; i++) {
    if (!isPageEffectivelyEmpty(pages[i], answers, allFields)) {
      return i
    }
  }
  return -1
}

/**
 * 解析在 currentIndex 页点击「下一步」后的去向：
 * 1. 先检查当前页末尾分页符上的 `pageJump` 条件跳转规则；
 * 2. 若命中且目标为 `'__submit__'`，直接返回 `{ action: 'submit' }`；
 * 3. 若命中且目标为后续某页，则从该目标页起寻找首个非空页；
 * 4. 否则按默认顺序从 `currentIndex + 1` 起寻找首个非空页；
 * 5. 若后续无任何非空页，返回 `{ action: 'submit' }`。
 */
export function resolveNextPage(
  pages: Array<FormPage>,
  currentIndex: number,
  answers: Record<string, unknown>,
  allFields: Array<FormField>,
): NextPageResolution {
  const current = pages[currentIndex]
  if (!current) return { action: 'submit' }

  const jumpRule = current.endBreakField?.pageJump
  if (jumpRule && evaluatePageJumpRule(jumpRule, answers)) {
    if (jumpRule.targetPageId === SUBMIT_PAGE_TARGET) {
      return { action: 'submit' }
    }
    const targetIdx = pages.findIndex((p) => p.id === jumpRule.targetPageId)
    if (targetIdx > currentIndex) {
      const nextValid = findNextNonEmptyPageIndex(
        pages,
        targetIdx,
        answers,
        allFields,
      )
      return nextValid >= 0
        ? { action: 'goto', pageIndex: nextValid }
        : { action: 'submit' }
    }
  }

  const nextValid = findNextNonEmptyPageIndex(
    pages,
    currentIndex + 1,
    answers,
    allFields,
  )
  return nextValid >= 0
    ? { action: 'goto', pageIndex: nextValid }
    : { action: 'submit' }
}

/** 回退历史页栈，返回新的栈与当前页索引 */
export function popPageHistory(historyStack: Array<number>): {
  stack: Array<number>
  currentIndex: number
} {
  if (historyStack.length <= 1) {
    return {
      stack: historyStack.length === 1 ? historyStack : [0],
      currentIndex: historyStack[0] ?? 0,
    }
  }
  const next = historyStack.slice(0, -1)
  return {
    stack: next,
    currentIndex: next[next.length - 1],
  }
}

/** 统计当前页之前已出现过的可见交互题数量，用于连续题号展示 */
export function countPriorVisibleQuestions(
  pages: Array<FormPage>,
  currentIndex: number,
  answers: Record<string, unknown>,
  allFields: Array<FormField>,
): number {
  let count = 0
  for (let i = 0; i < currentIndex && i < pages.length; i++) {
    for (const f of pages[i].fields) {
      if (f.type !== 'section' && f.type !== 'page_break' && isFieldVisible(f, answers, allFields)) {
        count += 1
      }
    }
  }
  return count
}

/**
 * 根据当前答案沿着分页跳转路径（含空页自动跳过）收集实际需要校验与提交的题目列表。
 * 单页表单直接原样返回，零额外开销。
 */
export function getActiveFormFields(
  fields: Array<FormField>,
  answers: Record<string, unknown>,
): Array<FormField> {
  if (!fields.some((f) => f.type === 'page_break')) {
    return fields
  }
  const pages = splitFormIntoPages(fields)
  const firstIdx = findNextNonEmptyPageIndex(pages, 0, answers, fields)
  if (firstIdx < 0) return []

  const active: Array<FormField> = []
  const visited = new Set<number>()
  let idx = firstIdx
  while (idx >= 0 && idx < pages.length && !visited.has(idx)) {
    visited.add(idx)
    active.push(...pages[idx].fields)
    const next = resolveNextPage(pages, idx, answers, fields)
    if (next.action === 'submit') break
    idx = next.pageIndex
  }
  return active
}
