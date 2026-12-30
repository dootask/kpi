import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { HelpdeskWorkbench } from '@/pages/HelpdeskWorkbench'
import '@/styles.css'

const PublicPortalPage = lazy(() =>
  import('@/pages/PublicPortalPage').then((m) => ({
    default: m.PublicPortalPage,
  })),
)

const PublicTrackPage = lazy(() =>
  import('@/pages/PublicTrackPage').then((m) => ({
    default: m.PublicTrackPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'portal' }
  | { kind: 'track'; token: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const trackMatch = pathname.match(
    /(?:^|\/apps\/helpdesk)\/track\/([^/?#]+)/,
  )
  if (trackMatch?.[1]) {
    return {
      kind: 'track',
      token: decodeURIComponent(trackMatch[1]),
    }
  }
  if (/(?:^|\/apps\/helpdesk)\/portal(?:\/|$)/.test(pathname)) {
    return { kind: 'portal' }
  }
  return { kind: 'workbench' }
}

function AppToaster() {
  const { theme } = useDooTask()
  return (
    <Toaster
      position="bottom-center"
      theme={theme}
      richColors
      toastOptions={{
        style: {
          marginBottom: 'var(--safe-area-bottom)',
        },
      }}
    />
  )
}

function RootApp() {
  const route = resolveRoute(window.location.pathname)
  const isPublicPage = route.kind !== 'workbench'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'portal' ? (
          <Suspense fallback={null}>
            <PublicPortalPage />
          </Suspense>
        ) : route.kind === 'track' ? (
          <Suspense fallback={null}>
            <PublicTrackPage token={route.token} />
          </Suspense>
        ) : (
          <HelpdeskWorkbench />
        )}
        <AppToaster />
      </DooTaskProvider>
    </LocaleProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootApp />
  </StrictMode>,
)
