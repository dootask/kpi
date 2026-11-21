import { useEffect } from "react"
import { onNativeBack } from "@dootask/tools"
import { hosted } from "@/lib/dootask"

// 弹窗打开期间登记原生返回（移动端返回键 / 侧滑）：返回先关这个弹窗，不收起应用。
// 多个弹窗叠加时 SDK 按后进先出交给最上面的；弹窗全关后恢复默认。
// ESC 不在这里处理：焦点在页面里时 ESC 直接交给弹窗自己。
export function useInterceptBack(handler?: () => void) {
  useEffect(() => {
    if (!handler || typeof window === "undefined") return
    let off: (() => void) | null = null
    let cancelled = false
    void hosted().then(ok => {
      if (ok && !cancelled) off = onNativeBack(handler)
    })
    return () => {
      cancelled = true
      off?.()
    }
  }, [handler])
}
