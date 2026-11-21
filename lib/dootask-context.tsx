"use client"

import {
  getAppToken,
  getSafeArea,
  getTheme,
  getUserInfo,
  onSafeAreaChange,
  onThemeChange,
  type SafeArea,
  type Theme,
  type UserInfo,
} from "@dootask/tools"
import { createContext, useContext, useEffect, useState } from "react"
import { authApi, settingsApi } from "./api"
import { hosted } from "./dootask"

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

function applySafeArea(area: SafeArea) {
  const rootStyle = document.documentElement.style
  rootStyle.setProperty("--safe-area-top", `${area.top ?? 0}px`)
  rootStyle.setProperty("--safe-area-bottom", `${area.bottom ?? 0}px`)
}

export function DootaskProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isDootask, setIsDootask] = useState(false)
  const [dooTaskUser, setDooTaskUser] = useState<UserInfo | null>(null)

  // 主题、安全区跟随 DooTask
  useEffect(() => {
    let cancelled = false
    const offs: Array<() => void> = []
    ;(async () => {
      if (!(await hosted()) || cancelled) return
      try {
        const [theme, area] = await Promise.all([getTheme(), getSafeArea()])
        if (cancelled) return
        applyTheme(theme)
        applySafeArea(area)
        offs.push(onThemeChange(applyTheme), onSafeAreaChange(applySafeArea))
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
