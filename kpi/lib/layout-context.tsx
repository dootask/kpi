"use client"

import { createContext, useContext, useState } from "react"
import ProtectedRoute from "@/components/protected-route"
import { AppTopBar } from "@/components/sidebar"

interface LayoutContextType {
  headerActionEl: HTMLDivElement | null
}

const LayoutContext = createContext<LayoutContextType | undefined>(undefined)

export function LayoutProvider({ children }: { children: React.ReactNode }) {
  const [headerActionEl, setHeaderActionEl] = useState<HTMLDivElement | null>(null)

  return (
    <LayoutContext.Provider value={{ headerActionEl }}>
      <ProtectedRoute>
        <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--canvas)] text-[var(--text)]">
          {/* 通透无底边顶栏 + 桌面/移动端分段胶囊导航 */}
          <AppTopBar actionSlotRef={setHeaderActionEl} />

          {/* 主内容全宽容器：移动端 pt-0，桌面端 md:pt-4 */}
          <main className="kpi-safe-bottom flex-1 min-w-0 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
            <div className="w-full">{children}</div>
          </main>
        </div>
      </ProtectedRoute>
    </LayoutContext.Provider>
  )
}

export function useLayoutContext() {
  const context = useContext(LayoutContext)
  if (context === undefined) {
    throw new Error("useLayoutContext must be used within a LayoutProvider")
  }
  return context
}
