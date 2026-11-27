"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import axios from "axios"
import { authApi, type AuthUser } from "@/lib/api"

interface AuthContextType {
  user: AuthUser | null
  userId: number | null
  loading: boolean
  /** 进不来的原因（不在 DooTask 里打开、已离职等），有值时整页显示它 */
  error: string | null
  isAuthenticated: boolean
  refreshUser: () => Promise<void>

  isHR: boolean
  /** 担任某个部门的负责人或部门管理员 */
  isManager: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

function describeError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return "请从 DooTask 打开绩效考核"
    const message = error.response?.data?.error
    if (typeof message === "string" && message) return message
  }
  return error instanceof Error ? error.message : String(error)
}

// 身份只认 DooTask 应用令牌（见 lib/api），这里只取一次当前用户
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshUser = useCallback(async () => {
    try {
      const response = await authApi.getCurrentUser()
      setUser(response.data)
      setError(null)
    } catch (err) {
      setUser(null)
      setError(describeError(err))
    }
  }, [])

  useEffect(() => {
    refreshUser().finally(() => setLoading(false))
  }, [refreshUser])

  const value: AuthContextType = {
    user,
    userId: user?.id ?? null,
    loading,
    error,
    isAuthenticated: !!user,
    refreshUser,

    isHR: user?.role === "hr",
    isManager: (user?.managed_department_ids.length ?? 0) > 0,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}
