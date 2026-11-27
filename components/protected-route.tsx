"use client"

import { useAuth } from "@/lib/auth-context"
import Loading from "./loading"
import { AlertCircle } from "lucide-react"
import { Button } from "./ui/button"

// 取到当前用户才渲染内容；取不到时说明原因（没有登录页，只能从 DooTask 进入）
export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, error } = useAuth()

  if (loading) {
    return <Loading delay={1000} />
  }

  if (error || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-fill px-6">
        <div className="text-center">
          <AlertCircle className="size-12 mx-auto mb-4 text-danger-text" />
          <h2 className="text-lg font-semibold mb-2">无法进入</h2>
          <p className="text-text-2 mb-4">{error || "未取得用户信息"}</p>
          <Button onClick={() => window.location.reload()}>刷新</Button>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
