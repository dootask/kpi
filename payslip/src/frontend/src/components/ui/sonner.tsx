import * as React from 'react'
import { Toaster as Sonner } from 'sonner'
import type { ToasterProps } from 'sonner'

// 本项目主题以 <html> 的 light/dark class 管理（见 __root 的 THEME_INIT_SCRIPT 与 lib/dootask 同步逻辑）。
// 这里据此把当前主题透传给 sonner，并监听 class 变化保持同步。SSR 阶段不触碰 document。
function useHtmlTheme(): 'light' | 'dark' {
  const [theme, setTheme] = React.useState<'light' | 'dark'>('light')
  React.useEffect(() => {
    const root = document.documentElement
    const read = () =>
      setTheme(root.classList.contains('dark') ? 'dark' : 'light')
    read()
    const obs = new MutationObserver(read)
    obs.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])
  return theme
}

function Toaster({ ...props }: ToasterProps) {
  const theme = useHtmlTheme()
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      position="top-center"
      // 从安全区和胶囊下面开始，不被刘海、胶囊挡住
      offset={{
        top: 'calc(var(--safe-area-top) + var(--capsule-reserve) + 24px)',
      }}
      mobileOffset={{
        top: 'calc(var(--safe-area-top) + var(--capsule-reserve) + 16px)',
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
