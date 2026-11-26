"use client"

import { createContext, useContext, useState } from "react"
import { usePathname } from "next/navigation"
import ProtectedRoute from "@/components/protected-route"
import { MobileHeader } from "@/components/sidebar"
import { Sidebar } from "@/components/sidebar"

interface LayoutContextType {
  isMobileMenuOpen: boolean
  setIsMobileMenuOpen: (isOpen: boolean) => void
}

const LayoutContext = createContext<LayoutContextType | undefined>(undefined)

export function LayoutProvider({ children }: { children: React.ReactNode }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const pathname = usePathname()
  const isAuthPage = pathname.startsWith("/auth")

  if (isAuthPage) {
    // 认证页面布局（不需要侧边栏）
    return <ProtectedRoute requireAuth={false}>{children}</ProtectedRoute>
  }

  // 主要应用程序布局（需要认证）
  return (
    <ProtectedRoute requireAuth={true}>
      <div className="h-screen flex flex-col lg:flex-row overflow-hidden">
        {/* 移动端头部 */}
        <MobileHeader onMenuClick={() => setIsMobileMenuOpen(true)} />

        {/* 侧边栏 */}
        <Sidebar isMobileMenuOpen={isMobileMenuOpen} setIsMobileMenuOpen={setIsMobileMenuOpen} />

        {/* 主内容区域 */}
        {/* 主内容区：左右边距跟胶囊走，电脑上首行和胶囊同一条中线（app/globals.css 的 .app-main） */}
        <main className="flex-1 min-w-0 overflow-y-auto pb-[var(--safe-area-bottom)]">
          <div className="app-main pb-6 max-lg:pt-2">
            <div className="max-w-7xl mx-auto">{children}</div>
          </div>
        </main>
      </div>
    </ProtectedRoute>
  )
}

export function useLayoutContext() {
  const context = useContext(LayoutContext)
  if (context === undefined) {
    throw new Error("useLayoutContext must be used within an LayoutProvider")
  }
  return context
}
