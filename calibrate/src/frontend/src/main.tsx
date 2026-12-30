import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import App from '@/App'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider } from '@/lib/i18n'
import '@/styles.css'

function RootApp() {
  const { theme } = useHost()
  return (
    <>
      <App />
      <Toaster theme={theme} position="top-center" richColors />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <HostProvider>
        <RootApp />
      </HostProvider>
    </I18nProvider>
  </StrictMode>,
)
