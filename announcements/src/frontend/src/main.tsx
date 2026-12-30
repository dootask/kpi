import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { AnnouncementsWorkbench } from '@/pages/AnnouncementsWorkbench'
import '@/styles.css'

const PublicAnnouncementPage = lazy(() =>
  import('@/pages/PublicAnnouncementPage').then((m) => ({
    default: m.PublicAnnouncementPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public'; token: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const pubMatch = pathname.match(/(?:^|\/apps\/announcements)\/p\/([^/?#]+)/)
  if (pubMatch?.[1]) {
    return {
      kind: 'public',
      token: decodeURIComponent(pubMatch[1]),
    }
  }
  return { kind: 'workbench' }
}

function PublicPageFallback() {
  const isEmbed =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('embed') === '1'
  if (isEmbed) return null
  return (
    <div className="min-h-screen w-full bg-[var(--canvas)] py-6 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto rounded-2xl bg-[var(--block)] p-6 space-y-3 animate-pulse">
        <div className="h-6 bg-[var(--fill)] rounded w-2/3" />
        <div className="h-4 bg-[var(--fill)] rounded w-1/3" />
        <div className="h-40 bg-[var(--fill)] rounded w-full" />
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
          marginBottom: 'var(--safe-bottom)',
        },
      }}
    />
  )
}

function RootApp() {
  const route = resolveRoute(window.location.pathname)
  const isPublicPage = route.kind === 'public'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'public' ? (
          <Suspense fallback={<PublicPageFallback />}>
            <PublicAnnouncementPage token={route.token} />
          </Suspense>
        ) : (
          <AnnouncementsWorkbench />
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
