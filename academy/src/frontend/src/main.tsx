import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { AcademyAppPage } from '@/pages/AcademyAppPage'
import '@/styles.css'

const PublicCertVerifyPage = lazy(() =>
  import('@/pages/PublicCertVerifyPage').then((m) => ({
    default: m.PublicCertVerifyPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-cert'; code: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const match = pathname.match(/(?:^|\/apps\/academy)\/cert\/([^/?#]+)/)
  if (match?.[1]) {
    return {
      kind: 'public-cert',
      code: decodeURIComponent(match[1]),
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
  const isPublic = route.kind === 'public-cert'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublic}>
        {route.kind === 'public-cert' ? (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[var(--canvas)] p-8">
                <div className="mx-auto h-64 max-w-xl animate-pulse rounded-2xl bg-[var(--block)]" />
              </div>
            }
          >
            <PublicCertVerifyPage initialCode={route.code} />
          </Suspense>
        ) : (
          <AcademyAppPage />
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
