import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/App'
import { DooTaskProvider } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import '@/styles.css'

const PublicTablePage = lazy(() =>
  import('@/components/PublicTablePage').then((m) => ({
    default: m.PublicTablePage,
  })),
)

function extractPublicShareToken(pathname: string): string | null {
  const match = pathname.match(/(?:^|\/apps\/tables)\/s\/([^/?#]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

const publicShareToken = extractPublicShareToken(window.location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      {publicShareToken ? (
        <Suspense fallback={null}>
          <PublicTablePage token={publicShareToken} />
        </Suspense>
      ) : (
        <DooTaskProvider>
          <App />
        </DooTaskProvider>
      )}
    </LocaleProvider>
  </StrictMode>,
)
