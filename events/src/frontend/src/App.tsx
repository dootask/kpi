import { useMemo } from 'react'
import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { CertificatePage } from '@/pages/CertificatePage'
import { CheckinWallPage } from '@/pages/CheckinWallPage'
import { PublicEventPage } from '@/pages/PublicEventPage'
import { PublicTicketPage } from '@/pages/PublicTicketPage'
import { WorkbenchPage } from '@/pages/WorkbenchPage'

type AppRoute =
  | { kind: 'public_event'; slug: string }
  | { kind: 'public_ticket'; code: string }
  | { kind: 'certificate'; code: string }
  | { kind: 'wall'; slug: string }
  | { kind: 'workbench' }

function resolveRoute(pathname: string): AppRoute {
  const clean =
    pathname.replace(/^\/apps\/events/, '').replace(/\/+$/, '') || '/'
  const mEvent = clean.match(/^\/p\/([^/]+)$/)
  if (mEvent) {
    return { kind: 'public_event', slug: decodeURIComponent(mEvent[1]) }
  }
  const mTicket = clean.match(/^\/ticket\/([^/]+)$/)
  if (mTicket) {
    return { kind: 'public_ticket', code: decodeURIComponent(mTicket[1]) }
  }
  const mCert = clean.match(/^\/certificate\/([^/]+)$/)
  if (mCert) {
    return { kind: 'certificate', code: decodeURIComponent(mCert[1]) }
  }
  const mWall = clean.match(/^\/wall\/([^/]+)$/)
  if (mWall) {
    return { kind: 'wall', slug: decodeURIComponent(mWall[1]) }
  }
  return { kind: 'workbench' }
}

function AppShell({ route }: { route: AppRoute }) {
  const host = useHost()

  return (
    <>
      {route.kind === 'public_event' ? (
        <PublicEventPage slug={route.slug} />
      ) : route.kind === 'public_ticket' ? (
        <PublicTicketPage code={route.code} />
      ) : route.kind === 'certificate' ? (
        <CertificatePage code={route.code} />
      ) : route.kind === 'wall' ? (
        <CheckinWallPage slug={route.slug} />
      ) : (
        <WorkbenchPage />
      )}
      <Toaster
        position="top-center"
        theme={route.kind === 'wall' ? 'dark' : host.theme}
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
  const route = useMemo<AppRoute>(() => {
    if (typeof window === 'undefined') return { kind: 'workbench' }
    return resolveRoute(window.location.pathname)
  }, [])

  const isPublic = route.kind !== 'workbench'

  return (
    <LocaleProvider>
      <HostProvider skipHostConnect={isPublic}>
        <AppShell route={route} />
      </HostProvider>
    </LocaleProvider>
  )
}
