"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import type { DialogOkType } from "@dootask/tools"
import { Toaster } from "@/components/ui/sonner"
import { Badge } from "@/components/ui/badge"
import { alertAction, confirmAction } from "@/lib/dootask"
import { CheckCircle, Clock, Eye, FileText, Star } from "lucide-react"

export interface AlertProps {
  title?: string
  message?: string
  confirmText?: string
  cancelText?: string
  okType?: DialogOkType
}

interface AppContextType {
  isTouch: boolean
  Alert: (title: string | AlertProps, message?: string) => Promise<void>
  Confirm: (title: string | AlertProps, message?: string) => Promise<boolean>
  getStatusBadge: (status: string) => React.ReactNode
}

const AppContext = createContext<AppContextType | undefined>(undefined)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isTouch, setIsTouch] = useState(false)

  const Alert = useCallback(async (title: string | AlertProps, message?: string) => {
    const props: AlertProps = typeof title === "string" ? { title, message } : { message, ...title }
    await alertAction({
      title: props.title,
      content: props.message,
      okText: props.confirmText,
      okType: props.okType,
    })
  }, [])

  const Confirm = useCallback(async (title: string | AlertProps, message?: string) => {
    const props: AlertProps = typeof title === "string" ? { title, message } : { message, ...title }
    return confirmAction({
      title: props.title,
      content: props.message,
      okText: props.confirmText,
      cancelText: props.cancelText,
      okType: props.okType,
    })
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") {
      setIsTouch(false)
      return
    }
    setIsTouch("ontouchstart" in window || "ontouchend" in window)
  }, [])

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge variant="outline" className="text-warning-text bg-warning-soft">
            <Clock className="mr-1 h-3 w-3" />
            待自评
          </Badge>
        )
      case "self_evaluated":
        return (
          <Badge variant="outline" className="text-info-text bg-info-soft">
            <FileText className="mr-1 h-3 w-3" />
            待主管评估
          </Badge>
        )
      case "manager_evaluated":
        return (
          <Badge variant="outline" className="text-violet-text bg-violet-soft">
            <Eye className="mr-1 h-3 w-3" />
            待HR审核
          </Badge>
        )
      case "pending_confirm":
        return (
          <Badge variant="outline" className="text-danger-text bg-danger-soft">
            <Star className="mr-1 h-3 w-3" />
            待确认
          </Badge>
        )
      case "completed":
        return (
          <Badge variant="outline" className="text-primary-text bg-primary-soft">
            <CheckCircle className="mr-1 h-3 w-3" />
            已完成
          </Badge>
        )
      default:
        return <Badge variant="outline">未知状态</Badge>
    }
  }

  return (
    <AppContext.Provider
      value={{
        isTouch,
        Alert,
        Confirm,
        getStatusBadge,
      }}
    >
      {children}

      {/* 通知 */}
      <Toaster position="top-center" />
    </AppContext.Provider>
  )
}

export function useAppContext() {
  const context = useContext(AppContext)
  if (context === undefined) {
    throw new Error("useAppContext must be used within an AppProvider")
  }
  return context
}
