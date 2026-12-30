import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { InspectWorkbench } from '@/pages/InspectWorkbench'
import '@/styles.css'

const PublicScanPage = lazy(() =>
  import('@/pages/PublicScanPage').then((m) => ({ default: m.PublicScanPage })),
)

const PrintLabelsPage = lazy(() =>
  import('@/pages/PrintLabelsPage').then((m) => ({
    default: m.PrintLabelsPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-scan'; code: string }
  | { kind: 'print-labels' }

function resolveRoute(pathname: string): ResolvedRoute {
  const scanMatch = pathname.match(/(?:^|\/apps\/inspect)\/scan\/([^/?#]+)/)
  if (scanMatch?.[1]) {
    return {
      kind: 'public-scan',
      code: decodeURIComponent(scanMatch[1]),
    }
  }
  if (/(?:^|\/apps\/inspect)\/print(?:\/|$)/.test(pathname)) {
    return { kind: 'print-labels' }
  }
  return { kind: 'workbench' }
}

function RouteFallback() {
  return (
    <div className="flex min-h-screen w-full justify-center bg-[var(--canvas)] px-4 py-6">
      <div className="w-full max-w-lg space-y-3">
        <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    </div>
  )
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

  return (
    <LocaleProvider>
      <DooTaskProvider>
        {route.kind === 'public-scan' ? (
          <Suspense fallback={<RouteFallback />}>
            <PublicScanPage code={route.code} />
          </Suspense>
        ) : route.kind === 'print-labels' ? (
          <Suspense fallback={<RouteFallback />}>
            <PrintLabelsPage />
          </Suspense>
        ) : (
          <InspectWorkbench />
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
