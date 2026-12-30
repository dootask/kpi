"use client"

import { useTheme } from "@/lib/theme-context"
import { Toaster as Sonner, ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { actualTheme } = useTheme()

  return (
    <Sonner
      theme={actualTheme as ToasterProps["theme"]}
      className="toaster group"
      // 从安全区和胶囊下面开始，不被刘海、胶囊挡住
      offset={{ top: "calc(var(--overlay-top) + 24px)" }}
      mobileOffset={{ top: "calc(var(--overlay-top) + 16px)" }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
