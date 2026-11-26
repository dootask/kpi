"use client"

import {
  getAppToken,
  getCapsuleRect,
  getPresentation,
  getSafeArea,
  getTheme,
  getUserInfo,
  onCapsuleChange,
  onNativeBack,
  onPresentationChange,
  onSafeAreaChange,
  onThemeChange,
} from "@dootask/tools"
import type { Rect, SafeArea, Theme, UserInfo } from "@dootask/tools"
import { createContext, useContext, useEffect, useState } from "react"
import { authApi, settingsApi } from "./api"
import { hosted } from "./dootask"
import { connectBackLayers } from "./back-intercept"
import { getCapsuleReserve, setCapsuleBottom, setSafeInsets } from "./safe-area"

interface DootaskContextType {
  loading: boolean
  error: string | null
  isDootask: boolean
  dooTaskUser: UserInfo | null
}

const DootaskContext = createContext<DootaskContextType | undefined>(undefined)

// 在 DooTask 里时主题由 DooTask 决定（首屏来自地址参数 theme，见 middleware），之后跟随它实时切换。
function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.remove("light", "dark")
  root.classList.add(theme)
  root.setAttribute("data-theme", theme)
  root.setAttribute("disable-auto-theme", theme)
}

// 安全区（px，桌面为 0）：写 CSS 变量供布局让位，并镜像给浮层 collisionPadding（见 lib/safe-area）
function applySafeArea(area: SafeArea) {
  const top = Math.max(0, Number(area.top) || 0)
  const bottom = Math.max(0, Number(area.bottom) || 0)
  const root = document.documentElement.style
  root.setProperty("--safe-area-top", `${top}px`)
  root.setProperty("--safe-area-bottom", `${bottom}px`)
  setSafeInsets({ top, bottom })
  root.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
}

/** 内容和胶囊之间留的距离 */
const CAPSULE_GAP = 12

// 胶囊位置（--capsule-top 含安全区）：顶栏、页面首行据此和胶囊同一条中线、右边让开（app/globals.css）。
// 没有胶囊（独立打开）时去掉变量，按 globals.css 的默认值排。
function applyCapsule(rect: Rect) {
  const root = document.documentElement.style
  const vars = {
    "--capsule-top": rect.top,
    "--capsule-height": rect.height,
    "--capsule-right": rect.right,
    "--capsule-inset": rect.right + rect.width + CAPSULE_GAP,
  }
  for (const [name, value] of Object.entries(vars)) {
    if (rect.width > 0) root.setProperty(name, `${value}px`)
    else root.removeProperty(name)
  }
  setCapsuleBottom(rect.width > 0 ? rect.top + rect.height : 0)
  root.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
}

export function DootaskProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDootask, setIsDootask] = useState(false)
  const [dooTaskUser, setDooTaskUser] = useState<UserInfo | null>(null)

  // 主题、安全区、胶囊位置跟随 DooTask；开着弹层时返回键、侧滑、Esc 先关弹层（lib/back-intercept）
  useEffect(() => {
    let cancelled = false
    const offs: Array<() => void> = []
    ;(async () => {
      if (!(await hosted()) || cancelled) return
      try {
        const [theme, area, capsule] = await Promise.all([getTheme(), getSafeArea(), getCapsuleRect()])
        if (cancelled) return
        applyTheme(theme)
        applySafeArea(area)
        applyCapsule(capsule)
        offs.push(
          onThemeChange(applyTheme),
          onSafeAreaChange(applySafeArea),
          onCapsuleChange(applyCapsule),
          connectBackLayers({ onNativeBack, onPresentationChange, getPresentation })
        )
      } catch {
        // 取不到时保持首屏主题和 CSS 默认安全区
      }
    })()
    return () => {
      cancelled = true
      for (const off of offs) off()
    }
  }, [])

  // 集成模式：用 DooTask 应用令牌换取 KPI 登录态
  useEffect(() => {
    const login = async () => {
      try {
        const response = await settingsApi.get()
        if (response.data.system_mode !== "integrated" || !(await hosted())) {
          return
        }

        const [user, token] = await Promise.all([getUserInfo(), getAppToken()])
        const loginResponse = await authApi.loginByDooTaskToken({ token })
        authApi.setAuth(loginResponse.token, loginResponse.user)

        setDooTaskUser(user)
        setIsDootask(true)
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error))
      } finally {
        setLoading(false)
      }
    }

    login()
  }, [])

  return (
    <DootaskContext.Provider
      value={{
        loading,
        error,
        isDootask,
        dooTaskUser,
      }}
    >
      {children}
    </DootaskContext.Provider>
  )
}

export function useDootaskContext() {
  const context = useContext(DootaskContext)
  if (context === undefined) {
    throw new Error("useDootaskContext must be used within an DootaskProvider")
  }
  return context
}
