import { useEffect, useState } from 'react'

/**
 * 响应式媒体查询 hook。SSR 安全：首屏返回 false，挂载后再读取真实匹配值。
 * 用于「桌面 Dialog / 移动 Drawer」等按视口切换的场景。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false)

  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])

  return matches
}

/** 是否桌面视口（>=768px）。移动端走 Drawer，桌面走 Dialog。 */
export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 768px)')
}
