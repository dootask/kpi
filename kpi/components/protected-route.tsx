"use client"

import { useAuth } from "@/lib/auth-context"
import Loading from "./loading"
import { Lock } from "lucide-react"
import { primaryCtaClass } from "./ui/controls"

// 取到当前用户才渲染内容；取不到时说明原因
export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, error } = useAuth()

  if (loading) {
    return <Loading delay={1000} />
  }

  if (error || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] px-4">
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger-text)]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-foreground">无法进入</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-text-2">{error || "未取得用户信息"}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={`${primaryCtaClass} mt-5 px-5`}
          >
            重新加载
          </button>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
