"use client"

import { getPresentation, getTheme, onNativeBack, onPresentationChange, onThemeChange } from "@dootask/tools"
import type { Theme } from "@dootask/tools"
import { useEffect } from "react"
import { hosted } from "./dootask"
import { connectBackLayers } from "./back-intercept"
import { connectHostLayout } from "./host-layout"

// 在 DooTask 里时主题由 DooTask 决定（首屏来自地址参数 theme，见 middleware），之后跟随它实时切换。
function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.remove("light", "dark")
  root.classList.add(theme)
  root.setAttribute("data-theme", theme)
  root.setAttribute("disable-auto-theme", theme)
  root.style.colorScheme = theme
}

// 跟随 DooTask 的外观和系统交互（身份走应用令牌，见 lib/api）
export function DootaskProvider({ children }: { children: React.ReactNode }) {
  // 主题、安全区、胶囊位置跟随 DooTask（lib/host-layout）；开着弹层时返回键、侧滑、Esc 先关弹层（lib/back-intercept）
  useEffect(() => {
    let cancelled = false
    const offs: Array<() => void> = []
    ;(async () => {
      if (!(await hosted()) || cancelled) return
      try {
        const [theme, offLayout] = await Promise.all([getTheme(), connectHostLayout()])
        if (cancelled) return offLayout()
        offs.push(offLayout)
        applyTheme(theme)
        offs.push(onThemeChange(applyTheme), connectBackLayers({ onNativeBack, onPresentationChange, getPresentation }))
      } catch {
        // 取不到时保持首屏主题和 CSS 默认安全区
      }
    })()
    return () => {
      cancelled = true
      for (const off of offs) off()
    }
  }, [])

  return <>{children}</>
}
