import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { BookingsWorkbench } from '@/pages/BookingsWorkbench'
import '@/styles.css'

const PublicBookingPage = lazy(() =>
  import('@/pages/PublicBookingPage').then((m) => ({
    default: m.PublicBookingPage,
  })),
)

const PublicManageBookingPage = lazy(() =>
  import('@/pages/PublicManageBookingPage').then((m) => ({
    default: m.PublicManageBookingPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-booking'; slug: string }
  | { kind: 'public-manage'; token: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const bookingMatch = pathname.match(/(?:^|\/apps\/bookings)\/b\/([^/?#]+)/)
  if (bookingMatch?.[1]) {
    return {
      kind: 'public-booking',
      slug: decodeURIComponent(bookingMatch[1]),
    }
  }
  const manageMatch = pathname.match(
    /(?:^|\/apps\/bookings)\/manage\/([^/?#]+)/,
  )
  if (manageMatch?.[1]) {
    return {
      kind: 'public-manage',
      token: decodeURIComponent(manageMatch[1]),
    }
  }
  return { kind: 'workbench' }
}

function PublicRouteFallback() {
  const isEmbed =
    typeof window !== 'undefined' &&
    ['1', 'true'].includes(
      new URLSearchParams(window.location.search).get('embed') ?? '',
    )
  if (isEmbed) return null
  return (
    <div className="min-h-screen w-full px-4 py-6 md:py-10 flex justify-center">
      <div className="w-full max-w-3xl rounded-2xl bg-[var(--block)] p-6 space-y-4">
        <div className="h-6 w-44 rounded-full bg-[var(--fill)] animate-pulse" />
        <div className="h-4 w-72 rounded-full bg-[var(--fill)] animate-pulse" />
        <div className="h-64 w-full rounded-2xl bg-[var(--fill)] animate-pulse" />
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
  const isPublicPage = route.kind !== 'workbench'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'public-booking' ? (
          <Suspense fallback={<PublicRouteFallback />}>
            <PublicBookingPage slug={route.slug} />
          </Suspense>
        ) : route.kind === 'public-manage' ? (
          <Suspense fallback={<PublicRouteFallback />}>
            <PublicManageBookingPage token={route.token} />
          </Suspense>
        ) : (
          <BookingsWorkbench />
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
