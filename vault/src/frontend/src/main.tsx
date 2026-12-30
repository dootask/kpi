import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '#/App'
import { DooTaskProvider, useDooTask } from '#/lib/dootask'
import { LocaleProvider } from '#/lib/i18n'
import '#/styles.css'

const LazyToaster = lazy(() =>
  import('sonner').then((m) => ({ default: m.Toaster })),
)

function AppToaster() {
  const { status, hosted, theme } = useDooTask()
  if (status === 'loading' || hosted) return null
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <DooTaskProvider>
        <App />
        <AppToaster />
      </DooTaskProvider>
    </LocaleProvider>
  </StrictMode>,
)
