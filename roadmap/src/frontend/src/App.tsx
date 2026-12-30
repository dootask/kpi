import { useMemo } from 'react'
import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { PublicPortalPage } from '@/pages/PublicPortalPage'
import { WorkbenchPage } from '@/pages/WorkbenchPage'

function resolveRoute(pathname: string): { kind: 'public'; slug: string } | { kind: 'workbench' } {
  const clean = pathname
    .replace(/^\/apps\/roadmap/, '')
    .replace(/\/+$/, '') || '/'
  if (clean === '/public') {
    return { kind: 'public', slug: 'public' }
  }
  const m = clean.match(/^\/p\/([^/]+)$/)
  if (m) {
    return { kind: 'public', slug: decodeURIComponent(m[1]) }
  }
  return { kind: 'workbench' }
}

function AppShell() {
  const host = useHost()
  const route = useMemo(
    () =>
      typeof window !== 'undefined'
        ? resolveRoute(window.location.pathname)
        : { kind: 'workbench' as const },
    [],
  )

  return (
    <>
      {route.kind === 'public' ? (
        <PublicPortalPage slug={route.slug} />
      ) : (
        <WorkbenchPage />
      )}
      <Toaster
        position="top-center"
        theme={host.theme}
        toastOptions={{
          style: {
            background: 'var(--overlay)',
            color: 'var(--text)',
            border: '1px solid var(--separator)',
            boxShadow: 'var(--overlay-shadow)',
          },
        }}
      />
    </>
  )
}

export function App() {
  const isPublic = useMemo(() => {
    if (typeof window === 'undefined') return false
    return resolveRoute(window.location.pathname).kind === 'public'
  }, [])

  return (
    <LocaleProvider>
      <HostProvider skipHostConnect={isPublic}>
        <AppShell />
      </HostProvider>
    </LocaleProvider>
  )
}
