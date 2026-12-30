import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { QuotesWorkbench } from '@/pages/QuotesWorkbench'
import './styles.css'

const PublicQuotePage = lazy(() =>
  import('@/pages/PublicQuotePage').then((m) => ({
    default: m.PublicQuotePage,
  })),
)

function extractPublicShareToken(): string | null {
  if (typeof window === 'undefined') return null
  const match = window.location.pathname.match(
    /^(?:\/apps\/quotes)?\/q\/([^/?#]+)\/?$/,
  )
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function InternalApp() {
  const { theme } = useDooTask()
  return (
    <>
      <QuotesWorkbench />
      <Toaster
        position="top-center"
        richColors
        theme={theme}
        toastOptions={{
          style: {
            marginTop: 'var(--overlay-top, 0px)',
          },
        }}
      />
    </>
  )
}

function resolvePublicTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  const qp = new URLSearchParams(window.location.search).get('theme')
  if (qp === 'dark' || qp === 'light') return qp
  if (document.documentElement.classList.contains('dark')) return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function PublicToaster() {
  const [theme, setTheme] = useState<'light' | 'dark'>(resolvePublicTheme)

  useEffect(() => {
    const sync = () => setTheme(resolvePublicTheme())
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', sync)
    return () => {
      observer.disconnect()
      mq.removeEventListener('change', sync)
    }
  }, [])

  return <Toaster position="top-center" richColors theme={theme} />
}

function RootRouter() {
  const publicToken = extractPublicShareToken()
  if (publicToken) {
    return (
      <>
        <Suspense
          fallback={
            <div className="min-h-full p-6">
              <div className="mx-auto max-w-4xl h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
            </div>
          }
        >
          <PublicQuotePage shareToken={publicToken} />
        </Suspense>
        <PublicToaster />
      </>
    )
  }
  return (
    <DooTaskProvider>
      <InternalApp />
    </DooTaskProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <RootRouter />
    </LocaleProvider>
  </StrictMode>,
)
