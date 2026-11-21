import { useEffect } from "react"
import { onBeforeClose } from "@dootask/tools"
import { hosted } from "@/lib/dootask"

// DooTask 关闭窗口（移动端返回 / 滑动手势 / 关闭按钮）前先关掉最上层的弹窗。
// ESC 不在这里处理：焦点在页面里时 ESC 直接交给弹窗自己。
let interceptRegistered = false
const handlers: (() => void)[] = []

function ensureInterceptRegistration() {
  if (typeof window === "undefined" || interceptRegistered) {
    return
  }
  interceptRegistered = true
  void hosted().then(ok => {
    if (!ok) return
    onBeforeClose(() => {
      const handler = handlers.pop()
      if (!handler) return true
      handler()
      return false
    })
  })
}

export function useInterceptBack(handler?: () => void) {
  useEffect(() => {
    if (!handler) {
      return
    }

    ensureInterceptRegistration()
    handlers.push(handler)

    return () => {
      setTimeout(() => {
        const i = handlers.indexOf(handler)
        if (i >= 0) handlers.splice(i, 1)
      }, 100)
    }
  }, [handler])
}
