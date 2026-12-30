import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { RecruitingWorkbench } from '@/pages/RecruitingWorkbench'
import '@/styles.css'

const PublicCareersPage = lazy(() =>
  import('@/pages/PublicCareersPage').then((m) => ({
    default: m.PublicCareersPage,
  })),
)

const PublicJobApplyPage = lazy(() =>
  import('@/pages/PublicJobApplyPage').then((m) => ({
    default: m.PublicJobApplyPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-careers' }
  | { kind: 'public-job'; slug: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const jobMatch = pathname.match(/(?:^|\/apps\/recruiting)\/j\/([^/?#]+)/)
  if (jobMatch?.[1]) {
    return {
      kind: 'public-job',
      slug: decodeURIComponent(jobMatch[1]),
    }
  }
  if (/(?:^|\/apps\/recruiting)\/careers\/?$/.test(pathname)) {
    return { kind: 'public-careers' }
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
          marginBottom: 'var(--safe-bottom)',
        },
      }}
    />
  )
}

function PublicRouteFallback() {
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      <div className="h-10 w-48 animate-pulse rounded-xl bg-[var(--block)]" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    </div>
  )
}

function RootApp() {
  const route = resolveRoute(window.location.pathname)
  const isPublicPage = route.kind !== 'workbench'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'public-careers' ? (
          <Suspense fallback={<PublicRouteFallback />}>
            <PublicCareersPage />
          </Suspense>
        ) : route.kind === 'public-job' ? (
          <Suspense fallback={<PublicRouteFallback />}>
            <PublicJobApplyPage slug={route.slug} />
          </Suspense>
        ) : (
          <RecruitingWorkbench />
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
