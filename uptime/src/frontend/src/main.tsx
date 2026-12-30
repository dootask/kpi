import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '#/lib/dootask'
import { LocaleProvider } from '#/lib/i18n'
import { UptimeAppPage } from '#/pages/UptimeAppPage'
import '#/styles.css'

const PublicStatusPage = lazy(() =>
  import('#/pages/PublicStatusPage').then((m) => ({
    default: m.PublicStatusPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-status'; slug: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const match = pathname.match(/(?:^|\/apps\/uptime)\/s\/([^/?#]+)/)
  if (match?.[1]) {
    return {
      kind: 'public-status',
      slug: decodeURIComponent(match[1]),
    }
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
  const isPublicPage = route.kind === 'public-status'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'public-status' ? (
          <Suspense fallback={null}>
            <PublicStatusPage slug={route.slug} />
          </Suspense>
        ) : (
          <UptimeAppPage />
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
