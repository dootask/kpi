import { useEffect, useState } from 'react'
import { clientHubApi } from '@/lib/api'
import {
  applyThemeMode,
  initHostBridge,
  resolveLocale,
  type Locale,
} from '@/lib/dootask'
import { I18nProvider, setAppLocale } from '@/lib/i18n'
import { seedUsersCache } from '@/lib/use-users'
import type { AuthUser } from '@/lib/types'
import { FallbackToast } from '@/components/FallbackToast'
import { PublicPortalPage } from '@/pages/PublicPortalPage'
import { WorkbenchPage } from '@/pages/WorkbenchPage'

function extractPortalToken(pathname: string): string | null {
  const m = pathname.match(/(?:^|\/apps\/client-hub)\/p\/([^/?#]+)/)
  if (m && m[1]) {
    try {
      return decodeURIComponent(m[1])
    } catch {
      return m[1]
    }
  }
  return null
}

function AppContent() {
  const portalToken =
    typeof window !== 'undefined'
      ? extractPortalToken(window.location.pathname)
      : null

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [bridgeReady, setBridgeReady] = useState(Boolean(portalToken))

  useEffect(() => {
    if (portalToken) return

    let active = true
    let cleanup: (() => void) | null = null

    ;(async () => {
      const res = await initHostBridge({
        onTheme: (t) => applyThemeMode(t),
        onLocale: (l) => setAppLocale(l),
        onHostUser: (u) => {
          seedUsersCache([u])
        },
      })
      if (!active) {
        res.cleanup()
        return
      }
      cleanup = res.cleanup
      try {
        const me = await clientHubApi.getMe()
        if (active && me.user) {
          setCurrentUser(me.user)
          seedUsersCache([
            {
              userid: me.user.userid,
              nickname: me.user.nickname,
              email: me.user.email,
              avatar: me.user.userimg || undefined,
            },
          ])
        }
      } catch {
        // Standalone or unauthenticated preview
      } finally {
        if (active) setBridgeReady(true)
      }
    })()

    return () => {
      active = false
      cleanup?.()
    }
  }, [portalToken])

  if (portalToken) {
    return (
      <>
        <PublicPortalPage token={portalToken} />
        <FallbackToast />
      </>
    )
  }

  return (
    <>
      {bridgeReady ? (
        <WorkbenchPage currentUser={currentUser} />
      ) : (
        <div className="min-h-dvh bg-transparent" />
      )}
      <FallbackToast />
    </>
  )
}

export function App() {
  const initialLocale: Locale =
    typeof window !== 'undefined'
      ? resolveLocale(
          new URLSearchParams(window.location.search).get('lang') ??
            navigator.language,
        )
      : 'zh'

  return (
    <I18nProvider initialLocale={initialLocale}>
      <AppContent />
    </I18nProvider>
  )
}
