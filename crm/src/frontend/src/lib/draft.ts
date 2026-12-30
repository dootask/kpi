/**
 * 表单草稿：没提交的内容存在本机 localStorage，不走接口，断网也不丢。
 * - 按 DooTask 用户分开存（同一浏览器换帐号互不看见）；没连上 DooTask 时不存
 * - 输入停下 600ms 存一次；页面隐藏、关闭、组件卸载时马上存；改回初始值就删掉
 * - 30 天没动过的草稿打开页面时清掉
 */
import { useEffect, useRef, useState } from 'react'
import { useDooTask } from '#/lib/dootask'

const PREFIX = 'crm:draft:'
const SAVE_DELAY = 600
const MAX_AGE = 30 * 24 * 3600 * 1000

interface Stored {
  v: unknown
  t: number
}

function read(key: string): Stored | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const stored = JSON.parse(raw) as Stored
    return Date.now() - stored.t < MAX_AGE ? stored : null
  } catch {
    return null
  }
}

function write(key: string, json: string | null) {
  try {
    if (json === null) localStorage.removeItem(key)
    else localStorage.setItem(key, `{"t":${Date.now()},"v":${json}}`)
  } catch {
    /* 存储满或不可用时放弃，不影响填写 */
  }
}

let pruned = false

/** 清掉过期和读不出来的草稿，每次打开页面做一次 */
function prune() {
  if (pruned) return
  pruned = true
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) =>
      localStorage.key(i),
    )
    keys.forEach((key) => {
      if (key?.startsWith(PREFIX) && !read(key)) localStorage.removeItem(key)
    })
  } catch {
    /* 忽略 */
  }
}

export interface Draft {
  /** 这次打开时填回了草稿（用来显示「已恢复」提示） */
  restored: boolean
  /** 提交成功后调用：删掉草稿，之后的改动不再存 */
  discard: () => void
}

/**
 * 给一份表单值接上草稿。
 * @param name 草稿名（如 `customer:new`），数据没载入时传 null
 * @param value 当前值
 * @param pristine 初始值：和它一样时不算草稿
 * @param onRestore 有草稿时调用一次，调用方把它合并进表单
 */
export function useDraft<T>(
  name: string | null,
  value: T,
  pristine: T,
  onRestore: (saved: T) => void,
): Draft {
  const { user } = useDooTask()
  const key = name && user ? `${PREFIX}${user.userid}:${name}` : null
  const [restored, setRestored] = useState(false)
  const json = JSON.stringify(value)
  const pristineJson = JSON.stringify(pristine)
  /** 已提交：不再存 */
  const done = useRef(false)
  /** 刚填回草稿的这一轮表单还是初始值，跳过这一次保存，免得把草稿删掉 */
  const hydrating = useRef(false)
  /** 改了还没存的一份（连同草稿名），停下、页面隐藏、卸载时写入 */
  const pending = useRef<{ key: string; json: string | null } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const restoreRef = useRef(onRestore)
  restoreRef.current = onRestore
  const pristineRef = useRef(pristineJson)
  pristineRef.current = pristineJson

  const flush = () => {
    clearTimeout(timer.current)
    if (pending.current) write(pending.current.key, pending.current.json)
    pending.current = null
  }

  // 换了草稿（打开另一张表单）：读出来填回
  useEffect(() => {
    done.current = false
    setRestored(false)
    if (!key) return
    prune()
    const saved = read(key)
    if (saved && JSON.stringify(saved.v) !== pristineRef.current) {
      hydrating.current = true
      setRestored(true)
      restoreRef.current(saved.v as T)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      hydrating.current = false
      flush()
    }
  }, [key])

  // 值变了：记下来，停下一会再存
  useEffect(() => {
    if (!key || done.current) return
    if (hydrating.current) {
      hydrating.current = false
      return
    }
    pending.current = { key, json: json === pristineJson ? null : json }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY)
  }, [key, json, pristineJson])

  // 清空后不再显示「已恢复」
  useEffect(() => {
    if (restored && json === pristineJson) setRestored(false)
  }, [restored, json, pristineJson])

  return {
    restored,
    discard: () => {
      clearTimeout(timer.current)
      pending.current = null
      done.current = true
      if (key) write(key, null)
    },
  }
}
