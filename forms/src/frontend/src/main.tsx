import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { FormsWorkspacePage } from '@/pages/FormsWorkspacePage'
import '@/styles.css'

const PublicFormFillPage = lazy(() =>
  import('@/pages/PublicFormFillPage').then((m) => ({
    default: m.PublicFormFillPage,
  })),
)

type ResolvedRoute =
  | { kind: 'workbench' }
  | { kind: 'public-form'; token: string }

function resolveRoute(pathname: string): ResolvedRoute {
  const match = pathname.match(/(?:^|\/apps\/forms)\/f\/([^/?#]+)/)
  if (match?.[1]) {
    return {
      kind: 'public-form',
      token: decodeURIComponent(match[1]),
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

function PublicFormFallback() {
  const isEmbed =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('embed') === '1'
  if (isEmbed) return null
  return (
    <div className="min-h-dvh flex flex-col bg-transparent px-4 py-8">
      <div className="mx-auto w-full max-w-2xl space-y-4">
        <div className="h-32 rounded-2xl bg-block animate-pulse" />
        <div className="h-44 rounded-2xl bg-block animate-pulse" />
      </div>
    </div>
  )
}

function RootApp() {
  const route = resolveRoute(window.location.pathname)
  const isPublicPage = route.kind === 'public-form'

  return (
    <LocaleProvider>
      <DooTaskProvider skipHost={isPublicPage}>
        {route.kind === 'public-form' ? (
          <Suspense fallback={<PublicFormFallback />}>
            <PublicFormFillPage token={route.token} />
          </Suspense>
        ) : (
          <FormsWorkspacePage />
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
