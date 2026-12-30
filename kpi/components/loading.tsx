"use client"

import { cn } from "@/lib/utils"
import { Loader2 } from "lucide-react"
import { useEffect, useState } from "react"

interface LoadingProps {
  message?: string
  className?: string
  delay?: number
}

export default function Loading({ message = "正在加载...", className, delay = 0 }: LoadingProps) {
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (delay === 0) {
      setShow(true)
      return
    }
    const timer = setTimeout(() => setShow(true), delay)
    return () => clearTimeout(timer)
  }, [delay])

  if (!show) return null

  return (
    <div className={cn("flex min-h-screen items-center justify-center bg-[var(--canvas)]", className)}>
      <div className="flex flex-col items-center gap-3 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--brand)]" />
        <p className="text-xs text-text-2">{message}</p>
      </div>
    </div>
  )
}

export function LoadingInline({ message, className, delay = 0 }: LoadingProps) {
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (delay === 0) {
      setShow(true)
      return
    }
    const timer = setTimeout(() => setShow(true), delay)
    return () => clearTimeout(timer)
  }, [delay])

  if (!show) return null

  return (
    <div className={cn("flex items-center justify-center gap-2 text-xs text-text-2", className)}>
      <Loader2 className="h-4 w-4 animate-spin text-[var(--brand)]" />
      {message && <div>{message}</div>}
    </div>
  )
}
