import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { WebhookHubApp } from '#/App'
import { DooTaskProvider, useDooTask } from '#/lib/dootask'
import { LocaleProvider } from '#/lib/i18n'
import '#/styles.css'

const LazyToaster = lazy(() =>
  import('sonner').then((m) => ({ default: m.Toaster })),
)

function AppToaster() {
  const { status, theme } = useDooTask()
  if (status !== 'standalone') return null
  return (
    <Suspense fallback={null}>
      <LazyToaster
        position="bottom-center"
        theme={theme}
        richColors
        toastOptions={{
          style: {
            marginBottom: 'var(--safe-bottom)',
          },
        }}
      />
    </Suspense>
  )
}

function RootApp() {
  return (
    <LocaleProvider>
      <DooTaskProvider>
        <WebhookHubApp />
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
